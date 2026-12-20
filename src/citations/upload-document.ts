import { api } from "../api";
import { documentPath } from "../../shared/citations";

export type SourceDocument = { id: string; title: string; url: string };

export async function uploadDocument(file: File, signal?: AbortSignal) {
  if (file.size > 20 * 1024 * 1024) throw new Error("Choose a PDF up to 20 MB.");
  if (await file.slice(0, 5).text() !== "%PDF-") throw new Error("Choose a valid PDF document.");
  // The documents endpoint limits the title to 250 UTF-8 bytes.
  let title = file.name.trim() || "Original paper.pdf";
  const encoder = new TextEncoder();
  if (encoder.encode(title).length > 250) {
    const bytes = new Uint8Array(250);
    const { read } = encoder.encodeInto(title, bytes);
    title = title.slice(0, read);
  }
  const result = await api<SourceDocument>("/media/documents?title=" + encodeURIComponent(title), {
    method: "POST",
    headers: { "Content-Type": "application/pdf" },
    body: file,
    signal,
  });
  if (!documentPath.test(result.url)) throw new Error("The PDF upload did not return a document link.");
  return result;
}
