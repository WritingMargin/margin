import { useState } from "react";
import { Trash2 } from "lucide-react";
import type { Studio, StyleValues } from "../../shared/design-studio";
import { acceptsToken, breakpointDefaults, styleRules, studioStyleFields, type StyleKey } from "../../shared/studio-styles";
import Accordion from "../Accordion";
import { Button, IconButton } from "../components/Button";
import SelectField from "./SelectField";
import { styleInput, styleTitle } from "./StudioStyleControls";

type Props = { studio: Studio; save: (studio: Studio) => void; update: (patch: StyleValues) => void };

export function TokenEditor({ studio, save, update }: Props) {
  const [name, setName] = useState("");
  const [input, setInput] = useState("");
  const tokens = studio.tokens ?? {};
  const next = { ...tokens, [name]: styleInput(input) };
  const add = () => {
    save({ ...studio, tokens: next });
    setName("");
    setInput("");
  };
  const remove = (key: string) => {
    const remaining = { ...tokens };
    delete remaining[key];
    save({ ...studio, tokens: remaining });
  };
  return <Accordion title="Design tokens">
    <p>Set a reusable value for the whole publication. Select a token to edit it everywhere.</p>
    {Object.entries(tokens).map(([key, value]) => <div key={key} className="studio-row">
      <Button variant="text" onClick={() => { setName(key); setInput(String(value)); }}>${key} · {value}</Button>
      <IconButton label={"Delete token " + key} onClick={() => remove(key)}><Trash2 size={14} /></IconButton>
    </div>)}
    <div className="studio-fields">
      <label>Token name<input placeholder="ink" maxLength={64} value={name} onChange={event => setName(event.target.value)} /></label>
      <label>Value<input placeholder="#242424" value={input} onChange={event => setInput(event.target.value)} /></label>
    </div>
    <Button disabled={!name || !input || !studioStyleFields.tokens.safeParse(next).success} onClick={add}>
      {Object.hasOwn(tokens, name) ? "Update token" : "Add token"}
    </Button>
    <TokenPicker studio={studio} update={update} />
  </Accordion>;
}

function TokenPicker({ studio, update }: Pick<Props, "studio" | "update">) {
  const tokens = studio.tokens ?? {};
  const [selection, setSelection] = useState("");
  const name = Object.hasOwn(tokens, selection) ? selection : Object.keys(tokens)[0];
  if (!name) return null;
  const available = (Object.keys(styleRules) as StyleKey[]).filter(key => acceptsToken(key, tokens[name]));
  return <div className="studio-fields">
    <SelectField label="Use token" options={Object.keys(tokens)} value={name} onChange={setSelection} />
    <SelectField label="Apply to" options={["", ...available]} value="" format={key => key ? styleTitle(key) : "Choose property"}
      onChange={key => { if (key) update({ [key]: "$" + name }); }} />
  </div>;
}

export default function StudioStyleLibrary({ studio, save, nodeId, update }: Props & { nodeId: string }) {
  return <>
    <TokenEditor studio={studio} save={save} update={update} />
    <Accordion title="Breakpoints">
      <p>Set upper widths for compact and tablet layouts and the starting width for wide layouts.</p>
      <div className="studio-fields">
        {(["compact", "tablet", "wide"] as const).map(key => <label key={key}>{key} (px)
          <input type="number" min={320} max={2560} placeholder={String(breakpointDefaults[key])}
            value={studio.breakpoints?.[key] ?? ""} onChange={event => {
              const next = { ...studio.breakpoints };
              if (event.target.value) next[key] = Number(event.target.value);
              else delete next[key];
              save({ ...studio, breakpoints: next });
            }} />
        </label>)}
      </div>
    </Accordion>
    <Accordion title="Scoped CSS">
      <p>Target a block by ID. Use the supported properties and optional :hover or :focus-within. Reference tokens with var(--name).</p>
      <label>Publication CSS<textarea rows={5} spellCheck={false} maxLength={16384}
        placeholder={`#${nodeId} { padding: 16px; }`} value={studio.customCSS ?? ""}
        onChange={event => save({ ...studio, customCSS: event.target.value || undefined })} />
      </label>
    </Accordion>
  </>;
}
