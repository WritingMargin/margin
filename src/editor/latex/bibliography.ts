import { plugins, type CSL, type CSLName } from "@citation-js/core";
import "@citation-js/plugin-bibtex";
import { escapeText, linkTail } from "../rich/escape";

function text(value: string) {
  return escapeText(value.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim(), true).replace(/\$/g, "\\$");
}

function author(person: CSLName) {
  return person.literal || [person.given, person["non-dropping-particle"], person.family, person.suffix].filter(Boolean).join(" ");
}

function destination(entry: CSL) {
  const value = entry.DOI ? "https://doi.org/" + entry.DOI.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "") : entry.URL;
  if (!value || !/^https?:\/\//i.test(value)) return "";
  try {
    const url = new URL(value);
    if (!url.username && !url.password) return url.href;
  } catch {
    // Keep the reference as text if the destination isn't a valid public link.
  }
  return "";
}

function reference(entry: CSL) {
  const authors = (entry.author ?? entry.editor ?? []).map(author).join(", ");
  const year = entry.issued?.["date-parts"]?.[0]?.[0];
  const title = text(entry.title || String(entry.id));
  const url = destination(entry);
  const source = [entry["container-title"], entry.publisher, entry.volume, entry.page].filter(Boolean).join(", ");
  return [text(authors), year && "(" + text(String(year)) + ")", url ? "[" + title + linkTail(url, "") : title, text(source)]
    .filter(Boolean).join(". ");
}

export class Bibliography {
  private entries = new Map<string, CSL>();
  private compiled = new Map<string, { label: string; body: string }>();
  private cited = new Map<string, string>();
  private fallbackCount = 0;
  private citationBudget = 2_000_000;
  compiledFile?: string;

  get size() { return this.cited.size; }

  useCompiled(path: string, items: typeof this.compiled) {
    this.compiledFile = path;
    this.compiled = items;
  }

  constructor(private warnings: Set<string>) {}

  add(path: string, source: string) {
    try {
      // Explicit text format only. Never run identifier/URL lookup plugins.
      const entries = plugins.input.chain(source, {
        forceType: "@bibtex/text", target: "@csl/list+object", strict: true, maxChainLength: 4, generateGraph: false,
      });
      if (!entries.length) this.warnings.add("No BibTeX entries found in " + path + ".");
      for (const entry of entries) {
        const key = String(entry["citation-key"] ?? entry.id);
        if (this.entries.has(key)) this.warnings.add("Duplicate BibTeX key " + key + ". Used its first entry.");
        else this.entries.set(key, entry);
      }
    } catch {
      this.warnings.add("Could not parse " + path + ". Check its BibTeX syntax.");
    }
  }

  private citeAll() {
    for (const id of this.compiled.keys()) this.label(id);
    for (const id of this.entries.keys()) this.label(id);
  }

  cite(command: string, keys: string, notes: string[]) {
    const labels: string[] = [];
    let resolved = false;
    for (const item of keys.split(",")) {
      const key = item.trim();
      if (command === "nocite" && key === "*") {
        this.citeAll();
      } else if (this.compiled.has(key) || this.entries.has(key)) {
        resolved = true;
        const label = this.label(key);
        this.citationBudget -= label.length;
        if (this.citationBudget < 0) throw new Error("Expanded citations exceed the post size limit.");
        labels.push(label);
      } else {
        this.warnings.add("Missing BibTeX entry for " + key + ".");
        labels.push(text(key));
      }
    }
    if (command === "nocite") return "";
    const label = [notes.length === 2 ? notes[0] : "", labels.join(", "), notes.at(-1)].filter(Boolean).join(", ");
    const citation = "\\[" + label + "\\]";
    return resolved ? "[" + citation + "](#section-references)" : citation;
  }

  private label(key: string) {
    const previous = this.cited.get(key);
    if (previous) return previous;
    const compiled = this.compiled.get(key);
    if (!compiled && this.compiled.size) {
      this.warnings.add("Used BibTeX for " + key + " because it was missing from " + this.compiledFile + ".");
    }
    if (!compiled) this.fallbackCount++;
    const label = compiled?.label ?? String(this.compiled.size + this.fallbackCount);
    this.cited.set(key, label);
    return label;
  }

  markdown() {
    if (!this.cited.size) return "";
    // Preserve compiled ordering and labels even when a stale .bbl includes
    // extra works. Only publish entries requested by the manuscript.
    const items: string[] = [];
    for (const [key, { label, body }] of this.compiled) {
      if (this.cited.has(key)) items.push("**\\[" + label + "\\]** " + body);
    }
    for (const [key, label] of this.cited) {
      if (this.compiled.has(key)) continue;
      const prefix = this.compiled.size ? "**\\[" + label + "\\]** " : label + ". ";
      items.push(prefix + reference(this.entries.get(key)!));
    }
    return "\n\n## References\n\n" + items.join(this.compiled.size ? "\n\n" : "\n");
  }
}
