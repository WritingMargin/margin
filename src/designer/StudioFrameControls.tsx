import { useState } from "react";
import type { Studio, StudioStyle, StyleValues } from "../../shared/design-studio";
import { studioFrameKeys, type StudioFrame } from "../../shared/studio-styles";
import type { Theme } from "../../shared/types";
import Accordion from "../Accordion";
import { Button } from "../components/Button";
import type { LayoutArea } from "./layout-model";
import SelectField from "./SelectField";
import StudioStyleControls from "./StudioStyleControls";
import { TokenEditor } from "./StudioStyleLibrary";

const names: Record<StudioFrame, string> = {
  home: "Homepage", article: "Articles", guide: "Guides", page: "Custom pages",
  header: "Shared header", footer: "Shared footer", privacy: "Privacy", missing: "Missing pages",
};
const states = ["", "wide", "tablet", "compact", "dark", "print", "hover", "focus"] as const;
type State = typeof states[number];
type Props = { area: LayoutArea; theme: Theme; studio: Studio; save: (studio: Studio) => void };

function initialFrame(area: LayoutArea): StudioFrame {
  if (area.startsWith("page:")) return "page";
  if (area.startsWith("post:")) return "article";
  if (area.startsWith("card:")) return "home";
  return area as StudioFrame;
}

function patchFrame(style: StudioStyle, state: State, patch: StyleValues): StudioStyle {
  const previous = state ? style[state] : style;
  const next = Object.fromEntries(Object.entries({ ...previous, ...patch }).filter(([, value]) => value !== undefined));
  if (!state) return next;
  const result = { ...style };
  if (Object.keys(next).length) result[state] = next;
  else delete result[state];
  return result;
}

function FrameEditor({ area, theme, studio, save }: Props) {
  const [name, setName] = useState<StudioFrame>(() => initialFrame(area));
  const [state, setState] = useState<State>("");
  const style = studio.frames?.[name] ?? {};
  const values = state ? style[state] ?? {} : style;
  function replace(next: StudioStyle) {
    const frames = { ...studio.frames };
    if (Object.keys(next).length) frames[name] = next;
    else delete frames[name];
    save({ ...studio, frames: Object.keys(frames).length ? frames : undefined });
  }
  const update = (patch: StyleValues) => replace(patchFrame(style, state, patch));
  return <>
    <div className="studio-fields">
      <SelectField label="Frame" value={name} options={studioFrameKeys} format={key => names[key]} onChange={setName} />
      <SelectField label="Frame state" value={state} options={states} format={key => key || "Default"} onChange={setState} />
    </div>
    <p>Styles the outer frame across all {names[name].toLowerCase()} layouts. Use Size for a custom width.</p>
    <SelectField label="Frame edges" value={String(values.bleed ?? "")} options={["", "content", "full"]}
      format={key => key === "full" ? "Edge to edge" : key === "content" ? "Inside gutters" : "Default"}
      onChange={bleed => update({ bleed: bleed || undefined })} />
    <StudioStyleControls key={name} theme={theme} values={values} update={update} />
    <TokenEditor studio={studio} save={save} update={update} />
    {studio.frames?.[name] && <Button variant="text" onClick={() => replace({})}>Reset frame</Button>}
  </>;
}

export default function StudioFrameControls(props: Props) {
  return <Accordion title="Page frame"><FrameEditor key={props.area} {...props} /></Accordion>;
}
