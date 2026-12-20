import { openProject, paperFile, resolveFile, type Project } from "./archive";
import { Bibliography } from "./bibliography";
import { Figures, type ProjectOptions } from "./figures";
import { Cursor, Expander } from "./macros";
import { compiledReferences, type LatexArticle, type ProjectContent } from "../latex";

const packages = new Set(["documentclass", "usepackage", "RequirePackage"]);
const includes = new Set(["input", "include", "subfile", "import", "subimport"]);
const resources = new Set(["addbibresource", "bibliography"]);

class Manuscript {
  private macros = new Expander();
  private stack = new Set<string>();
  private styles = new Set<string>();
  private databases = new Set<string>();
  private declared = false;
  private compiledPath?: string;
  private missingDatabases: string[] = [];
  private style = "";
  readonly warnings = new Set<string>();
  readonly figures: Figures;
  readonly bibliography = new Bibliography(this.warnings);

  constructor(private project: Project) {
    this.figures = new Figures(project, this.warnings);
    for (const warning of project.warnings) this.warnings.add(warning);
  }

  read() {
    const source = this.expand(this.project.main);
    if (!/\\begin\s*\{thebibliography\}/.test(source)) this.loadCompiled();
    this.loadDatabases();
    if (source.length > 1_500_000) throw new Error("The combined LaTeX source exceeds 1.5 million characters.");
    return source;
  }

  private loadDatabases() {
    if (!this.bibliography.compiledFile) {
      for (const name of this.missingDatabases) this.warnings.add("Missing bibliography " + name + ".");
      if (this.style && this.style !== "plain") {
        this.warnings.add("Approximated bibliography style " + this.style + ". Include the compiled BibTeX .bbl to preserve entry formatting.");
      }
    }
    if (!this.declared) {
      for (const path of this.project.files.keys()) {
        if (/\.bib$/i.test(path)) this.databases.add(path);
      }
    }
    for (const path of this.databases) this.bibliography.add(path, this.project.files.get(path)!);
  }

  private loadCompiled() {
    const files = [...this.project.files.keys()].filter(path => /\.bbl$/i.test(path));
    const main = this.project.main.replace(/\.[^.]+$/, ".bbl");
    const output = resolveFile(this.project, this.project.main, "output.bbl", [".bbl"]);
    const path = this.compiledPath ?? files.find(file => file === main) ?? output ?? (files.length === 1 ? files[0] : undefined);
    if (!path) {
      if (files.length > 1) this.warnings.add("Several .bbl files found. Name the intended one " + main + ".");
      return;
    }
    try {
      const items = compiledReferences(this.project.files.get(path)!, this.warnings);
      this.bibliography.useCompiled(path, items);
    } catch {
      this.warnings.add("Could not read " + path + ". Use a BibTeX .bbl with thebibliography and bibitem entries or include the .bib file.");
    }
  }

  originalPaper(zip: File) {
    const main = this.project.main.replace(/\.[^.]+$/, ".pdf");
    const output = resolveFile(this.project, this.project.main, "output.pdf", [".pdf"]);
    const name = [main, output].find(path => path && this.project.entries.has(path) && !this.figures.has(path));
    if (name) return { name, file: (signal: AbortSignal) => paperFile(zip, name, signal) };
  }

  private expand(path: string): string {
    if (this.stack.has(path)) throw new Error("Circular LaTeX file inclusion at " + path + ".");
    if (this.stack.size >= 24) throw new Error("LaTeX files are nested too deeply.");
    this.stack.add(path);
    const result = this.macros.expand(this.project.files.get(path)!, (command, cursor, expand) => {
      if (packages.has(command)) return this.loadStyle(path, command, cursor);
      if (includes.has(command)) return this.include(path, command, cursor, expand);
      if (resources.has(command)) return this.bib(path, cursor, expand);
      if (command === "bibliographystyle") {
        this.style = cursor.group() ?? "";
        return "";
      }
      if (command === "printbibliography") {
        cursor.group("[");
        return "";
      }
      return this.graphics(path, command, cursor, expand);
    });
    this.stack.delete(path);
    return result;
  }

  private graphics(path: string, command: string, cursor: Cursor, expand: (text: string) => string) {
    if (command === "graphicspath") {
      const folders = expand(cursor.group() ?? "");
      this.figures.folders = Array.from(folders.matchAll(/\{([^{}]*)\}/g), m => m[1].replace(/\/?$/, "/"));
      if (this.figures.folders.length > 64) throw new Error("Use up to 64 graphics directories.");
      return "";
    }
    if (command === "includegraphics" || command === "includesvg") {
      cursor.star();
      const options = cursor.group("[") ?? "";
      const name = cursor.group();
      if (name) return this.figures.include(expand(name), path, options);
    }
  }

  private loadStyle(path: string, command: string, cursor: Cursor) {
    cursor.group("[");
    const extension = command === "documentclass" ? ".cls" : ".sty";
    for (const name of (cursor.group() ?? "").split(",")) {
      const style = resolveFile(this.project, path, name, [extension]);
      if (!style || this.styles.has(style)) continue;
      this.styles.add(style);
      // Collect declarations only. Package implementation text is not prose.
      this.expand(style);
    }
    return "";
  }

  private include(path: string, command: string, cursor: Cursor, expand: (text: string) => string) {
    const folder = command.endsWith("import") ? cursor.group() ?? "" : "";
    const name = cursor.filename();
    if (!name) return;
    const relative = expand(folder + name);
    if (/\.bbl$/i.test(relative)) {
      this.compiledPath = resolveFile(this.project, path, relative, [".bbl"]);
      if (!this.compiledPath) this.warnings.add("Missing compiled bibliography " + name + ".");
      return "";
    }
    const child = resolveFile(this.project, path, relative, [".tex", ".latex", ".sty"]);
    if (!child) {
      this.warnings.add("Missing included file " + name + ".");
      return;
    }
    return this.includedBody(command, this.expand(child));
  }

  private includedBody(command: string, source: string) {
    const body = command === "subfile" ? /\\begin\{document\}([\s\S]*?)\\end\{document\}/.exec(source)?.[1] ?? source : source;
    return command === "include" ? "\n\n" + body + "\n\n" : body;
  }

  private bib(path: string, cursor: Cursor, expand: (text: string) => string) {
    this.declared = true;
    cursor.group("[");
    for (const name of expand(cursor.group() ?? "").split(",")) {
      const file = resolveFile(this.project, path, name, [".bib"]);
      if (file) this.databases.add(file);
      else this.missingDatabases.push(name);
    }
    return "";
  }
}

export async function readProject(file: File, options: ProjectOptions, convert: (source: string, project: ProjectContent) => LatexArticle) {
  const project = await openProject(file, options.signal);
  try {
    const manuscript = new Manuscript(project);
    const article = convert(manuscript.read(), manuscript);
    if (article.content.length > 2_000_000) throw new Error("The LaTeX project exceeds the post size limit.");
    const content = await manuscript.figures.insert(article.content, options);
    return {
      ...article, content,
      counts: { ...article.counts, figures: manuscript.figures.count },
      bibliographyFile: manuscript.bibliography.compiledFile,
      paper: manuscript.originalPaper(file),
      warnings: [...new Set([...manuscript.warnings, ...article.warnings])],
    };
  } finally {
    await project.close();
  }
}
