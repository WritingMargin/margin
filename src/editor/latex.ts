import { getParser } from "@unified-latex/unified-latex-util-parse";
import { printRaw } from "@unified-latex/unified-latex-util-print-raw";
import type { DisplayMath, Environment, InlineMath, Macro, Node } from "@unified-latex/unified-latex-types";
import { codeFence, escapeText, linkTail } from "./rich/escape";

import { typeset } from "../markdown/math";
import { decodeSource } from "./latex/archive";
import { Expander } from "./latex/macros";
import type { Bibliography } from "./latex/bibliography";
import type { Figures, ProjectOptions } from "./latex/figures";

export type ProjectContent = { figures: Figures; bibliography: Bibliography };
export type ImportCounts = { sections: number; equations: number; figures: number; references: number };
export type OriginalPaper = { name: string; file: (signal: AbortSignal) => Promise<File> };
export type LatexArticle = {
  title: string;
  content: string;
  warnings: string[];
  counts: ImportCounts;
  bibliographyFile?: string;
  paper?: OriginalPaper;
};

export async function readLatexFile(file: File, options: ProjectOptions = {}): Promise<LatexArticle> {
  if (/\.zip$/i.test(file.name)) {
    const { readProject } = await import("./latex/project");
    return readProject(file, options, convertLatex);
  }
  if (!/\.(tex|latex)$/i.test(file.name)) throw new Error("Choose a .tex, .latex or .zip file.");
  if (file.size > 512 * 1024) throw new Error("LaTeX files must be 512 KiB or smaller.");
  const bytes = await file.arrayBuffer();
  return convertLatex(decodeSource(new Uint8Array(bytes), file.name));
}

function argument(node: Macro, index = -1) {
  return node.args?.at(index)?.content ?? [];
}

function inlineCode(value: string) {
  const { open, close } = codeFence(value);
  return open + value + close;
}

function block(value: string) {
  return "\n\n" + value.trim() + "\n\n";
}

function fenced(value: string, language: string) {
  const fence = "`" + codeFence(value).open.trim() + "`";
  return block(fence + language + "\n" + value.trim() + "\n" + fence);
}

function prose(value: string) {
  return escapeText(value, false).replace(/[$#>]/g, "\\$&");
}

function withoutComments(value: string) {
  return value.replace(/(^|[^\\])((?:\\\\)*)%[^\n]*/gm, "$1$2");
}

// The first row becomes the Markdown table header. Keep complex tables
// intact as source if they cannot be represented with rectangular cells.
function tableRows(nodes: Node[]) {
  const rows: Node[][][] = [];
  let row: Node[][] = [[]];
  for (const node of nodes) {
    if (node.type === "macro" && /^(hline|toprule|midrule|bottomrule)$/.test(node.content)) continue;
    if (node.type === "macro" && node.content === "\\") {
      rows.push(row);
      row = [[]];
    } else if (node.type === "string" && node.content === "&") {
      row.push([]);
    } else {
      row[row.length - 1].push(node);
    }
  }
  if (row.length > 1 || printRaw(row[0]).trim()) rows.push(row);
  return rows;
}

const mathEnvironments = new Map([["align", "aligned"], ["gather", "gathered"], ["equation", ""]]);
const headings = new Map([["chapter", "#"], ["section", "##"], ["subsection", "###"],
  ["subsubsection", "####"], ["paragraph", "#####"], ["subparagraph", "######"]]);
const emphasis = new Map([["textbf", "**"], ["emph", "*"], ["textit", "*"]]);
const symbols = new Map([["LaTeX", "LaTeX"], ["TeX", "TeX"], ["and", ", "],
  ["\\", "  \n"], ["newline", "  \n"], ["par", "\n\n"], ["quad", " "], ["newblock", " "], [" ", " "]]);
const ignored = new Set(["title", "author", "date", "maketitle", "tableofcontents", "centering",
  "noindent", "newpage", "clearpage", "usepackage", "documentclass", "bibliographystyle"]);

// The parser attaches arguments but never executes TeX, loads packages or
// follows file references. Use original offsets for math (x^2 vs x^{2}).
class ArticleWriter {
  warnings = new Set<string>();
  counts: ImportCounts = { sections: 0, equations: 0, figures: 0, references: 0 };
  private figureLabels = new Map<string, number>();
  private captions = new Map<Macro, number>();
  constructor(private source: string, private project?: ProjectContent) {}

  indexFigures(body: Node[]) {
    if (!this.project) return;
    for (const node of body) {
      if (node.type !== "environment" || !/^figure\*?$/.test(node.env)) continue;
      const caption = node.content.find((n): n is Macro => n.type === "macro" && n.content === "caption");
      if (!caption) continue;
      const number = this.captions.size + 1;
      this.captions.set(caption, number);
      for (const child of node.content) {
        if (child.type === "macro" && child.content === "label") this.figureLabels.set(printRaw(argument(child)), number);
      }
    }
  }

  render(nodes: Node[], list = "-"): string {
    const parts: string[] = [];
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      // A custom macro has no registered signature. Preserve its adjacent
      // arguments verbatim instead of losing braces or formatting their text.
      if (node.type === "macro" && !node.args && nodes[i + 1]?.type === "group" && !symbols.has(node.content)) {
        const start = i;
        while (nodes[i + 1]?.type === "group") i++;
        this.unknown(node.content);
        parts.push(inlineCode(withoutComments(printRaw(nodes.slice(start, i + 1)))));
      } else {
        parts.push(this.node(node, list));
      }
    }
    return parts.join("");
  }

  private node(node: Node, list: string): string {
    switch (node.type) {
      case "whitespace": return " ";
      case "parbreak": return "\n\n";
      case "comment": return node.suffixParbreak ? "\n\n" : " ";
      case "string": return node.content === "~" ? " " : prose(node.content);
      case "macro": return this.macro(node, list);
      case "verb": return inlineCode(node.content);
      case "verbatim": return fenced(node.content, "text");
      default: return this.container(node);
    }
  }

  private container(node: Extract<Node, { content: Node[] }>): string {
    switch (node.type) {
      case "environment": return this.environment(node);
      case "root": return this.render(node.content);
      case "group": {
        const [first, ...rest] = node.content;
        if (first?.type === "macro" && ["em", "it", "bf"].includes(first.content)) {
          const mark = first.content === "bf" ? "**" : "*";
          return mark + this.render(rest).trim() + mark;
        }
        return this.render(node.content);
      }
      default: return this.math(node);
    }
  }

  private original(node: Node) {
    const pos = node.position;
    return pos ? this.source.slice(pos.start.offset, pos.end.offset) : printRaw(node);
  }

  private math(node: InlineMath | DisplayMath | Environment) {
    const raw = this.original(node);
    const width = raw.startsWith("$") && node.type === "inlinemath" ? 1 : 2;
    const formula = node.type === "mathenv"
      ? raw.replace(/^\\begin\{[^}]+\}|\\end\{[^}]+\}$/g, "")
      : raw.slice(width, -width);
    let value = withoutComments(formula).replace(/\\label\{[^}]*\}/g, "").trim();
    if (node.type === "inlinemath") value = value.replace(/\s*\n\s*/g, " ");
    if (node.type === "mathenv") {
      // Some parser versions represent a math environment name as an AST string.
      const env = printRaw(node.env).replace(/\*$/, "");
      const inner = mathEnvironments.get(env) ?? env;
      if (inner) value = `\\begin{${inner}}\n${value}\n\\end{${inner}}`;
    }
    const display = node.type !== "inlinemath";
    if (typeset(value, display)) this.counts.equations++;
    else this.warnings.add("Could not typeset this equation. Check " + value.slice(0, 80) + ".");
    return display ? fenced(value, "math") : "$$" + value + "$$";
  }

  private environment(node: Environment): string {
    if (node.env === "tabular") return this.table(node);
    if (/^figure\*?$/.test(node.env)) return this.figure(node);
    if (["center", "subfigure", "minipage", "wrapfigure", "table", "table*"].includes(node.env)) return block(this.render(node.content));
    switch (node.env) {
      case "abstract": return block("## Abstract") + block(this.render(node.content));
      case "itemize": return block(this.render(node.content));
      case "enumerate": return block(this.render(node.content, "1."));
      case "thebibliography": return block("## References") + block(this.render(node.content));
      case "quote":
      case "quotation": return block(this.render(node.content).trim().replace(/^/gm, "> "));
      default: return this.keepSource(node);
    }
  }

  private figure(node: Environment) {
    const images = node.content.filter((n): n is Macro => n.type === "macro" && n.content === "includegraphics");
    const caption = node.content.find((n): n is Macro => n.type === "macro" && n.content === "caption");
    if (this.project && images.length === 1 && caption && this.captions.has(caption)) {
      // Margin's native caption accepts plain text. Keep rich captions as
      // separate Markdown so their formulas and citations remain editable.
      const value = printRaw(argument(caption)).trim();
      if (value && !/[\\{}$~%]/.test(value)) {
        const label = "Figure " + this.captions.get(caption) + ". " + value;
        const image = this.project.figures.placeholder(printRaw(argument(images[0])), label);
        if (image) return block(node.content.map(n => {
          if (n === images[0]) return block(image);
          return n === caption ? "" : this.node(n, "-");
        }).join(""));
      }
    }
    return block(this.render(node.content));
  }

  private keepSource(node: Environment) {
    this.warnings.add("Kept the " + node.env + " environment as LaTeX source.");
    return fenced(withoutComments(this.original(node)), "latex");
  }

  private table(node: Environment) {
    const rows = tableRows(node.content);
    if (!rows.length || rows.some(row => row.length !== rows[0].length)) return this.keepSource(node);
    const lines = rows.map(row => row.map(cell => this.render(cell).trim().replace(/\|/g, "\\|")));
    if (lines.some(row => row.some(cell => cell.includes("\n")))) return this.keepSource(node);
    lines.splice(1, 0, rows[0].map(() => "---"));
    return block(lines.map(row => "| " + row.join(" | ") + " |").join("\n"));
  }

  private macro(node: Macro, list: string): string {
    const name = node.content;
    if (ignored.has(name)) return "";
    if (this.project) {
      const resolved = this.projectCommand(node, this.project);
      if (resolved != null) return resolved;
    }
    if (symbols.has(name)) return symbols.get(name)!;
    if (bibliographyMacros.has(name)) return this.bibliographyMacro(node);
    if (/^[%$#&_{}]$/.test(name)) return prose(name);
    const body = () => this.render(argument(node)).trim();
    if (headings.has(name)) {
      this.counts.sections++;
      return block(headings.get(name) + " " + body());
    }
    if (emphasis.has(name)) return emphasis.get(name) + body() + emphasis.get(name);
    if (name === "item") {
      const indent = " ".repeat(list.length + 1);
      return "\n" + list + " " + body().replace(/\n(?=.)/g, "\n" + indent);
    }
    return this.otherMacro(node, body);
  }

  private bibliographyMacro(node: Macro) {
    const value = this.render(argument(node)).trim();
    if (node.content !== "doi") return value;
    const doi = printRaw(argument(node)).trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "");
    if (!/^10\.\d+\/\S+$/.test(doi)) return value;
    return "[" + value + linkTail("https://doi.org/" + doi, "");
  }

  private projectCommand(node: Macro, project: ProjectContent) {
    if (node.content === "includegraphics") {
      const image = project.figures.placeholder(printRaw(argument(node)));
      if (image) return block(image);
    }
    if (node.content === "caption" && this.captions.has(node)) {
      return block("*Figure " + this.captions.get(node) + ". " + this.render(argument(node)) + "*");
    }
    if (node.content === "ref") {
      const number = this.figureLabels.get(printRaw(argument(node)));
      if (number) return String(number);
    }
    if (citationNames.includes(node.content)) {
      const notes = (node.args ?? []).filter(arg => arg.openMark === "[").map(arg => this.render(arg.content));
      return project.bibliography.cite(node.content, printRaw(argument(node)), notes);
    }
  }

  private otherMacro(node: Macro, body: () => string): string {
    const raw = withoutComments(printRaw(argument(node)));
    switch (node.content) {
      case "texttt": return inlineCode(raw);
      case "textrm":
      case "textnormal": return body();
      case "caption": return block("*" + body() + "*");
      case "footnote": return " (" + body() + ")";
      case "href":
      case "url": {
        const url = node.content === "url" ? raw : printRaw(argument(node, -2));
        if (/^https?:\/\//i.test(url)) return "[" + body() + linkTail(url, "");
        return body();
      }
      default: return this.reference(node, body);
    }
  }

  private unknown(name: string) {
    this.warnings.add("Kept \\" + name + " as LaTeX source.");
  }

  private reference(node: Macro, body: () => string): string {
    switch (node.content) {
      case "label": return "";
      case "bibitem":
        this.counts.references++;
        return block("**\\[" + this.render(argument(node, -2)) + "\\]** " + body());
      case "cite":
      case "ref":
      case "eqref":
        this.warnings.add("Check citations and cross-references. Their keys were kept as text.");
        return "\\[" + body() + "\\]";
      case "includegraphics":
      case "include":
      case "input":
      case "bibliography":
        this.warnings.add("Add referenced files separately. Their commands were kept as source.");
        return block(inlineCode(withoutComments(printRaw(node))));
      default:
        this.unknown(node.content);
        return inlineCode(withoutComments(printRaw(node)));
    }
  }
}

const citationNames = ["cite", "citep", "citet", "citealp", "citeauthor", "citeyear", "parencite", "textcite", "autocite", "footcite", "nocite"];
const bibliographyMacros = new Map([["bibinfo", "m m"], ["bibfield", "m m"], ["doi", "m"], ["natexlab", "m"]]);
const parser = getParser({
  macros: {
    ...Object.fromEntries(citationNames.map(name => [name, { signature: "s o o m" }])),
    ...Object.fromEntries([...bibliographyMacros].map(([name, signature]) => [name, { signature }])),
  },
});

function parseArticle(source: string) {
  try {
    return parser.parse(source).content;
  } catch {
    throw new Error("Cannot read this LaTeX. Check the braces and environments.");
  }
}

export function convertLatex(source: string, project?: ProjectContent): LatexArticle {
  source = source.replace(/\r\n?/g, "\n");
  if (!project) source = new Expander().expand(source);
  const { body, metadata } = articleParts(parseArticle(source));
  return renderArticle(source, body, metadata, project);
}

function articleParts(nodes: Node[]) {
  const document = nodes.find((n): n is Environment => n.type === "environment" && n.env === "document");
  if (!document && nodes.some(n => n.type === "macro" && ["begin", "end", "documentclass"].includes(n.content))) {
    throw new Error("Check that the LaTeX document has matching begin and end commands.");
  }
  const body = document?.content ?? nodes;
  const metadata = document ? nodes.concat(body) : nodes;
  return { body, metadata };
}

function renderArticle(source: string, body: Node[], metadata: Node[], project?: ProjectContent): LatexArticle {
  const field = (name: string) => metadata.find((n): n is Macro => n.type === "macro" && n.content === name);
  const writer = new ArticleWriter(source, project);
  writer.indexFigures(body);
  const title = field("title");
  const author = field("author");
  const byline = author ? writer.render(argument(author)).trim().replace(/ +, */g, ", ") : "";
  const content = ((byline ? byline + "\n\n" : "") + writer.render(body)).trim().replace(/\n(?:[ \t]*\n)+/g, "\n\n").replace(/\n\n (?=\S)/g, "\n\n");
  if (!content) throw new Error("No article text or equations found in this file.");
  return {
    title: title ? writer.render(argument(title)).replace(/\*\*?|\$\$/g, "").replace(/\\([#$&_>])/g, "$1").replace(/\s+/g, " ").trim() : "",
    content: content + (project?.bibliography.markdown() ?? ""),
    counts: { ...writer.counts, references: (project?.bibliography.size ?? 0) + writer.counts.references },
    warnings: [...writer.warnings],
  };
}

// BibTeX emits a thebibliography environment. The parser groups each item's
// optional label, key and body. Ignore the prologue (often TeX definitions)
// and render entries without project access, so they cannot include files.
export function compiledReferences(source: string, warnings: Set<string>) {
  const env = parseArticle(source).find((node): node is Environment =>
    node.type === "environment" && node.env === "thebibliography");
  if (!env) throw new Error("Expected a BibTeX thebibliography environment.");
  const writer = new ArticleWriter(source);
  const items = new Map<string, { label: string; body: string }>();
  const entries = env.content.filter((node): node is Macro => node.type === "macro" && node.content === "bibitem");
  for (const node of entries) {
    const key = printRaw(argument(node, -2)).trim();
    const body = writer.render(argument(node)).replace(/\s+/g, " ").trim();
    if (!key || !body) continue;
    if (items.has(key)) {
      warnings.add("Duplicate compiled reference " + key + ". Used its first entry.");
      continue;
    }
    const label = writer.render(argument(node, -3)).replace(/\s+/g, " ").trim();
    items.set(key, { label: label || String(items.size + 1), body });
  }
  if (!items.size) throw new Error("No BibTeX items found.");
  for (const warning of writer.warnings) warnings.add(warning);
  return items;
}
