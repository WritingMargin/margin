import assert from "node:assert/strict";
import test from "node:test";
import { convertLatex, readLatexFile } from "./editor/latex";
import { importMarginMarkdown, exportMarginMarkdown, MARGIN_COMPONENT } from "./editor/rich/markdown";
import { typeset } from "./markdown/math";

const paper = String.raw`\documentclass{article}
\usepackage{amsmath}
\title{The \textbf{wave} equation}
\author{A. Smith \and B. Chen}
\begin{document}
\maketitle
\begin{abstract}
Waves in \emph{one dimension}.
\end{abstract}
% unpublished notes
\section{Wave speed}
For $c^2 = T/\mu$, compare \(c_1\) and \(c_2\).

\begin{equation}
\frac{\partial^2 u}{\partial t^2} = c^2 \frac{\partial^2 u}{\partial x^2} \label{eq:wave}
\end{equation}
\subsection*{Assumptions}
\begin{itemize}
\item Small displacements
\item Constant tension
\end{itemize}
\end{document}`;

test("UTF-8 manuscripts become structured articles with editable math", async () => {
  const article = await readLatexFile(new File([paper.replaceAll("\n", "\r\n")], "wave.TEX"));
  assert.equal(article.title, "The wave equation");
  assert.deepEqual(article.warnings, []);
  assert.match(article.content, /^A\. Smith, B\. Chen\n\n## Abstract\n\nWaves in \*one dimension\*\./);
  assert.match(article.content, /## Wave speed\n\nFor \$\$c\^2 = T\/\\mu\$\$/);
  assert.match(article.content, /### Assumptions\n\n- Small displacements\s+- Constant tension/);
  assert.doesNotMatch(article.content, /document|usepackage|unpublished|maketitle|label/);
  const doc = importMarginMarkdown(article.content);
  const components = doc.content!.filter(n => n.type === MARGIN_COMPONENT);
  assert.deepEqual(components.map(n => n.attrs!.label), ["LaTeX", "Equation"]);
  assert.match(components[1].attrs!.src, /^```math\n\\frac/);
  const saved = exportMarginMarkdown(doc);
  for (const n of components) assert.ok(saved.includes(n.attrs!.src));
});

test("fragments accept display delimiters, align, chemistry and escaped punctuation", async () => {
  const result = await readLatexFile(new File([String.raw`50\% of \$5.
\[x^2\]
$$y^2$$
\begin{align*}
a &= b \\
c &= d
\end{align*}`], "fragment.latex"));
  assert.match(result.content, /50% of \\\$5/);
  const formulas = [...result.content.matchAll(/```math\n([\s\S]*?)\n```/g)].map(m => m[1]);
  assert.deepEqual(formulas.slice(0, 2), ["x^2", "y^2"]);
  assert.match(formulas[2], /\\begin\{aligned\}/);
  for (const formula of [...formulas, "\\ce{2H2 + O2 -> 2H2O}"]) {
    assert.match(typeset(formula, true)!, /katex-display/);
    assert.match(typeset(formula, true, true)!, /<math/);
  }
});

test("unsupported input stays visible without running commands or fetching assets", () => {
  const article = convertLatex(String.raw`See \cite{p} and \ref{x}.
\input{private.tex}
\includegraphics{figure.png}
\begin{thebibliography}{9}
\bibitem{p} A reference.
\end{thebibliography}
\begin{unknown}Other research\end{unknown}`);
  assert.match(article.content, /private\.tex/);
  assert.match(article.content, /figure\.png/);
  assert.match(article.content, /## References[\s\S]*A reference/);
  assert.match(article.content, /Other research/);
  assert.ok(article.warnings.length);
  assert.equal(typeset("\\unknown{x}", false), null);
  assert.equal(typeset("x".repeat(16385), true), null);
});

test("simple tables have a header and retain formulas, complex tables fall back to source", () => {
  const simple = convertLatex(String.raw`\begin{table}
\centering
\begin{tabular}{lr}
\toprule Sample & Mass \\ \midrule
A & $m_1$ \\ \bottomrule
\end{tabular}
\caption{First sample}
\end{table}`);
  assert.match(simple.content, /\| Sample \| Mass \|\n\| --- \| --- \|\n\| A \| \$\$m_1\$\$ \|/);
  assert.match(simple.content, /\*First sample\*/);
  const complex = convertLatex(String.raw`\begin{tabular}{lr}
Sample & Mass \\ % draft comment
\multicolumn{2}{c}{Missing}
\end{tabular}
\uncustomary{nested {value}}`);
  assert.match(complex.content, /```latex/);
  assert.match(complex.content, /\\uncustomary\{nested \{value\}\}/);
  assert.doesNotMatch(complex.content, /draft comment/);
});

test("invalid imports leave a useful error", async () => {
  for (const [file, pattern] of [
    [new File(["% hidden"], "empty.tex"), /No article/],
    [new File(["\\begin{document}broken"], "broken.tex"), /matching/],
    [new File(["text"], "bad.pdf"), /\.tex/],
    [new File([new Uint8Array([255])], "bad.tex"), /UTF-8/],
    [new File(["x".repeat(524289)], "huge.tex"), /512 KiB/],
  ] as const) await assert.rejects(readLatexFile(file), pattern);
});
