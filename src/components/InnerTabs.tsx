import { useId, useRef, type KeyboardEvent } from "react";
import ScrollTabs from "./ScrollTabs";
import "./inner-tabs.css";

export interface InnerTab<Value extends string> {
  value: Value;
  label: string;
  shortLabel?: string;
  count?: number;
  disabled?: boolean;
}

export default function InnerTabs<Value extends string>({
  label,
  tabs,
  value,
  onChange,
  idPrefix,
  panelId,
  numbered = true,
}: {
  label: string;
  tabs: readonly InnerTab<Value>[];
  value: Value;
  onChange: (value: Value) => void;
  idPrefix?: string;
  panelId?: (value: Value) => string;
  numbered?: boolean;
}) {
  const generatedId = useId();
  const prefix = idPrefix ?? generatedId;
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  function keydown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const enabled = tabs.flatMap((tab, position) => tab.disabled ? [] : [position]);
    const current = enabled.indexOf(index);
    if (current < 0) return;
    let next: number;
    if (event.key === "ArrowLeft") next = enabled.at(current - 1)!;
    else if (event.key === "ArrowRight") next = enabled[(current + 1) % enabled.length];
    else if (event.key === "Home") next = enabled[0];
    else if (event.key === "End") next = enabled.at(-1)!;
    else return;
    event.preventDefault();
    onChange(tabs[next].value);
    buttons.current[next]?.focus();
  }
  return (
    <div className="inner-tabs-container">
      <ScrollTabs
        className="inner-tabs"
        role="tablist"
        label={label}
      >
        {tabs.map((tab, index) => (
          <button
            key={tab.value}
            ref={(element) => {
              buttons.current[index] = element;
            }}
            type="button"
            role="tab"
            disabled={tab.disabled}
            id={`${prefix}-${tab.value}`}
            aria-label={
              tab.count === undefined
                ? tab.label
                : `${tab.label} (${tab.count})`
            }
            aria-controls={panelId?.(tab.value)}
            aria-selected={tab.value === value}
            tabIndex={tab.value === value ? 0 : -1}
            onClick={() => onChange(tab.value)}
            onKeyDown={(event) => keydown(event, index)}
          >
            {numbered && (
              <span className="inner-tab-number" aria-hidden="true">
                {index + 1}
              </span>
            )}
            <span className="inner-tab-label-long">{tab.label}</span>
            <span className="inner-tab-label-short">
              {tab.shortLabel ?? tab.label}
            </span>
            {tab.count !== undefined && (
              <span className="inner-tab-count" aria-hidden="true">
                {tab.count}
              </span>
            )}
          </button>
        ))}
      </ScrollTabs>
    </div>
  );
}
