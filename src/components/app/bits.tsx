"use client";

import Avatar, { AvatarGroup } from "@winkfold/avatars";
import { useState } from "react";
import { accountUrl, short, txUrl } from "@/lib/config";
import { Icon } from "../kite/icons";

/** Coffer green / slate / zinc palette for Winkfold avatars. */
export const COFFER_COLORS = ["#0c9a53", "#3f6b57", "#475569", "#64748b", "#71717a", "#a1a1aa", "#d4d4d8"] as const;

/** Wallets and Safes: squircle, blocks pack. */
export function AccountAvatar({ seed, size = 36 }: { seed: string; size?: number }) {
  return <Avatar name={seed} variant="blocks" shape="squircle" size={size} colors={COFFER_COLORS} motion="hover" interactive className="shrink-0" />;
}
/** People (contacts, co-signers): circle, bloom pack. */
export function PersonAvatar({ seed, size = 28 }: { seed: string; size?: number }) {
  return <Avatar name={seed} variant="bloom" shape="circle" size={size} colors={COFFER_COLORS} motion="hover" interactive className="shrink-0" />;
}
/** The auditor: circle, blocks pack. */
export function AuditorAvatar({ seed, size = 28 }: { seed: string; size?: number }) {
  return <Avatar name={`auditor-${seed}`} variant="blocks" shape="circle" size={size} colors={COFFER_COLORS} motion="hover" interactive className="shrink-0" />;
}
export function People({ names, size = 28 }: { names: string[]; size?: number }) {
  return <AvatarGroup names={names} variant="bloom" shape="circle" size={size} overlap={8} colors={COFFER_COLORS} motion="hover" interactive ringColor="var(--color-surface)" ringWidth={2} />;
}

export function CopyButton({ value, label = "Copy", className = "" }: { value: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(value).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1400);
        });
      }}
      aria-label={done ? "Copied" : label}
      title={done ? "Copied" : label}
      className={`grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-full text-ink/50 transition-colors hover:bg-ink/[0.05] hover:text-ink ${className}`}
    >
      <Icon name={done ? "check" : "copy"} size={14} className={done ? "text-[#05a800]" : ""} />
    </button>
  );
}

/** A truncated address that never stretches its row, with copy and explorer links. */
export function Addr({ value, n = 6, link = true, className = "" }: { value: string; n?: number; link?: boolean; className?: string }) {
  return (
    <span className={`inline-flex min-w-0 items-center gap-0.5 ${className}`}>
      <span className="min-w-0 truncate font-mono text-[12px]" title={value}>
        {short(value, n)}
      </span>
      <CopyButton value={value} label="Copy address" />
      {link && (
        <a href={accountUrl(value)} target="_blank" rel="noreferrer" aria-label="Open in Stellar Expert" title="Open in Stellar Expert" className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-ink/45 hover:bg-ink/[0.05] hover:text-ink">
          <Icon name="external" size={13} />
        </a>
      )}
    </span>
  );
}

export function TxLink({ hash, label }: { hash: string; label?: string }) {
  return (
    <a href={txUrl(hash)} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1 text-ink/70 underline-offset-2 hover:text-ink hover:underline">
      <span className="truncate font-mono text-[12px]">{label ?? short(hash, 6)}</span>
      <Icon name="external" size={12} />
    </a>
  );
}

/** Viewer-local time ("12 Dec, 14:05"). */
export function When({ iso }: { iso: string | null }) {
  if (!iso) return <span className="text-ink/40">–</span>;
  const d = new Date(iso);
  return (
    <time dateTime={iso} title={d.toLocaleString()} className="whitespace-nowrap tabular-nums">
      {d.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
    </time>
  );
}
