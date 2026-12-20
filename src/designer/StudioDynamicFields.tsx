import { useState } from "react";
import { X } from "lucide-react";
import type { Studio, StudioNode } from "../../shared/design-studio";
import type { Post } from "../../shared/types";
import { canCondition } from "../../shared/studio-dynamic";
import Accordion from "../Accordion";
import { Button, IconButton } from "../components/Button";
import { Toggle } from "./controls";
import DesignAssetField from "./DesignAssetField";
import SelectField from "./SelectField";

type Props = { studio: Studio; node: StudioNode; change: (patch: Partial<StudioNode>) => void };
type Library = { studio: Studio; save: (next: Studio) => void };
type Condition = NonNullable<StudioNode["when"]>;
type Filter = NonNullable<NonNullable<StudioNode["source"]>["filter"]>;
type Parameter = NonNullable<Studio["parameters"]>[string][string];

function names(studio: Studio) {
  return [...new Set(Object.values(studio.metadata ?? {}).flatMap(fields => Object.keys(fields)))].sort();
}
function contains(root: StudioNode, id: StudioNode): boolean {
  return root === id || [...root.children ?? [], ...Object.values(root.slots ?? {})].some(child => contains(child, id));
}
function cardFor(studio: Studio, node: StudioNode) {
  return Object.entries(studio.cards ?? {}).find(([, root]) => contains(root, node))?.[0] ?? "";
}
function componentSources(studio: Studio, node: StudioNode, expected: string) {
  const definition = Object.values(studio.components ?? {}).find(item => contains(item.root,node));
  const entries = Object.entries(definition?.props ?? {}).filter(([, prop]) => prop.type === expected);
  return Object.fromEntries(entries.map(([name]) => ["prop." + name, "Component input · " + name]));
}
export function dynamicSources(studio: Studio, node: StudioNode, field: "text" | "alt" | "src" | "href") {
  const sources: Record<string, string> = {};
  for (const name of names(studio)) sources["meta." + name] = "Post field · " + name;
  const card = cardFor(studio, node);
  const expected = { text: "text", alt: "text", src: "image", href: "link" }[field];
  for (const [name, type] of Object.entries(studio.parameters?.[card] ?? {})) {
    if (type === expected) sources["param." + name] = "Card input · " + name;
  }
  Object.assign(sources, componentSources(studio,node,expected));
  const value = node[field];
  if (typeof value === "object" && /^(meta|param|prop)\./.test(value.bind)) sources[value.bind] = sources[value.bind] || value.bind;
  return sources;
}

export function FieldMatch({ studio, value, update }: { studio: Studio; value?: Partial<Filter>; update: (next?: Filter) => void }) {
  const options = [...new Set(["", value?.field ?? "", ...names(studio)])];
  if (options.length < 2) return null;
  return <>
    <SelectField label="Post field" value={value?.field ?? ""} options={options} format={field => field || "Any"}
      onChange={field => update(field ? { field } : undefined)} />
    {value?.field && <label>Matches<input value={value.equals ?? ""} placeholder="Any non-empty value" maxLength={2048}
      onChange={event => update({ field: value.field!, equals: event.target.value || undefined })} /></label>}
  </>;
}

function ConditionFields({ studio, value, update }: { studio: Studio; value: Condition; update: (next: Condition) => void }) {
  const featured = value.featured === undefined ? "" : String(value.featured);
  const change = (patch: Partial<Condition>) => update({ ...value, ...patch });
  return <>
    <div className="studio-fields">
      <SelectField label="Writing" value={value.contentType ?? ""} options={["", "article", "guide"]}
        format={type => type || "All types"} onChange={type => change({ contentType: type || undefined })} />
      <SelectField label="Featured status" value={featured} options={["", "true", "false"]}
        format={key => key === "" ? "Any" : key === "true" ? "Featured" : "Not featured"}
        onChange={key => change({ featured: key === "" ? undefined : key === "true" })} />
      <label>Post topic<input maxLength={50} value={value.tag ?? ""} onChange={event => change({ tag: event.target.value || undefined })} /></label>
      <FieldMatch studio={studio} value={value} update={next => change({ field: next?.field, equals: next?.equals })} />
    </div>
    <Toggle label="Invert match" value={!!value.not} onChange={not => change({ not: not || undefined })} />
  </>;
}

function StyleMatches({ studio, node, change }: Props) {
  const styles = Object.keys(studio.styles ?? {});
  const variants = node.variants ?? [];
  if (!styles.length && !variants.length) return null;
  function remove(index: number) {
    const next = variants.filter((_, i) => i !== index);
    change({ variants: next.length ? next : undefined });
  }
  return <>
    {variants.map((variant, index) => {
      const update = (patch: Partial<typeof variant>) => change({ variants: variants.map((v,i) => i === index ? { ...variant, ...patch } : v) });
      return <div key={index} className="studio-block">
        <SelectField label={"Style " + (index + 1)} value={variant.style} options={styles} onChange={style => update({ style })} />
        <ConditionFields studio={studio} value={variant.when} update={when => update({ when })} />
        <Button variant="text" onClick={() => remove(index)}>Remove style rule</Button>
      </div>;
    })}
    {variants.length < 6 && <Button variant="text" onClick={() => change({ variants: [...variants, { when: { featured: true }, style: styles[0] }] })}>
      Add conditional style
    </Button>}
  </>;
}

function Affixes({ node, change }: Props) {
  const key = node.kind === "image" ? "alt" : "text";
  const value = node[key];
  if (typeof value !== "object") return null;
  return <div className="studio-fields">
    {(["prefix", "suffix"] as const).map(name => <label key={name}>{name === "prefix" ? "Before text" : "After text"}
      <input value={value[name] ?? ""} maxLength={100} onChange={event => change({ [key]: { ...value, [name]: event.target.value || undefined } })} />
    </label>)}
  </div>;
}

export function DynamicOptions(props: Props) {
  const { node, studio, change } = props;
  const eligible = canCondition(node);
  if (!eligible && !Object.keys(studio.styles ?? {}).length) return null;
  return <Accordion title="Post conditions">
    <Affixes {...props} />
    {eligible && <Toggle label="Show only matching posts" value={!!node.when} onChange={enabled => change({ when: enabled ? { featured: true } : undefined })} />}
    {node.when && <ConditionFields studio={studio} value={node.when} update={when => change({ when })} />}
    <StyleMatches {...props} />
    <small>All conditions must match. The first matching style applies. Outside posts and cards, conditions use the latest post.</small>
  </Accordion>;
}

export function AddField({ fields, label, add }: { fields: string[]; label: string; add: (name: string) => void }) {
  const [name, setName] = useState("");
  const valid = /^[a-z][a-z0-9-]{0,63}$/.test(name) && !fields.includes(name);
  return <>
    <label>{label} name<input value={name} placeholder="e.g. station" maxLength={64} onChange={event => setName(event.target.value.toLowerCase())} /></label>
    {!!name && !valid && <small>Choose a unique name beginning with a letter. Use letters, numbers and hyphens.</small>}
    <Button variant="text" disabled={!valid} onClick={() => { add(name); setName(""); }}>Add {label.toLowerCase()}</Button>
  </>;
}

function PostFields({ studio, save, posts }: Library & { posts: Post[] }) {
  const [selected, setSelected] = useState("");
  const titles = new Map(posts.filter(post => post.status === "published").map(post => [post.slug, post.title]));
  const options = [...new Set([...titles.keys(), ...Object.keys(studio.metadata ?? {})])];
  const slug = options.includes(selected) ? selected : options[0];
  const values = studio.metadata?.[slug] ?? {};
  const edit = (key: string, value?: string) => {
    const row = { ...values };
    if (value === undefined) delete row[key]; else row[key] = value;
    const metadata = { ...studio.metadata, [slug]: row };
    if (!Object.keys(row).length) delete metadata[slug];
    save({ ...studio, metadata });
  };
  if (!slug) return null;
  return <Accordion title="Post fields">
    <small>Attach public text, links or artwork to a post by slug. Fields travel with your design.</small>
    <SelectField label="Post" value={slug} options={options} format={key => titles.get(key) ?? key} onChange={setSelected} />
    {Object.entries(values).map(([name, value]) => <div key={name} className="studio-block">
      <label>{name}<input maxLength={2048} value={value} onChange={event => edit(name, event.target.value)} /></label>
      <div className="studio-buttons">
        <DesignAssetField label={"Choose artwork for " + name} kind="image" value={value} onChange={url => edit(name, url ?? "")} />
        <IconButton label={"Remove field " + name} onClick={() => edit(name)}><X size={14} /></IconButton>
      </div>
    </div>)}
    {Object.keys(values).length < 24 && <AddField fields={Object.keys(values)} label="Field" add={key => edit(key, "")} />}
  </Accordion>;
}

function CardInputs({ studio, save }: Library) {
  const [selected, setSelected] = useState("");
  const cards = Object.keys(studio.cards ?? {});
  const card = cards.includes(selected) ? selected : cards[0];
  const inputs = studio.parameters?.[card] ?? {};
  function edit(name: string, type?: Parameter) {
    const next = { ...inputs };
    if (type) next[name] = type; else delete next[name];
    const parameters = { ...studio.parameters, [card]: next };
    if (!Object.keys(next).length) delete parameters[card];
    save({ ...studio, parameters });
  }
  if (!card) return null;
  return <Accordion title="Card inputs">
    <small>Define the values a reusable card accepts. Bind them in the card and supply them in each collection.</small>
    <SelectField label="Shared card" value={card} options={cards} onChange={setSelected} />
    {Object.entries(inputs).map(([name, type]) => <div key={name} className="studio-buttons">
      <SelectField label={name} value={type} options={["text", "link", "image"]} onChange={type => edit(name, type)} />
      <IconButton label={"Remove input " + name} onClick={() => edit(name)}><X size={14} /></IconButton>
    </div>)}
    {Object.keys(inputs).length < 12 && <AddField fields={Object.keys(inputs)} label="Input" add={key => edit(key, "text")} />}
  </Accordion>;
}

export function DynamicLibrary(props: Library & { posts: Post[] }) {
  return <><PostFields {...props} /><CardInputs {...props} /></>;
}
