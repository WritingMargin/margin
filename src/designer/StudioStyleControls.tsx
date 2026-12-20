import { useState } from "react";
import { styleRules, type StyleKey, type StyleValues } from "../../shared/studio-styles";
import { fontIds, typography, type BlogFont } from "../../shared/typography";
import type { Theme } from "../../shared/types";
import { Button } from "../components/Button";
import { PublicationColorInput } from "./PublicationAppearance";
import DesignAssetField from "./DesignAssetField";
import SelectField from "./SelectField";

type Props = { values: StyleValues; theme: Theme; update: (patch: StyleValues) => void };
type FieldProps = Props & { property: StyleKey };

const groups = {
  Basics: ["color", "background", "font", "fontSize", "lineHeight", "align", "padding", "gap", "radius", "maxWidth"],
  Typography: ["font", "fontSize", "fontWeight", "fontStyle", "lineHeight", "letterSpacing", "wordSpacing", "textIndent", "align", "textWrap", "textTransform", "textDecoration", "decorationColor", "decorationStyle", "underlineOffset"],
  Placement: ["position", "zIndex", "top", "bottom", "left", "right", "overlapX", "overlapY", "bleed"],
  Layout: ["display", "order", "flexDirection", "flexWrap", "flexBasis", "flexGrow", "flexShrink", "alignItems", "alignSelf", "justifyContent", "justifyItems", "justifySelf"],
  Grid: ["display", "gridColumns", "gridRows", "gridAutoFlow", "columnStart", "columnSpan", "rowStart", "rowSpan", "gap", "columnGap", "rowGap"],
  Size: ["width", "height", "minWidth", "maxWidth", "minHeight", "maxHeight", "imageRatio", "objectFit", "objectPosition"],
  Spacing: ["gap", "columnGap", "rowGap", "padding", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "margin", "marginTop", "marginRight", "marginBottom", "marginLeft"],
  Borders: ["borderColor", "borderStyle", "radius", "borderWidth", "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth"],
  Background: ["background", "backgroundSize", "backgroundPosition", "backgroundRepeat"],
  Motion: ["transition", "easing", "lift", "scale"],
} satisfies Record<string, StyleKey[]>;

const names: Partial<Record<StyleKey, string>> = {
  overlapX: "Horizontal overlap", overlapY: "Vertical overlap", zIndex: "Layer", bleed: "Bleed",
  color: "Text color", font: "Typeface", align: "Alignment", borderWidth: "Border",
  flexDirection: "Direction", flexWrap: "Wrap", gridColumns: "Columns", transition: "Transition",
};
const palette = { color: "text", background: "background", borderColor: "accent", decorationColor: "accent" } as const;

export function styleTitle(key: StyleKey) {
  const title = names[key] ?? key.replace(/[A-Z]/g, letter => " " + letter.toLowerCase());
  return title[0].toUpperCase() + title.slice(1);
}

export function styleInput(text: string) {
  const value = text.trim();
  return /^-?\d+(?:\.\d+)?$/.test(value) ? Number(value) : text;
}

function Property({ property, values, theme, update }: FieldProps) {
  const rule = styleRules[property];
  const label = styleTitle(property);
  const value = values[property] ?? "";
  const change = (next: string | number) => update({ [property]: next === "" ? undefined : next });
  if (typeof value === "string" && value.startsWith("$")) {
    return <label>{label}<Button variant="text" onClick={() => change("")}>Clear {value}</Button></label>;
  }
  if (Object.hasOwn(palette, property)) {
    const fallback = theme[palette[property as keyof typeof palette]];
    return <label>{label}<PublicationColorInput label={label} value={String(value)} inherited={fallback} onChange={change} /></label>;
  }
  if (property === "font") {
    return <SelectField label={label} value={String(value)} options={["", ...fontIds]}
      format={id => id ? typography[id as BlogFont].name : "Inherit"} onChange={change} />;
  }
  if (rule.min === undefined && rule.choices) {
    return <SelectField label={label} value={String(value)} options={["", ...rule.choices]}
      format={choice => choice || "Inherit"} onChange={change} />;
  }
  return <NumericField property={property} value={value} onChange={change} />;
}

function NumericField({ property, value, onChange }: {
  property: StyleKey; value: string | number; onChange: (value: string | number) => void;
}) {
  const rule = styleRules[property];
  const allowUnits = rule.kind === "size" || rule.kind === "fluid" || rule.choices;
  const label = styleTitle(property) + (rule.unit ? " (" + rule.unit + ")" : "");
  return <label>{label}
    <input type={allowUnits ? "text" : "number"} min={rule.min} max={rule.max} step={rule.step}
      value={value} placeholder="Default" onChange={event => onChange(styleInput(event.target.value))} />
  </label>;
}

function Effects({ values, update }: Props) {
  return <>
    <DesignAssetField label="Background image" kind="image" value={values.backgroundImage?.toString()}
      onChange={backgroundImage => update({ backgroundImage })} />
    <label>Gradient<input value={values.gradient ?? ""} placeholder="linear-gradient(120deg, #ffffff, #eeeeee)"
      onChange={event => update({ gradient: event.target.value || undefined })} /></label>
    <label>Shadow<input value={values.shadow ?? ""} placeholder="0px 4px 12px #20202022"
      onChange={event => update({ shadow: event.target.value || undefined })} /></label>
  </>;
}

export default function StudioStyleControls(props: Props) {
  const [group, setGroup] = useState<keyof typeof groups>("Basics");
  return <>
    <SelectField label="Properties" value={group} options={Object.keys(groups) as (keyof typeof groups)[]} onChange={setGroup} />
    <div className="studio-fields">
      {groups[group].map(property => <Property {...props} key={property} property={property} />)}
    </div>
    {group === "Typography" && <>
      <p>For fluid type, enter a font size like <code>clamp(16px, 4vw, 48px)</code>.</p>
      <DesignAssetField label="Uploaded typeface" kind="font" value={props.values.fontAsset?.toString()}
        onChange={fontAsset => props.update({ fontAsset })} />
    </>}
    {group === "Size" && <p>Enter a number for pixels, or use %, rem, ch, vw, vh or auto.</p>}
    {group === "Spacing" && <p>Use auto for flexible margins. Individual edges override the overall spacing.</p>}
    {group === "Placement" && <p>Use negative overlap to pull a block up or left. Full bleed works best in a centred column. Reset to content on smaller screens.</p>}
    {group === "Grid" && <p>Set the parent to grid. Use the same start tracks on two children to overlap them. Reset to auto on smaller screens.</p>}
    {group === "Motion" && <p>Set a transition, then choose the hover or focus state to add lift or scale. Reduced motion is respected.</p>}
    {group === "Background" && <Effects {...props} />}
  </>;
}
