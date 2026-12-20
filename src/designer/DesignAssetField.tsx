import { useEffect, useRef, useState } from "react";
import { Check, Copy, FolderOpen, Type, Upload, Video, X } from "lucide-react";
import AdminModal from "../components/AdminModal";
import { Button, IconButton } from "../components/Button";
import { sitePath } from "../base-path";
import { designRequest } from "./design-api";
import "./design-assets.css";

type AssetKind = "font" | "image";
type Asset = { id: string; name: string; contentType: string; url: string; size: number };
type Picker = { kind?: AssetKind; value?: string; onSelect?: (url: string) => void };
type Field = { label: string; kind: AssetKind; value?: string; onChange: (url?: string) => void; disabled?: boolean };

const imageTypes = "image/png,image/jpeg,image/webp,image/gif";
const fontType = "font/woff2";
const accepts = { image: imageTypes, font: ".woff2,font/woff2", all: imageTypes + ",.woff2,font/woff2" };

async function uploadAsset(file: File) {
  if (file.size > 4 * 1024 * 1024) throw new Error("Choose a file up to 4 MiB.");
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("Could not read this file."));
    reader.readAsDataURL(file);
  });
  const contentType = /\.woff2$/i.test(file.name) ? fontType : file.type;
  return designRequest<Asset>("/assets", { name: file.name, contentType, data });
}

function useAssets() {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    designRequest<{ assets: Asset[] }>("/assets", undefined, "GET", controller.signal)
      .then(result => setAssets(result.assets))
      .catch(error => { if (!controller.signal.aborted) setError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, []);
  const upload = async (file: File) => {
    setError("");
    setBusy(true);
    try {
      const asset = await uploadAsset(file);
      setAssets(existing => [asset, ...existing]);
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  };
  return { assets, busy, error, upload };
}

function AssetItem({ item, value, onSelect }: Picker & { item: Asset }) {
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(item.url); setCopied(true); }
    catch { setManual(true); }
  }
  return <li>
    {item.contentType.startsWith("video/") ? <Video size={24} aria-hidden /> : item.contentType === fontType ? <Type size={24} aria-hidden /> :
      <img loading="lazy" src={sitePath(item.url)} width={44} height={44} alt="" />}
    <div>
      <strong>{item.name}</strong>
      <small>{item.contentType.split("/")[1].toUpperCase()} · {Math.ceil(item.size / 1024)} KiB</small>
      {manual && <input aria-label="Asset path" readOnly value={item.url} onFocus={event => event.target.select()} />}
    </div>
    {onSelect ? <Button aria-label={"Use " + item.name} aria-pressed={value === item.url} onClick={() => onSelect(item.url)}>
      {value === item.url ? "Selected" : "Use"}
    </Button> : <IconButton label={copied ? "Copied" : "Copy path for " + item.name} onClick={copy}>
      {copied ? <Check size={16} /> : <Copy size={16} />}
    </IconButton>}
  </li>;
}

function Library({ kind, value, onSelect, close }: Picker & { close: () => void }) {
  const { assets, busy, error, upload } = useAssets();
  const input = useRef<HTMLInputElement>(null);
  const visible = assets.filter(asset => !kind || asset.contentType.startsWith(kind + "/"));
  return <AdminModal title="Design assets" closeLabel="Close design assets" onClose={close}>
    <p>Choose artwork or a font you have permission to publish. Files stay private until you share a preview or publish a design that uses them.</p>
    <Button disabled={busy} onClick={() => input.current?.click()}><Upload size={15} />Upload asset</Button>
    <input ref={input} type="file" hidden aria-label="Upload asset" accept={accepts[kind ?? "all"]} onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (file) void upload(file);
    }} />
    <p>{kind === "font" ? "WOFF2" : kind === "image" ? "PNG, JPEG, WebP or GIF" : "PNG, JPEG, WebP, GIF or WOFF2"} · up to 4 MiB each</p>
    {error && <div role="alert" className="error-box">{error}</div>}
    {busy ? <p role="status">Updating library…</p> : <ul className="design-assets">
      {visible.map(item => <AssetItem key={item.id} item={item} value={value} onSelect={onSelect} />)}
    </ul>}
    {!busy && !visible.length && <p>No matching files yet. Upload one to use it in any design.</p>}
  </AdminModal>;
}

export function DesignAssetLibrary() {
  const [open, setOpen] = useState(false);
  return <>
    <Button variant="text" onClick={() => setOpen(true)}><FolderOpen size={15} />Design assets</Button>
    {open && <Library close={() => setOpen(false)} />}
  </>;
}

export default function DesignAssetField({ label, kind, value, onChange, disabled }: Field) {
  const [open, setOpen] = useState(false);
  const current = value?.startsWith("/api/public/design-assets/") ? value : undefined;
  return <div className="design-asset-field">
    <Button variant="text" aria-label={label} disabled={disabled} onClick={() => setOpen(true)}>
      {current && kind === "image" ? <img src={sitePath(current)} alt="" width={26} height={26} /> : <FolderOpen size={15} />}
      {label}
    </Button>
    {current && <IconButton disabled={disabled} label={"Clear " + label} onClick={() => onChange()}><X size={14} /></IconButton>}
    {open && <Library kind={kind} value={current} close={() => setOpen(false)}
      onSelect={url => { onChange(url); setOpen(false); }} />}
  </div>;
}
