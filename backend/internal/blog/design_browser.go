package blog

import (
	"bufio"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"time"
)

// A fresh profile, anonymous pipes and a single intercepted document per
// render. No listening debug socket, credentials, model scripts or CLI flags.
type designBrowser struct {
	session, target string
	loaded          bool
	seq             int
	in              *os.File
	out             *bufio.Reader
	received        int
	assets          *visualPage
}

var browserSlots = make(chan struct{}, 2)

func designBrowserPath() string {
	path := os.Getenv("MARGIN_DESIGN_BROWSER")
	if !filepath.IsAbs(path) {
		return ""
	}
	if _, err := exec.LookPath(path); err != nil {
		return ""
	}
	return path
}

func withDesignBrowser(ctx context.Context, run func(*designBrowser)) {
	path := designBrowserPath()
	if path == "" {
		coded(503, "Set MARGIN_DESIGN_BROWSER to an installed Chromium executable to enable visual review. HTML inspection and private previews remain available.", "DESIGN_BROWSER_UNAVAILABLE")
	}
	select {
	case browserSlots <- struct{}{}:
		defer func() { <-browserSlots }()
	default:
		fail(429, "The design browser is busy. Retry shortly.")
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	dir, err := os.MkdirTemp("", "margin-review-*")
	must(err)
	defer os.RemoveAll(dir)
	childIn, in, err := os.Pipe()
	must(err)
	defer childIn.Close()
	defer in.Close()
	out, childOut, err := os.Pipe()
	must(err)
	defer out.Close()
	defer childOut.Close()
	deadline, _ := ctx.Deadline()
	_ = in.SetWriteDeadline(deadline)
	_ = out.SetReadDeadline(deadline)
	cmd := exec.CommandContext(ctx, path,
		"--headless", "--remote-debugging-pipe", "--user-data-dir="+dir, "--no-first-run", "--no-default-browser-check", "--disable-background-networking",
		"--use-mock-keychain", "--password-store=basic", "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
		"--disable-component-update", "--disable-sync", "--disable-extensions", "--disable-breakpad", "--disable-dev-shm-usage",
		"--host-resolver-rules=MAP * ~NOTFOUND", "--no-proxy-server", "--mute-audio", "about:blank")
	cmd.ExtraFiles = []*os.File{childIn, childOut}
	cmd.Env = []string{"HOME=" + dir, "TMPDIR=" + dir, "LANG=en_US.UTF-8", "PATH=/usr/bin:/bin"}
	if cmd.Start() != nil {
		browserFailure()
	}
	childIn.Close()
	childOut.Close()
	defer func() {
		// Let a successful Browser.close reap the browser's render processes.
		timer := time.AfterFunc(time.Second, cancel)
		defer timer.Stop()
		_ = cmd.Wait()
	}()
	b := &designBrowser{in: in, out: bufio.NewReaderSize(out, 64<<10)}
	run(b)
	b.send("Browser.close", nil, "")
}

func browserFailure() {
	coded(503, "Visual review failed. Check the Chromium executable, sandbox support and the 30 second render limit.", "DESIGN_BROWSER_FAILED")
}

func (b *designBrowser) send(method string, params Row, session string) int {
	b.seq++
	message := Row{"id": b.seq, "method": method}
	if params != nil {
		message["params"] = params
	}
	if session != "" {
		message["sessionId"] = session
	}
	if _, err := io.WriteString(b.in, encode(message)+"\x00"); err != nil {
		browserFailure()
	}
	return b.seq
}

type browserEvent struct {
	ID      int    `json:"id"`
	Session string `json:"sessionId"`
	Method  string `json:"method"`
	Params  Row    `json:"params"`
	Result  Row    `json:"result"`
	Error   Row    `json:"error"`
}

func (b *designBrowser) next() browserEvent {
	raw, err := b.out.ReadBytes(0)
	b.received += len(raw)
	var event browserEvent
	if err != nil || b.received > 96<<20 || json.Unmarshal(raw[:len(raw)-1], &event) != nil {
		browserFailure()
	}
	if event.Method == "Page.loadEventFired" && event.Session == b.session {
		b.loaded = true
	}
	if event.Method == "Fetch.requestPaused" {
		b.respond(event)
	}
	return event
}

func (b *designBrowser) call(method string, params Row) Row {
	id := b.send(method, params, b.session)
	for {
		event := b.next()
		if event.ID != id {
			continue
		}
		if event.Error != nil {
			browserFailure()
		}
		return event.Result
	}
}

func (b *designBrowser) respond(event browserEvent) {
	params := event.Params
	request := object(params["request"])
	id := params.str("requestId")
	body, kind := b.assets.resource(request.str("url"), params.str("resourceType"))
	if body == nil {
		b.send("Fetch.failRequest", Row{"requestId": id, "errorReason": "BlockedByClient"}, event.Session)
		return
	}
	headers := []Row{{"name": "Content-Type", "value": kind}, {"name": "Cache-Control", "value": "no-store"}, {"name": "Content-Security-Policy", "value": "default-src 'none'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; base-uri 'none'; form-action 'none'"}}
	b.send("Fetch.fulfillRequest", Row{"requestId": id, "responseCode": 200, "responseHeaders": headers, "body": base64.StdEncoding.EncodeToString(body)}, event.Session)
}

func (b *designBrowser) load(page *visualPage, opts visualOptions) {
	b.assets = page
	target := b.call("Target.createTarget", Row{"url": "about:blank"}).str("targetId")
	b.session = b.call("Target.attachToTarget", Row{"targetId": target, "flatten": true}).str("sessionId")
	b.call("Page.enable", nil)
	b.call("Emulation.setDeviceMetricsOverride", Row{"width": opts.Width, "height": opts.Height, "deviceScaleFactor": 1, "mobile": false})
	b.call("Emulation.setEmulatedMedia", Row{"media": opts.Media, "features": []Row{{"name": "prefers-color-scheme", "value": opts.Scheme}, {"name": "prefers-reduced-motion", "value": "reduce"}}})
	b.call("Fetch.enable", Row{"patterns": []Row{{"urlPattern": "*"}}})
	b.loaded = false
	b.call("Page.navigate", Row{"url": page.url})
	for !b.loaded {
		b.next()
	}
	b.target = target
}

func (b *designBrowser) finish() {
	b.session = ""
	b.call("Target.closeTarget", Row{"targetId": b.target})
}

func (b *designBrowser) evaluate(opts visualOptions) Row {
	expression := fmt.Sprintf("(%s)(%s)", visualScript, encode(opts))
	return b.evaluateExpression(expression)
}

func (b *designBrowser) evaluateExpression(expression string) Row {
	result := b.call("Runtime.evaluate", Row{"expression": expression, "returnByValue": true, "awaitPromise": true})
	if result["exceptionDetails"] != nil {
		browserFailure()
	}
	return object(object(result["result"])["value"])
}

func (b *designBrowser) capture(width, height int) []byte {
	clip := Row{"x": 0, "y": 0, "width": width, "height": height, "scale": 1}
	data := b.call("Page.captureScreenshot", Row{"format": "png", "captureBeyondViewport": true, "clip": clip})
	bytes, err := base64.StdEncoding.DecodeString(data.str("data"))
	must(err)
	return bytes
}
