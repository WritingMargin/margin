import { ArrowDown, ArrowUp } from "lucide-react";
import { useState } from "react";
import { arrangedGroups, groupParts, type StudioGroup, type StudioPart } from "../../shared/studio-components";
import type { Studio, StudioNode } from "../../shared/design-studio";
import Accordion from "../Accordion";
import { Button, IconButton } from "../components/Button";
import SelectField from "./SelectField";

type Props = {
  node: StudioNode;
  studio: Studio;
  change: (patch: Partial<StudioNode>) => void;
};

export function partName(key: string) {
  const words = key.replace(/[A-Z]/g, char => " " + char.toLowerCase());
  return words[0].toUpperCase() + words.slice(1);
}

function MoveButtons({ label, index, count, move }: {
  label: string; index: number; count: number; move: (to: number) => void;
}) {
  return <span>
    <IconButton label={`Move ${label} up`} disabled={!index} onClick={() => move(index - 1)}><ArrowUp size={15} /></IconButton>
    <IconButton label={`Move ${label} down`} disabled={index === count - 1} onClick={() => move(index + 1)}><ArrowDown size={15} /></IconButton>
  </span>;
}

function reorder<T>(items: T[], index: number, to: number) {
  const next = [...items];
  next.splice(to, 0, ...next.splice(index, 1));
  return next;
}

export function placePart(groups: StudioGroup[], part: StudioPart, target: number) {
  const next = groups.map(group => ({ ...group, parts: group.parts.filter(key => key !== part) }));
  if (target === next.length) next.push({ layout: "stack", parts: [part] });
  else next[target].parts.push(part);
  return next.filter(group => group.parts.length > 0);
}

function GroupControls({ node, studio, change, groups, selected }: Props & { groups: StudioGroup[]; selected: StudioPart }) {
  const index = groups.findIndex(group => group.parts.includes(selected));
  const group = groups[index];
  const position = group.parts.indexOf(selected);
  const targets = groups.map((_, i) => String(i));
  if (group.parts.length > 1) targets.push(String(groups.length));
  function edit(patch: Partial<StudioGroup>) {
    change({ groups: groups.map((item, i) => i === index ? { ...item, ...patch } : item) });
  }
  return <>
    <div className="studio-row">
      <span>{partName(selected)}</span>
      <MoveButtons label={partName(selected)} index={position} count={group.parts.length}
        move={to => edit({ parts: reorder(group.parts, position, to) })} />
    </div>
    <SelectField label="Place in" options={targets} value={String(index)}
      format={key => +key === groups.length ? "New group" : `Group ${+key + 1}`}
      onChange={key => change({ groups: placePart(groups, selected, +key) })} />
    <div className="studio-row">
      <span>Group {index + 1}</span>
      <MoveButtons label="group" index={index} count={groups.length}
        move={to => change({ groups: reorder(groups, index, to) })} />
    </div>
    <div className="studio-fields">
      <SelectField label="Group layout" value={group.layout ?? (node.kind === "tools" ? "row" : "stack")}
        options={["stack", "row", "grid"]} format={partName} onChange={layout => edit({ layout })} />
      <SelectField label="Group style" value={group.style ?? ""} options={["", ...Object.keys(studio.styles ?? {})]}
        format={name => name || "Default"} onChange={style => edit({ style: style || undefined })} />
    </div>
  </>;
}

export default function StudioGroups(props: Props) {
  const { node, change } = props;
  const [part, setPart] = useState<StudioPart>();
  if (!groupParts(node.kind).length) return null;
  const groups = arrangedGroups(node);
  const options = groups.flatMap(group => group.parts);
  const selected = part && options.includes(part) ? part : options[0];
  return <Accordion title="Arrange components">
    <p>Move a component within its group or place it in a new one. Groups set the reading order.</p>
    {groups.map((group, i) => <p key={i}><strong>Group {i + 1}</strong> · {group.parts.map(partName).join(", ")}</p>)}
    <SelectField label="Component" options={options} value={selected} format={partName} onChange={setPart} />
    <GroupControls {...props} groups={groups} selected={selected} />
    {node.groups && <Button variant="text" onClick={() => change({ groups: undefined })}>Reset arrangement</Button>}
  </Accordion>;
}
