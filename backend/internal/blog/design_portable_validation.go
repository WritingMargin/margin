package blog

import (
	"bytes"
	"encoding/binary"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"net/http"

	_ "golang.org/x/image/webp"
)

func validateThemeFile(data []byte, kind string, video bool) {
	if len(data) > maxDesignAssetBytes {
		fail(413, "Each design file must be at most 4 MiB.")
	}
	if video {
		if (kind != "video/mp4" && kind != "video/webm") || http.DetectContentType(data) != kind {
			fail(400, "Invalid video file.")
		}
		return
	}
	if kind == "font/woff2" {
		if !validThemeFont(data) {
			fail(400, "Choose a valid single-face WOFF2 file.")
		}
		return
	}
	validateThemeImage(data, kind)
}

func validateThemeImage(data []byte, kind string) {
	if !supportedImageType(kind) || imageType(data) != kind {
		fail(400, "Choose a PNG, JPEG, GIF, WebP or WOFF2 file matching its content type.")
	}
	config, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || config.Width < 1 || config.Height < 1 || config.Width > 8192 || config.Height > 8192 || config.Width*config.Height > 16<<20 {
		fail(400, "Invalid image or dimensions exceed 8192 pixels per side or 16 megapixels.")
	}
	if _, _, err = image.Decode(bytes.NewReader(data)); err != nil {
		fail(400, "Invalid image data.")
	}
}

func woffBase128(data []byte, pos *int) (int, bool) {
	value := 0
	for i := 0; i < 5; i++ {
		if *pos >= len(data) {
			return 0, false
		}
		b := data[*pos]
		*pos++
		if i == 0 && b == 0x80 || value > 1<<17 {
			return 0, false
		}
		value = value<<7 | int(b&127)
		if b < 128 {
			return value, true
		}
	}
	return 0, false
}

// Validate the single-font WOFF2 container and table directory without
// expanding a user-supplied Brotli stream. The browser decodes the font.
func validThemeFont(data []byte) bool {
	if !woffHeader(data) {
		return false
	}
	count := int(binary.BigEndian.Uint16(data[12:]))
	u32 := func(at int) int { return int(binary.BigEndian.Uint32(data[at:])) }
	if count < 1 || count > 256 || u32(16) > 16<<20 || u32(20) < 1 {
		return false
	}
	pos, size := 48, 12+16*count
	for range count {
		length, ok := woffTable(data, &pos)
		if !ok {
			return false
		}
		size += (length + 3) &^ 3
	}
	if size != u32(16) || pos+u32(20) > len(data) {
		return false
	}
	return woffTail(data, pos+u32(20))
}

func woffHeader(data []byte) bool {
	if len(data) < 48 || string(data[:4]) != "wOF2" || int(binary.BigEndian.Uint32(data[8:])) != len(data) || binary.BigEndian.Uint16(data[14:]) != 0 {
		return false
	}
	return binary.BigEndian.Uint32(data[4:]) == 0x10000 || string(data[4:8]) == "OTTO"
}

func woffTail(data []byte, end int) bool {
	u32 := func(at int) int { return int(binary.BigEndian.Uint32(data[at:])) }
	for _, offset := range []int{28, 40} {
		start, n := u32(offset), u32(offset+4)
		if start == 0 && n == 0 {
			continue
		}
		if start != (end+3)&^3 || n == 0 || n > len(data)-start {
			return false
		}
		end = start + n
	}
	return len(data)-end < 4
}
func woffTable(data []byte, pos *int) (int, bool) {
	if *pos >= len(data) {
		return 0, false
	}
	flags := data[*pos]
	*pos++
	tag, transform := flags&63, flags>>6
	if tag == 63 {
		*pos += 4
	}
	length, ok := woffBase128(data, pos)
	if !ok {
		return 0, false
	}
	transformed := transform != 0
	if tag == 10 || tag == 11 {
		transformed = transform != 3
	}
	if transformed {
		_, ok = woffBase128(data, pos)
	}
	return length, ok
}
