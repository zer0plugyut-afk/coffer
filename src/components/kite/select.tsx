"use client";

import * as Select from "@radix-ui/react-select";
import type { ReactNode } from "react";
import { Icon } from "./icons";

export type KiteOption = { value: string; label: ReactNode; disabled?: boolean };

/** Rounded suggestion list for an address field, replacing the native <datalist> popup (which has flat OS edges). */
export function KiteSuggest({ open, items, onPick, onClose }: { open: boolean; items: { value: string; label: string; detail?: string }[]; onPick: (v: string) => void; onClose: () => void }) {
  if (!open || items.length === 0) return null;
  return (
    <div
      role="listbox"
      aria-label="Saved contacts"
      className="absolute top-[calc(100%+6px)] right-0 left-0 z-40 max-h-[240px] overflow-y-auto rounded-2xl bg-surface/95 p-1.5 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.28)] ring-1 ring-ink/[0.07] backdrop-blur-xl animate-[kite-pop_120ms_ease-out]"
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      {items.map((it) => (
        <button
          key={it.value}
          type="button"
          role="option"
          aria-selected={false}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(it.value)}
          className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-left outline-none hover:bg-well focus-visible:bg-well"
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] text-ink">{it.label}</span>
            {it.detail && <span className="block truncate font-mono text-[12px] text-muted">{it.detail}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}

/**
 * Rounded select in the Kite style, built on Radix Select (keyboard, type-ahead and screen-reader support).
 * Replaces the native <select>, whose popup has flat OS edges.
 */
export function KiteSelect({
  value, onChange, options, label, placeholder = "Choose", disabled, className = "", id,
}: {
  value: string;
  onChange: (v: string) => void;
  options: KiteOption[];
  label: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  id?: string;
}) {
  return (
    <Select.Root value={value} onValueChange={onChange} disabled={disabled}>
      <Select.Trigger
        id={id}
        aria-label={label}
        className={`group inline-flex h-[42px] cursor-pointer items-center justify-between gap-3 rounded-full bg-surface pr-2 pl-4 text-[15px] text-ink ring-1 ring-inset ring-ink/[0.09] outline-none transition-shadow hover:ring-ink/20 focus-visible:ring-2 focus-visible:ring-[#8cc6f6] data-[state=open]:ring-2 data-[state=open]:ring-[#8cc6f6] disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
      >
        <span className="min-w-0 truncate">
          <Select.Value placeholder={<span className="text-ink/30">{placeholder}</span>} />
        </span>
        <Select.Icon asChild>
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-well text-ink/60 transition-transform group-data-[state=open]:rotate-180">
            <Icon name="caret" size={14} />
          </span>
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          position="popper"
          sideOffset={8}
          collisionPadding={12}
          className="z-[60] max-h-[min(320px,var(--radix-select-content-available-height))] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-2xl bg-surface/95 p-1.5 text-ink shadow-[0_20px_50px_-12px_rgba(0,0,0,0.28)] ring-1 ring-ink/[0.07] backdrop-blur-xl outline-none data-[state=open]:animate-[kite-pop_120ms_ease-out]"
        >
          <Select.ScrollUpButton className="flex h-6 items-center justify-center text-ink/50">
            <Icon name="caret" size={14} className="rotate-180" />
          </Select.ScrollUpButton>
          <Select.Viewport className="max-h-[300px] overflow-y-auto">
            {options.map((o) => (
              <Select.Item
                key={o.value}
                value={o.value}
                disabled={o.disabled}
                className="flex cursor-pointer items-center gap-3 rounded-xl py-2 pr-3 pl-3 text-[14px] outline-none select-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40 data-[highlighted]:bg-well data-[state=checked]:font-medium"
              >
                <Select.ItemText>
                  <span className="min-w-0 truncate">{o.label}</span>
                </Select.ItemText>
                <Select.ItemIndicator className="ml-auto grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[#8cc6f6]/25 text-ink">
                  <Icon name="check" size={12} />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
          <Select.ScrollDownButton className="flex h-6 items-center justify-center text-ink/50">
            <Icon name="caret" size={14} />
          </Select.ScrollDownButton>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
