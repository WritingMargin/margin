import { builtInCards, studioText, type Studio, type StudioNode } from "../../shared/design-studio";
import type { Post } from "../../shared/types";
import Accordion from "../Accordion";
import { Button } from "../components/Button";
import Select from "../components/Select";
import { imageVariables, linkVariables } from "../../shared/template-sections";
import { dynamicSources, FieldMatch } from "./StudioDynamicFields";
import DesignAssetField from "./DesignAssetField";
import { Toggle } from "./controls";
import SelectField from "./SelectField";

type Props = { node: StudioNode; studio: Studio; change: (patch: Partial<StudioNode>) => void; posts: Post[] };
type Source = NonNullable<StudioNode["source"]>;
type Options = { source: Source; update: (patch: Partial<Source>) => void };

function PostChoices({ posts, value, label, change }: {
  posts: Post[]; value?: string[]; label: string; change: (slugs?: string[]) => void;
}) {
  const titles = new Map(posts.map(post => [post.slug, post.title]));
  const options = [...new Set([...(value ?? []), ...titles.keys()])];
  return <>
    <label>{label}
      <Select multiple size={4} value={value ?? []} onChange={e => {
        const slugs = Array.from(e.target.selectedOptions, option => option.value);
        change(slugs.length ? slugs : undefined);
      }}>
        {options.map(slug => <option key={slug} value={slug}>{titles.get(slug) ?? slug}</option>)}
      </Select>
    </label>
    {!!value?.length && <Button variant="text" onClick={() => change()}>Clear selection</Button>}
  </>;
}

function Filters({ source, update, posts, studio }: Options & { posts: Post[]; studio: Studio }) {
  const featured = source.featured === undefined ? "" : String(source.featured);
  return <Accordion title="Filter posts">
    <div className="studio-fields">
      <SelectField label="Content type" value={source.contentType ?? ""} options={["", "article", "guide"]}
        format={type => ({ "": "All writing", article: "Articles", guide: "Guides" })[type]}
        onChange={contentType => update({ contentType: contentType || undefined })} />
      <SelectField label="Featured" value={featured} options={["", "true", "false"]}
        format={value => value === "" ? "All posts" : value === "true" ? "Featured only" : "Not featured"}
        onChange={value => update({ featured: value === "" ? undefined : value === "true" })} />
      <label>Topic<input placeholder="All topics" maxLength={50} value={source.tag ?? ""} onChange={e => update({ tag: e.target.value || undefined })} /></label>
      <FieldMatch studio={studio} value={source.filter} update={filter => update({ filter })} />
      <label>Skip first<input type="number" min={0} max={1000} value={source.offset ?? 0}
        onChange={e => update({ offset: +e.target.value || undefined })} /></label>
    </div>
    <PostChoices label="Specific posts" posts={posts} value={source.slugs} change={slugs => update({ slugs })} />
    <PostChoices label="Exclude posts" posts={posts} value={source.exclude} change={exclude => update({ exclude })} />
  </Accordion>;
}

function Ordering({ source, update, groups }: Options & { groups: boolean }) {
  return <div className="studio-fields">
    <SelectField label="Order" value={source.sort ?? ""} options={["", "newest", "oldest", "title", "updated"]}
      format={sort => ({ "": source.slugs?.length ? "Selected order" : "Default", newest: "Newest first", oldest: "Oldest first", title: "Title", updated: "Recently updated" })[sort]}
      onChange={sort => update({ sort: sort || undefined })} />
    {groups && <SelectField label="Group by" value={source.groupBy ?? ""} options={["", "year", "month", "topic"]}
      format={key => ({ "": "None", year: "Year", month: "Month", topic: "First topic" })[key]}
      onChange={groupBy => update({ groupBy: groupBy || undefined })} />}
    <SelectField label="Repeated posts" value={source.duplicates ?? "allow"}
      options={["skip", "allow"]} format={mode => mode === "skip" ? "Skip duplicates" : "Allow duplicates"}
      onChange={duplicates => update({ duplicates })} />
    <label>Posts per page<input type="number" min={1} max={12} value={source.limit} onChange={e => update({ limit: +e.target.value })} /></label>
  </div>;
}

export function SourceFields({ source, posts, studio, set, groups = true }: Pick<Props, "posts" | "studio"> & {
  source: Source; set: (source: Source) => void; groups?: boolean;
}) {
  const update = (patch: Partial<Source>) => set({ ...source, ...patch });
  return <>
    <Ordering source={source} update={update} groups={groups} />
    {groups && <Toggle label="Show pagination" value={!!source.paginate} onChange={paginate => update({ paginate: paginate || undefined })} />}
    <Filters studio={studio} source={source} update={update} posts={posts} />
  </>;
}

export default function Collection({ node, change, posts, studio }: Props) {
  const cards = [...new Set([...builtInCards, ...Object.keys(studio.cards ?? {})])];
  return <>
    <SelectField label="Card" value={node.card ?? "compact-link"} options={cards} onChange={card => change({ card, params: undefined })} />
    <CardArguments node={node} studio={studio} change={change} />
    <Toggle label="Link entire card" description="One link to the post replaces links inside the card."
      value={!!node.linkCard} onChange={linkCard => change({ linkCard: linkCard || undefined })} />
    {node.source && <SourceFields studio={studio} posts={posts} source={node.source} set={source => change({ source })} />}
    <label>Empty collection message<input placeholder="Hide when empty" value={node.fallback ?? ""} onChange={e => change({ fallback: e.target.value })} /></label>
  </>;
}

type Inputs = Omit<Props, "posts">;
type Argument = NonNullable<StudioNode["params"]>[string];
function CardArguments({ studio, node, change }: Inputs) {
  const inputs = Object.entries(studio.parameters?.[node.card ?? ""] ?? {});
  if (!inputs.length) return null;
  const update = (key: string, value?: Argument) => {
    const params = { ...node.params };
    if (value === undefined) delete params[key]; else params[key] = value;
    change({ params });
  };
  return <Accordion title="Values for this card">
    {inputs.map(([name, type]) => <BoundValue key={name} type={type} name={name} value={node.params?.[name]}
      fields={dynamicSources(studio, node, "text")} update={value => update(name, value)} />)}
  </Accordion>;
}
export function BoundValue({ type, name, value, fields, update, placeholder = "Use card default" }: {
  placeholder?: string;
  type: "text" | "link" | "image"; name: string; value?: Argument; fields: Record<string, string>; update: (value?: Argument) => void;
}) {
  const vars = { text: studioText, image: imageVariables, link: linkVariables }[type];
  const bound = typeof value === "object";
  const literal = bound ? value.fallback : value;
  const current = bound ? value.bind : "";
  const options = [...new Set(["", ...vars, ...Object.keys(fields), current])];
  const set = (text?: string) => update(bound ? { ...value, fallback: text } : text);
  return <div className="studio-fields">
    <SelectField label={name + " source"} value={current} options={options} format={key => fields[key] ?? (key || "Custom")}
      onChange={bind => update(bind ? { bind } : undefined)} />
    <label>{name}{bound && " fallback"}<input maxLength={type === "text" ? 2000 : 2048} value={literal ?? ""}
      placeholder={placeholder} onChange={event => set(event.target.value || undefined)} /></label>
    {type === "image" && <DesignAssetField label={"Choose artwork for " + name} kind="image" value={literal} onChange={set} />}
  </div>;
}
