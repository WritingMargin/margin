import assert from "node:assert/strict";
import test from "node:test";
import { TextReader, Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from "@zip.js/zip.js/lib/zip-core-native.js";
import { convertLatex, readLatexFile } from "./editor/latex";
import { importMarginMarkdown } from "./editor/rich/markdown";
import { typeset } from "./markdown/math";

const png = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64"));

async function archive(files: Record<string, string | Uint8Array>) {
  const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  for (const [name, data] of Object.entries(files)) {
    await writer.add(name, typeof data === "string" ? new TextReader(data) : new Uint8ArrayReader(data));
  }
  return new File([new Uint8Array(await writer.close())], "paper.ZIP", { type: "application/zip" });
}

const main = String.raw`\documentclass{article}
\usepackage{mycommands,graphicx}
\input{macros}
\graphicspath{{images/}{plots/}}
\title{The \study}
\begin{document}
\maketitle
\input{chapters/results}
\include{conclusions}
\bibliographystyle{plain}
\bibliography{sources}
\end{document}`;

const files = {
  "paper/main.tex": main,
  "paper/macros.tex": String.raw`\newcommand{\study}{experiment}
\newcommand{\norm}[2][2]{\left\lVert #2 \right\rVert_{#1}}`,
  "paper/mycommands.sty": String.raw`\ProvidesPackage{mycommands}
\newcommand{\R}{\mathbb{R}}
\DeclareMathOperator{\rank}{rank}`,
  "paper/chapters/results.tex": String.raw`\section{Results}
\input{detail}
\begin{figure}[h]
\centering
\includegraphics[width=\linewidth]{data}
\caption{Observed values}
\label{fig:one}
\end{figure}
See Figure~\ref{fig:one} and \citep[see][p. 12]{curie,other}.`,
  "paper/chapters/detail.tex": String.raw`Let $x\in\R$ and $\norm{x} + \norm[3]{x} = \rank(A)$.`,
  "paper/conclusions.tex": String.raw`\section{Conclusions}
\includegraphics{plots/data.png}
See \cite{curie}.
\begin{comment}Private data \includegraphics{secret.png}\end{comment}
% \input{unpublished}
% \includegraphics{secret.png}`,
  "paper/unpublished.tex": "Unpublished manuscript",
  "paper/plots/data.png": png,
  "paper/secret.png": png,
  "paper/sources.bib": String.raw`@article{curie, title={An {X}-ray study}, author={Curie, Marie and Curie, Pierre}, year=1903, journal={Science}, doi={10.1000/test}}
@book{other, title="Experiments",year=1904,url={https://example.org/article}}
@book{secret, title="Private library"}`,
};

test("nested project resolves TeX files, macros, one shared figure and cited BibTeX records", async () => {
  const uploads: string[] = [];
  const article = await readLatexFile(await archive(files), { upload: async file => {
    uploads.push(file.name);
    assert.equal(file.type, "image/png");
    return { url: "/api/public/covers/123" };
  } });
  assert.deepEqual(uploads, ["data.png"]);
  assert.deepEqual(article.warnings, []);
  assert.equal(article.title, "The experiment");
  const body = article.content;
  assert.match(body, /## Results[\s\S]*Observed values[\s\S]*## Conclusions/);
  assert.match(body, /\\mathbb\{R\}/);
  assert.match(body, /\\rVert_\{2\}/);
  assert.match(body, /\\rVert_\{3\}/);
  for (const m of body.matchAll(/\$\$(.+?)\$\$/g)) assert.ok(typeset(m[1], false));
  assert.equal(importMarginMarkdown(body).content!.filter(n => n.attrs?.kind === "Image").length, 2);
  assert.match(body, /see, 1, 2, p\. 12/);
  assert.match(body, /caption="Figure 1\. Observed values"/);
  assert.match(body, /See Figure 1 and/);
  assert.match(body, /## References[\s\S]*Marie Curie, Pierre Curie[\s\S]*1903[\s\S]*https:\/\/doi.org\/10.1000\/test/);
  assert.match(body, /2\. .*Experiments.*https:\/\/example.org\/article/);
  assert.doesNotMatch(body, /Unpublished|Private data|Private library|marginfigure|\\(?:cite|input|include|newcommand|bibliography)/);
});

test("macro substitution works in standalone files and leaves literal examples alone", () => {
  const article = convertLatex(String.raw`\def\thing#1{\textbf{#1}}
\newcommand{\noun}{old}
\renewcommand{\noun}{new}
\providecommand{\noun}{ignored}
\thing{\noun}
\begin{verbatim}
\thing{example}
\end{verbatim}`);
  assert.match(article.content, /\*\*new\*\*/);
  assert.match(article.content, /\\thing\{example\}/);
});

test("biblatex, uncited works, missing keys and absent figures produce reviewable content", async () => {
  const article = await readLatexFile(await archive({
    "study.tex": String.raw`\addbibresource{refs.bib}
Read \parencite{other} and \textcite{missing}. \nocite{*}
\includegraphics{absent}
\printbibliography`,
    "refs.bib": files["paper/sources.bib"],
  }));
  assert.match(article.content, /Experiments[\s\S]*Private library/);
  assert.match(article.warnings.join(" "), /missing/);
  assert.match(article.warnings.join(" "), /absent/);
});

test("invalid archives and cyclic or excessive expansion fail before upload", async () => {
  const upload = async () => { throw new Error("Unexpected upload"); };
  for (const [data, pattern] of [
    [{ "main.tex": "\\input{part}", "part.tex": "\\input{main}" }, /Circular/],
    [{ "main.tex": String.raw`\newcommand{\loop}{\loop}\loop` }, /Recursive/],
    [{ "main.tex": "Hi", "../file.png": png }, /Unsafe/],
    [{ "main.tex": "Hi", "large.bib": "a".repeat(4 * 1024 * 1024) }, /4 MiB/],
    [{ "a.tex": "a", "b.tex": "b" }, /Several/],
    [{ "readme.txt": "Hello" }, /no .tex/],
  ] as const) await assert.rejects(readLatexFile(await archive(data), { upload }), pattern);
  await assert.rejects(readLatexFile(new File(["invalid"], "broken.zip")), /Cannot open/);
});

test("failed figure uploads reject the import instead of inserting a broken article", async () => {
  await assert.rejects(readLatexFile(await archive(files), {
    upload: async () => { throw new Error("Upload failed"); },
  }), /Upload failed/);
});

const compiled = String.raw`\begin{thebibliography}{9}
\providecommand{\url}[1]{\texttt{#1}}
\bibitem[Curie(1903)]{curie}
M.~Curie.
\newblock {\em A compiled study}.
\newblock \bibinfo{journal}{\textbf{Science}} (1903). \url{https://example.org/paper} \doi{10.1000/test}
\bibitem{other} A second reference.
\bibitem{unrelated} Uncited entry.
\end{thebibliography}`;

test("compiled references keep labels, styling and source order, even without a .bib file", async () => {
  const article = await readLatexFile(await archive({
    "paper/main.tex": String.raw`See \cite{other}, \citep[p. 2]{curie} and \cite{other}.
\bibliographystyle{custom}\bibliography{missing}`,
    "paper/main.bbl": compiled,
    "paper/older.bbl": "older",
  }));
  assert.deepEqual(article.warnings, []);
  assert.equal(article.counts.references, 2);
  assert.equal(article.bibliographyFile, "paper/main.bbl");
  assert.match(article.content, /2.*section-references.*Curie\(1903\), p\. 2/);
  assert.match(article.content, /\*A compiled study\*.*\*\*Science\*\*.*https:\/\/example.org\/paper[\s\S]*A second reference/);
  assert.match(article.content, /https:\/\/doi.org\/10.1000\/test/);
  assert.doesNotMatch(article.content, /Uncited|providecommand|bibliography|newblock|bibinfo/);
});

test("explicit .bbl inputs take priority and missing keys fall back to BibTeX", async () => {
  const article = await readLatexFile(await archive({
    "main.tex": String.raw`See \cite{curie,book}. \input{build/output.bbl}`,
    "main.bbl": "old file",
    "build/output.bbl": compiled,
    "refs.bib": "@book{curie,title={Original}}\n@book{book,title={From BibTeX}}",
  }));
  assert.equal(article.bibliographyFile, "build/output.bbl");
  assert.equal(article.counts.references, 2);
  assert.match(article.content, /compiled study[\s\S]*From BibTeX/);
  assert.doesNotMatch(article.content, /Original|input|Uncited/);
  assert.match(article.warnings.join(" "), /book.*missing/);
});

test("unsupported Biber data and broken .bbl files warn and leave usable BibTeX references", async () => {
  for (const broken of [String.raw`\refsection{0}\entry{curie}{article}{}\endentry`, "\\begin{thebibliography}{9}", new Uint8Array([255])]) {
    const article = await readLatexFile(await archive({
      "main.tex": String.raw`See \cite{curie}. \bibliographystyle{lab}\bibliography{refs}`,
      "output.bbl": broken, "refs.bib": files["paper/sources.bib"],
    }));
    assert.match(article.content, /Marie Curie/);
    assert.match(article.warnings.join(" "), /output\.bbl/);
    assert.match(article.warnings.join(" "), /style lab/);
  }
});

test("the summary counts successful imports and reports unsupported commands and formulas", async () => {
  const article = await readLatexFile(await archive({
    ...files,
    "paper/conclusions.tex": String.raw`\section{Conclusions}
\weird{sample} $\nosuchmacro{1}$ \[x^2\] \includegraphics{missing}`,
  }), { upload: async () => ({ url: "/api/public/covers/123" }) });
  assert.deepEqual(article.counts, { sections: 2, equations: 3, figures: 1, references: 2 });
  for (const name of ["weird", "nosuchmacro", "missing"]) assert.ok(article.warnings.some(w => w.includes(name)));
});

test("offers only a matching original PDF and reads it on demand after closing the ZIP", async () => {
  const pdf = "%PDF-1.7\noriginal\n%%EOF";
  const article = await readLatexFile(await archive({
    "study/main.tex": "Text", "study/main.pdf": pdf, "other.pdf": "other",
  }));
  assert.equal(article.paper?.name, "study/main.pdf");
  assert.equal(article.content, "Text");
  const file = await article.paper!.file(new AbortController().signal);
  assert.equal(file.type, "application/pdf");
  assert.equal(await file.text(), pdf);
  const other = await readLatexFile(await archive({ "main.tex": "Text", "figure.pdf": pdf }));
  assert.equal(other.paper, undefined);
});
