import type { LatexArticle } from "./latex";
import { escapeText } from "./rich/escape";
import type { WriterEditor } from "./editor-handle";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type RefObject,
} from "react";
import { newMediaTag, type MediaDefaults } from "../../shared/media-defaults";
import { modelTag } from "../../shared/content-tags";
import { diagramFileKind, uploadDiagramFile } from "../blocks/diagram-file";
import {
  extractDroppedFiles,
  ImageInsertion,
  isFileTransfer,
  uploadDroppedImage,
} from "./image-drop";

export type ImportReport = Omit<LatexArticle, "title" | "content"> & { name: string; id: string };

type Props = {
  editorRef: RefObject<WriterEditor | null>;
  value: string;
  onChange: (value: string, title?: string) => void;
  useFileTitle?: boolean;
  mediaDefaults: MediaDefaults;
  imagesOnly?: boolean;
};

const latexFile = /\.(tex|latex|zip)$/i;

function dropItems(files: File[], imagesOnly: boolean) {
  if (imagesOnly) {
    return files.map((file) => ({ file, clip: undefined as File | undefined }));
  }
  const models = files.filter((file) => diagramFileKind(file) === "model");
  const clips = files.filter((file) => diagramFileKind(file) === "clip");
  const clip = models.length === 1 && clips.length === 1 ? clips[0] : undefined;
  return files
    .filter((file) => file !== clip)
    .map((file) => ({ file, clip: models[0] === file ? clip : undefined }));
}

async function droppedTag(
  file: File,
  clip: File | undefined,
  defaults: MediaDefaults,
  imagesOnly: boolean,
  signal: AbortSignal,
) {
  if (!imagesOnly) {
    const kind = diagramFileKind(file);
    if (kind === "clip") {
      throw new Error(
        "Drop one model and its JSON clip together, or attach the clip in Import a diagram.",
      );
    }
    if (kind === "model") {
      const model = await uploadDiagramFile("model", file, signal);
      const animation = clip && (await uploadDiagramFile("clip", clip, signal));
      return modelTag(
        model.url,
        file.name.replace(/\.[^.]+$/, "").slice(0, 160) || "3D model",
        animation?.url,
      );
    }
  }
  return newMediaTag(
    "image",
    (await uploadDroppedImage(file, signal)).url,
    defaults,
  );
}

async function uploadDropBatch(
  items: { file: File; clip: File | undefined }[],
  defaults: MediaDefaults,
  imagesOnly: boolean,
  signal: AbortSignal,
  callbacks: {
    onStatus: (message: string) => void;
    onInserted: (tag: string) => void;
    onArticle: (article: LatexArticle, name: string) => void;
    onError: (message: string) => void;
  },
) {
  let added = 0;
  for (const { file, clip } of items) {
    const label = file.name || "image";
    const latex = !imagesOnly && latexFile.test(file.name);
    callbacks.onStatus(`${latex ? "Importing" : "Uploading"} ${label}…`);
    try {
      if (latex) {
        const { readLatexFile } = await import("./latex");
        const article = await readLatexFile(file, { signal, defaults, status: callbacks.onStatus });
        if (signal.aborted) return -1;
        callbacks.onArticle(article, label);
      } else {
        const tag = await droppedTag(file, clip, defaults, imagesOnly, signal);
        if (signal.aborted) return -1;
        callbacks.onInserted(tag);
      }
      added++;
    } catch (error) {
      if (signal.aborted) return -1;
      callbacks.onError(`${label}: ${(error as Error).message}`);
    }
  }
  return added;
}

function insertArticle(props: Props, target: ImageInsertion, article: LatexArticle) {
  const { title, content } = article;
  const useTitle = props.useFileTitle && !target.content.trim() && title.length <= 240;
  const heading = !useTitle && title ? "## " + escapeText(title, false) + "\n\n" : "";
  if (target.content.length + heading.length + content.length + 4 > 2_000_000) {
    throw new Error("Adding this file would exceed the post size limit.");
  }
  props.onChange(target.insert(heading + content), useTitle ? title : undefined);
}

export function useImageDrop(props: Props) {
  const [reports, setReports] = useState<ImportReport[]>([]);
  const [dragging, setDragging] = useState(false);
  const [status, setStatus] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const sequence = useRef(0);
  const depth = useRef(0);
  const request = useRef<AbortController | null>(null);
  const insertion = useRef<ImageInsertion | null>(null);
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
    insertion.current?.update(props.value);
  });
  useEffect(() => () => request.current?.abort(), []);

  const onChange = (value: string) => {
    insertion.current?.update(value);
    latest.current.onChange(value);
  };
  const upload = async (files: File[]) => {
    depth.current = 0;
    setDragging(false);
    if (request.current || !files.length) return;
    const controller = new AbortController();
    request.current = controller;
    const { editorRef, value, mediaDefaults, imagesOnly = false } = latest.current;
    const target = new ImageInsertion(
      value,
      editorRef.current?.selectionStart ?? value.length,
    );
    insertion.current = target;
    setErrors([]);
    const completed: ImportReport[] = [];
    const added = await uploadDropBatch(
      dropItems(files, imagesOnly),
      mediaDefaults,
      imagesOnly,
      controller.signal,
      {
        onStatus: setStatus,
        onInserted: (tag) => latest.current.onChange(target.insert(tag)),
        onArticle: (article, name) => {
          insertArticle(latest.current, target, article);
          const { counts, warnings, bibliographyFile, paper } = article;
          completed.push({ id: String(++sequence.current), name, counts, warnings, bibliographyFile, paper });
        },
        onError: (message) => setErrors((previous) => [...previous, message]),
      },
    );
    if (added < 0) return;
    insertion.current = null;
    request.current = null;
    const summary = `Added ${added} ${added === 1 ? "item" : "items"}.`;
    if (completed.length) setReports(completed);
    setStatus(completed.length === added ? "" : summary);
  };
  const onDrop = (event: DragEvent) => {
    if (!isFileTransfer(event.dataTransfer)) return;
    event.preventDefault();
    event.stopPropagation();
    depth.current = 0;
    setDragging(false);
    const files = extractDroppedFiles(event.dataTransfer);
    if (files.length) void upload(files);
  };
  const imagesOnly = Boolean(props.imagesOnly);
  return {
    reports,
    dismissReport: (id: string) => setReports(previous => previous.filter(item => item.id !== id)),
    attachPaper: (tag: string) => {
      const value = latest.current.value;
      if (!value.trim()) throw new Error("Add the article before attaching a paper.");
      if (value.length + tag.length + 4 > 2_000_000) throw new Error("The attachment would exceed the post size limit.");
      onChange(new ImageInsertion(value, value.length).insert(tag));
    },
    dragging,
    status,
    errors,
    onChange,
    importLatex: (file: File) => {
      // The system picker can override accept. Never upload a file chosen
      // for local conversion to the media library.
      if (imagesOnly || !latexFile.test(file.name)) {
        setStatus("");
        setErrors(["Choose a .tex, .latex or .zip file."]);
        return;
      }
      void upload([file]);
    },
    uploadFiles: (files: File[]) => {
      void upload(files);
    },
    handlers: {
      onDrop,
      onDragEnter: (event: DragEvent) => {
        if (!isFileTransfer(event.dataTransfer)) return;
        event.preventDefault();
        depth.current++;
        setDragging(true);
      },
      onDragOver: (event: DragEvent) => {
        if (!isFileTransfer(event.dataTransfer)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = request.current ? "none" : "copy";
      },
      onDragLeave: (event: DragEvent) => {
        if (!isFileTransfer(event.dataTransfer)) return;
        depth.current = Math.max(0, depth.current - 1);
        if (!depth.current) setDragging(false);
      },
    },
    dropLabel: request.current
      ? "An upload is already in progress"
      : imagesOnly
        ? "Drop images to add them to your note"
        : "Drop LaTeX files or ZIP projects, images or 3D models at the cursor",
  };
}
