package blog

import (
	"bytes"

	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/parser"
	"github.com/yuin/goldmark/text"
)

// Keep Markdown punctuation inside imported formulas literal in RSS, print,
// and the server-rendered reader. Display math already uses fenced code.
type inlineEquation struct{}

func (inlineEquation) Trigger() []byte { return []byte{'$'} }

func (inlineEquation) Parse(_ ast.Node, reader text.Reader, _ parser.Context) ast.Node {
	line, segment := reader.PeekLine()
	if !bytes.HasPrefix(line, []byte("$$")) {
		return nil
	}
	length := bytes.Index(line[2:], []byte("$$"))
	if length <= 0 {
		return nil
	}
	start := segment.Start + 2
	node := ast.NewCodeSpan()
	node.SetAttributeString("class", []byte("language-math"))
	node.AppendChild(node, ast.NewRawTextSegment(text.NewSegment(start, start+length)))
	reader.Advance(length + 4)
	return node
}
