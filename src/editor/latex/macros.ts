// A small, non-executing subset of TeX. Keep ordinary control sequences for
// the article parser. Never evaluate conditionals, shell commands or TeX I/O.
const closes = { "{": "}", "[": "]" };
export class Cursor {
  constructor(readonly text: string, public at = 0) {}

  space() {
    while (this.at < this.text.length && /\s/.test(this.text[this.at])) this.at++;
  }

  group(open: "{" | "[" = "{"): string | undefined {
    this.space();
    if (this.text[this.at] !== open) return;
    const close = closes[open];
    const start = ++this.at;
    let depth = 1;
    while (this.at < this.text.length) {
      const c = this.text[this.at++];
      if (c === "\\") this.at++;
      else if (c === "{" && open === "[") {
        this.at--;
        this.group();
      } else if (c === open) depth++;
      else if (c === close && --depth === 0) return this.text.slice(start, this.at - 1);
    }
    throw new Error("Unclosed argument in a LaTeX command.");
  }

  filename() {
    const group = this.group();
    if (group !== undefined) return group;
    const file = this.text.slice(this.at).match(/^[^\s%{}\\]+/)?.[0] ?? "";
    this.at += file.length;
    return file;
  }

  token() {
    this.space();
    const token = /\\(?:[a-zA-Z@]+|.)|./uy;
    token.lastIndex = this.at;
    const value = token.exec(this.text)?.[0];
    if (value) this.at += value.length;
    return value;
  }

  star() {
    if (this.text[this.at] !== "*") return false;
    this.at++;
    return true;
  }
}

type Definition = { count: number; body: string; optional?: string };
const declarations = new Set(["newcommand", "renewcommand", "providecommand", "DeclareRobustCommand", "DeclareMathOperator", "def", "gdef"]);

function parameters(cursor: Cursor, command: string) {
  if (command === "def" || command === "gdef") {
    const start = cursor.at;
    while (cursor.text[cursor.at] === "#") cursor.at += 2;
    const count = (cursor.at - start) / 2;
    if (cursor.text.slice(start, cursor.at) !== "#1#2#3#4#5#6#7#8#9".slice(0, count * 2)) return;
    return { count, optional: undefined };
  }
  const number = cursor.group("[") ?? "0";
  if (!/^\d$/.test(number)) return;
  return { count: Number(number), optional: cursor.group("[") };
}

function substitute(def: Definition, cursor: Cursor) {
  const args: string[] = [];
  if (def.optional != null) args.push(cursor.group("[") ?? def.optional);
  while (args.length < def.count) {
    const arg = cursor.group() ?? cursor.token();
    if (arg == null) throw new Error("Missing argument in a custom LaTeX command.");
    args.push(arg);
  }
  let size = def.body.length;
  return def.body.replace(/#([1-9#])/g, (match, index) => {
    const text = index === "#" ? "#" : args[Number(index) - 1] ?? match;
    size += text.length;
    if (size > 1_000_000) throw new Error("LaTeX macro expansion is too large.");
    return text;
  });
}

export type CommandHandler = (name: string, cursor: Cursor, expand: (text: string) => string) => string | undefined;

// Match whole literal regions before scanning commands. A commented-out
// include or a code example must never cause a project file to be imported.
const controls = /%[^\n]*|\\begin\{(verbatim\*?|lstlisting|minted|comment)\}[\s\S]*?\\end\{\1\}|\\verb\*?([^a-zA-Z\s])([^\n]*?)\2|\\([a-zA-Z@]+|.)/g;

export class Expander {
  private definitions = new Map<string, Definition>();
  private budget = 6_000_000;
  private calls = 0;

  private define(command: string, cursor: Cursor) {
    const star = cursor.star();
    const name = (cursor.group() ?? cursor.token() ?? "").trim();
    if (!/^\\[a-zA-Z@]+$/.test(name)) return;
    const params = parameters(cursor, command);
    if (!params) return;
    let body = cursor.group();
    if (body == null) return;
    if (command === "DeclareMathOperator") body = "\\operatorname" + (star ? "*" : "") + "{" + body + "}";
    if (this.shouldDefine(command, name.slice(1))) {
      this.definitions.set(name.slice(1), { ...params, body });
    }
    return "";
  }

  private shouldDefine(command: string, name: string) {
    return command !== "providecommand" || !this.definitions.has(name);
  }

  private command(name: string, cursor: Cursor, handle: CommandHandler, depth: number) {
    if (declarations.has(name)) return this.define(name, cursor);
    const expand = (s: string) => this.expand(s, handle, depth + 1);
    const def = this.definitions.get(name);
    if (!def) return handle(name, cursor, expand);
    if (++this.calls > 20000) throw new Error("Too many custom LaTeX command expansions.");
    const text = expand(substitute(def, cursor));
    // Preserve the boundary between an expanded control word and prose.
    return /\\[a-zA-Z]+$/.test(text) && /[a-zA-Z]/.test(cursor.text[cursor.at] ?? "") ? text + " " : text;
  }

  expand(source: string, handle: CommandHandler = () => undefined, depth = 0): string {
    this.budget -= source.length;
    if (depth > 32 || this.budget < 0) throw new Error("Recursive or oversized LaTeX expansion.");
    const pattern = new RegExp(controls);
    const parts: string[] = [];
    let start = 0;
    for (let match; (match = pattern.exec(source));) {
      if (match[1] === "comment") {
        parts.push(source.slice(start, match.index));
        start = pattern.lastIndex;
      }
      if (!match[4]) continue;
      const cursor = new Cursor(source, pattern.lastIndex);
      const replacement = this.command(match[4], cursor, handle, depth);
      if (replacement === undefined) continue;
      parts.push(source.slice(start, match.index), replacement);
      pattern.lastIndex = start = cursor.at;
    }
    parts.push(source.slice(start));
    return parts.join("");
  }
}
