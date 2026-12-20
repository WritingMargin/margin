import InteractiveFields from "./InteractiveFields";
import { DynamicOptions, dynamicSources } from "./StudioDynamicFields";
import { NativeParts } from "./NativeParts";
import { useState } from "react";
import DesignAssetField from "./DesignAssetField";
import Collection from "./StudioCollectionFields";
import { studioText, type Studio, type StudioNode, type StudioStyle, type StyleValues } from "../../shared/design-studio";
import { imageVariables, linkVariables } from "../../shared/template-sections";
import StudioStyleControls from "./StudioStyleControls";
import StudioStyleLibrary from "./StudioStyleLibrary";
import type { Post, Theme } from "../../shared/types";
import Accordion from "../Accordion";
import { Button } from "../components/Button";

import { Toggle } from "./controls";
import SelectField from "./SelectField";
import { uniqueName } from "./layout-model";

const fieldNames: Record<string, string> = {
  "blog.title": "Publication name", "blog.description": "Publication description", "blog.url": "Homepage", "blog.logo": "Logo",
  "homepage.title": "Welcome headline", "homepage.description": "Introduction", "homepage.image": "Welcome image",
  "content.title": "Post title", "content.description": "Excerpt", "content.cover": "Cover image",
  "content.slug": "Post slug", "content.type": "Post type", "content.featured": "Featured status", "content.updated": "Updated date",
  "content.date": "Publication date", "content.topics": "Topics", "content.url": "Post link",
};
const roles = { p: "Paragraph", h1: "Page title", h2: "Heading", h3: "Subheading", span: "Inline text" };
type Fields = { node: StudioNode; studio: Studio; change: (patch: Partial<StudioNode>) => void };
type BlockProps = Fields & { posts: Post[] };
function Binding({ node, studio, change, field, title }: Fields & { field: "text" | "alt" | "href" | "src"; title: string }) {
  const value = node[field];
  const bound = typeof value === "object";
  const sources = dynamicSources(studio, node, field);
  const options = { text: studioText, alt: studioText, href: linkVariables, src: imageVariables }[field];
  const input = bound ? value.fallback : value;
  const update = (text = "") => change({ [field]: bound ? { ...value, fallback: text } : text });
  return <div className="studio-fields proof-binding">
    <SelectField label={title + " source"} value={bound ? value.bind : ""}
      options={["", ...options, ...Object.keys(sources)]} format={key => key ? fieldNames[key] ?? sources[key] ?? key : "Custom"}
      onChange={bind => change({ [field]: bind ? { bind } : "" })}
    />
    <label>{title}{bound && " fallback"}<input value={input ?? ""} onChange={e => update(e.target.value)} /></label>
    {field === "src" && <DesignAssetField label={bound ? "Choose fallback image" : "Choose image"} kind="image" value={input} onChange={update} />}
  </div>;
}

function Tracks({ node, change }: Fields) {
  const columns = node.columns!;
  return <div className="studio-fields">
    {(["wide", "compact"] as const).map(size => {
      const current = columns[size]?.join(" ") ?? "1fr";
      const patterns = new Set(["1fr", "1fr 1fr", "2fr 1fr", "1fr 2fr", "3fr 1fr", "1fr 3fr", "1fr 1fr 1fr", "1fr 1fr 1fr 1fr", current]);
      return <SelectField key={size} label={size === "wide" ? "Desktop columns" : "Mobile columns"}
        value={current} options={[...patterns]} format={track => track.replaceAll("fr", "").replaceAll(" ", " ∶ ")}
        onChange={track => change({ columns: { ...columns, [size]: track.split(" ") } })}
      />;
    })}
  </div>;
}
export function BlockFields(props: BlockProps) {
  return <>
    <BlockOptions {...props} />
    <InteractiveFields {...props} />
    <NativeParts key={props.node.id} {...props} />
    <DynamicOptions {...props} />
  </>;
}
function BlockOptions(props: BlockProps) {
  const { node, change } = props;
  switch (node.kind) {
    case "collection": return <Collection {...props} />;
    case "grid": return <Tracks {...props} />;
    case "body": return <SelectField label="Contents position" value={node.contents ?? ""}
      options={["", "left", "right", "top", "off"]} format={key => key || "Use post preference"}
      onChange={contents => change({ contents: contents || undefined })}
    />;
    case "text": return <>
      <Binding {...props} field="text" title="Text" />
      <SelectField label="Text role" value={node.as ?? "p"} options={Object.keys(roles) as (keyof typeof roles)[]}
        format={role => roles[role]} onChange={as => change({ as })} />
    </>;
    case "link": return <><Binding {...props} field="text" title="Label" /><Binding {...props} field="href" title="Destination" /></>;
    case "image": return <><Binding {...props} field="src" title="Image" /><Binding {...props} field="alt" title="Alt text" /></>;
    case "feed": return <p>Search, topics and pagination follow your feed settings in Customize.</p>;
    default: return null;
  }
}

type Variant = "wide" | "tablet" | "compact" | "dark" | "print" | "hover" | "focus";
type EditorProps = Fields & { save: (studio: Studio) => void; theme: Theme };

function describeValue(value: string | number, tokens: Studio["tokens"]) {
  if (typeof value === "string" && value.startsWith("$")) return value + " (" + (tokens?.[value.slice(1)] ?? "missing") + ")";
  return String(value);
}

function Resolved({ node, shared, variant, tokens }: { node: StudioNode; shared: StudioStyle; variant: Variant | ""; tokens: Studio["tokens"] }) {
  const winners = new Map<string, string>();
  const add = (source: string, rule?: StyleValues) => {
    for (const [key, value] of Object.entries(rule ?? {})) {
      if (typeof value === "string" || typeof value === "number") winners.set(key, describeValue(value, tokens) + " · " + source);
    }
  };
  add("shared", shared);
  if (node.gap !== undefined) winners.set("gap", node.gap + " · layout");
  add("block", node.css);
  const states: Variant[] = variant === "compact" ? ["tablet", "compact"] : variant ? [variant] : [];
  for (const state of states) {
    add("shared " + state, shared[state]);
    add("block " + state, node.css?.[state]);
  }
  return <Accordion title="Effective overrides">
    <p>These values apply before scoped CSS. Other properties follow page and publication defaults.</p>
    {[...winners].map(([key, value]) => <div className="studio-row" key={key}><code>{key}</code><span>{value}</span></div>)}
  </Accordion>;
}

function ruleFor(style: StudioStyle, variant: Variant | "") {
  return variant ? style[variant] ?? {} : style;
}

export function StyleFields({ node, studio, theme, save, change }: EditorProps) {
  const [variant, setVariant] = useState<Variant | "">("");
  const [editShared, setShared] = useState(false);
  const styles = studio.styles ?? {};
  const shared = styles[node.style ?? ""] ?? {};
  const create = () => {
    const key = uniqueName(Object.keys(styles), "style");
    save({ ...studio, styles: { ...styles, [key]: {} } });
  };
  const editing = editShared && !!node.style;
  const target = editing ? shared : node.css ?? {};
  const values = ruleFor(target, variant);
  const update = (patch: StyleValues) => {
    const rule = { ...values, ...patch };
    const next = variant ? { ...target, [variant]: rule } : rule;
    if (editing) save({ ...studio, styles: { ...styles, [node.style!]: next } });
    else change({ css: next });
  };
  return <Accordion className="studio-style" title="Appearance">
    <div className="studio-fields">
      <SelectField label="Shared style" value={node.style ?? ""}
        options={["", ...Object.keys(styles)]} format={name => name || "None"}
        onChange={style => change({ style: style || undefined })} />
      <SelectField label="State" value={variant} options={["", "wide", "tablet", "compact", "dark", "print", "hover", "focus"]}
        format={name => name || "Default"} onChange={setVariant} />
    </div>
    {node.style && <Toggle label="Edit shared style everywhere" value={editing} onChange={setShared} />}
    <StudioStyleControls values={values} theme={theme} update={update} />
    <Button variant="text" onClick={create}>New shared style</Button>
    <StudioStyleLibrary studio={studio} save={save} nodeId={node.id} update={update} />
    <Resolved node={node} shared={shared} variant={variant} tokens={studio.tokens} />
  </Accordion>;
}
