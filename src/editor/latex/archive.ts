import { BlobReader, ZipReader, type Entry, type FileEntry } from "@zip.js/zip.js/lib/zip-core-native.js";

const MiB = 1024 * 1024;
const manuscript = /\.(tex|latex)$/i;
const sourceFile = /\.(tex|latex|sty|cls|bib|bbl)$/i;

export function decodeSource(bytes: Uint8Array, name: string) {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (!text.includes("\0")) return text.replace(/\r\n?/g, "\n");
  } catch {
    // Report the offending project file, including for invalid byte sequences.
  }
  throw new Error(name + " must be a UTF-8 text file.");
}

function entryPath(name: string) {
  const path = name.replaceAll("\\", "/").normalize("NFC");
  const parts = path.split("/");
  if (path.length > 512 || /^(?:\/|[a-z]:)|[\x00-\x1f]/i.test(path) || parts.includes("..")) {
    throw new Error("Unsafe path in the LaTeX ZIP.");
  }
  return parts.filter(p => p && p !== ".").join("/");
}

function ignoredEntry(entry: Entry, path: string) {
  if (entry.encrypted || entry.symlink) throw new Error("Remove passwords and symbolic links from the ZIP.");
  return path.startsWith("__MACOSX/") || /(^|\/)\._/.test(path);
}

async function indexArchive(reader: ZipReader<Blob>, signal?: AbortSignal) {
  const entries = new Map<string, FileEntry>();
  let total = 0, text = 0, count = 0;
  for await (const entry of reader.getEntriesGenerator({ signal })) {
    if (++count > 512) throw new Error("LaTeX ZIPs can contain up to 512 entries.");
    const path = entryPath(entry.filename);
    if (ignoredEntry(entry, path) || entry.directory) continue;
    if (!path || entries.has(path)) throw new Error("Missing or duplicate filename in the ZIP.");
    total += entry.uncompressedSize;
    if (sourceFile.test(path)) text += entry.uncompressedSize;
    if (total > 64 * MiB || text > 4 * MiB) throw new Error("The expanded ZIP exceeds 64 MiB or 4 MiB of source text.");
    entries.set(path, entry);
  }
  return entries;
}

// Also bound actual decompressed bytes. The declared sizes are untrusted.
async function extract(entry: FileEntry, signal?: AbortSignal) {
  const bytes = new Uint8Array(entry.uncompressedSize);
  let offset = 0;
  const sink = new WritableStream<Uint8Array>({
    write(chunk) {
      if (offset + chunk.length > bytes.length) throw new Error("Invalid ZIP entry size.");
      bytes.set(chunk, offset);
      offset += chunk.length;
    },
  });
  await entry.getData(sink, { signal, checkSignature: true, checkOverlappingEntry: true });
  if (offset !== bytes.length) throw new Error("Incomplete ZIP entry.");
  return bytes;
}

function mainFile(files: Map<string, string>) {
  const sources = [...files.keys()].filter(path => manuscript.test(path));
  if (!sources.length) throw new Error("The ZIP has no .tex or .latex manuscript.");
  if (sources.length === 1) return sources[0];
  const roots = sources.filter(path => /(?:^|\n)[^%\n]*\\begin\s*\{document\}/.test(files.get(path)!));
  const candidates = roots.length ? roots : sources;
  if (candidates.length === 1) return candidates[0];
  const mains = candidates.filter(path => /(^|\/)main\.(tex|latex)$/i.test(path));
  if (mains.length === 1) return mains[0];
  if (mains.includes("main.tex")) return "main.tex";
  throw new Error("Several manuscripts found. Name the intended main file main.tex at the root of the ZIP.");
}

export async function openProject(file: File, signal?: AbortSignal) {
  if (file.size > 32 * MiB) throw new Error("Choose a LaTeX ZIP of 32 MiB or less.");
  const reader = new ZipReader(new BlobReader(file), { useWebWorkers: false });
  try {
    const entries = await indexArchive(reader, signal);
    const files = new Map<string, string>();
    const warnings = new Set<string>();
    for (const [path, entry] of entries) {
      if (!sourceFile.test(path)) continue;
      const bytes = await extract(entry, signal);
      try {
        files.set(path, decodeSource(bytes, path));
      } catch (error) {
        if (!/\.bbl$/i.test(path)) throw error;
        warnings.add("Skipped " + path + ". Compiled references must be UTF-8.");
      }
    }
    return { entries, files, warnings, main: mainFile(files), close: () => reader.close() };
  } catch (error) {
    await reader.close();
    throw new Error("Cannot open LaTeX ZIP. " + (error as Error).message);
  }
}

export type Project = Awaited<ReturnType<typeof openProject>>;

// Keep only the original ZIP until the author opts in. Reopen it to read the
// selected PDF with the same archive bounds and integrity checks as figures.
export async function paperFile(zip: File, name: string, signal: AbortSignal) {
  const reader = new ZipReader(new BlobReader(zip), { useWebWorkers: false });
  try {
    const entry = (await indexArchive(reader, signal)).get(name);
    if (!entry || !/\.pdf$/i.test(name)) throw new Error("Cannot find the original PDF.");
    if (entry.uncompressedSize > 20 * MiB) throw new Error("Choose a PDF up to 20 MB.");
    return new File([await extract(entry, signal)], name.split("/").pop()!, { type: "application/pdf" });
  } finally {
    await reader.close();
  }
}

export async function figureBytes(entry: FileEntry, signal?: AbortSignal) {
  if (entry.uncompressedSize > 10 * MiB) throw new Error("Figures must be 10 MiB or smaller.");
  return extract(entry, signal);
}

// Resolve only against archive members. TeX normally starts from the main
// directory, but subfiles often use paths relative to their own location.
function pathFrom(base: string, name: string) {
  const parts = base.split("/").slice(0, -1);
  for (const part of name.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!parts.length) return;
      parts.pop();
    } else parts.push(part);
  }
  return parts.join("/");
}

export function resolveFile(project: Project, from: string, name: string, extensions: string[]) {
  name = name.trim().replace(/^"(.*)"$/, "$1").replace(/\\([_%#&])/g, "$1").normalize("NFC");
  if (!name || /^(?:\/|[a-z]+:)|[\\\0]/i.test(name)) return;
  for (const base of new Set([project.main, from])) {
    const path = pathFrom(base, name);
    if (!path) continue;
    const exact = extensions.some(ext => path.toLowerCase().endsWith(ext));
    for (const candidate of exact ? [path] : extensions.map(ext => path + ext)) {
      if (project.entries.has(candidate)) return candidate;
    }
  }
}
