import type { StudioNode } from "../../shared/design-studio";
import { interactiveKinds } from "../../shared/studio-interactive";
import Accordion from "../Accordion";
import { Toggle } from "./controls";
import SelectField from "./SelectField";

type Props = { node: StudioNode; change: (patch: Partial<StudioNode>) => void };

const names = {
  tabs: ["Tab group name", "Tab"], accordion: ["Accordion name", "Section"],
  gallery: ["Gallery name", "Slide"], navigation: ["Menu label", "Link"],
} as const;

function CollectionTools({ node, change }: Props) {
  return <Accordion title="Reader filters">
    <p className="muted">Readers can narrow the posts on this page without leaving the collection.</p>
    <Toggle label="Search this collection" value={!!node.searchable}
      onChange={searchable => change({ searchable: searchable || undefined })} />
    <Toggle label="Filter by topic" value={!!node.filterable}
      onChange={filterable => change({ filterable: filterable || undefined })} />
    {(node.filterable || node.searchable) && <LabelField title="Filter group name" node={node} change={change} />}
  </Accordion>;
}

function LabelField({ title, node, change }: Props & { title: string }) {
  return <label>{title}
    <input maxLength={80} value={node.label ?? ""} onChange={event => change({ label: event.target.value || undefined })} />
  </label>;
}

function PanelFields({ node, change, noun }: Props & { noun: string }) {
  const items = node.children ?? [];
  const labels = items.map((item, index) => item.label || noun + " " + (index + 1));
  function setLabel(index: number, label: string) {
    change({ children: items.map((item, i) => i === index ? { ...item, label: label || undefined } : item) });
  }
  return <>
    <SelectField label="Show first" value={node.initial?.toString() ?? ""}
      options={["", ...items.map((_, index) => String(index))]}
      format={index => index ? labels[Number(index)] : node.kind === "accordion" ? "All collapsed" : "First item"}
      onChange={index => change({ initial: index ? Number(index) : undefined })} />
    <Accordion title={noun + " labels"}>
      {items.map((item, index) => <label key={item.id}>{noun} {index + 1}
        <input value={item.label ?? ""} maxLength={80} placeholder={noun + " " + (index + 1)}
          onChange={event => setLabel(index, event.target.value)} />
      </label>)}
    </Accordion>
  </>;
}

export default function InteractiveFields({ node, change }: Props) {
  if (node.kind === "collection") return <CollectionTools node={node} change={change} />;
  const kind = interactiveKinds.find(key => key === node.kind);
  if (!kind) return null;
  const [title, noun] = names[kind];
  return <>
    <LabelField title={title} node={node} change={change} />
    {kind === "navigation" ? <p className="muted">Add links below. The menu folds at the compact breakpoint.</p> :
      <PanelFields node={node} change={change} noun={noun} />}
  </>;
}
