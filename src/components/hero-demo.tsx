"use client";

import { ArrowRight, CheckCircle, Eye, EyeSlash, Fingerprint, LockKey, SealCheck } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import Avatar, { AvatarGroup } from "@winkfold/avatars";

// Coffer green / slate / zinc palette for Winkfold avatars.
const COFFER_COLORS = ["#0c9a53", "#3f6b57", "#475569", "#64748b", "#71717a", "#a1a1aa", "#d4d4d8"] as const;

const BALANCES = [
  { sym: "cUSDC", real: "14,250.00", sealed: "0x2f9a…c41e", dot: "bg-[#2775ca]" },
  { sym: "cXLM", real: "8,400.00", sealed: "0x91d7…07b3", dot: "bg-ink" },
];

type Stage = "idle" | "checking" | "done";

/** The product in miniature. Everything here is a click-through simulation, no chain calls. */
export function HeroDemo() {
  const [shown, setShown] = useState(false);
  const [stage, setStage] = useState<Stage>("idle");
  const [proof, setProof] = useState<"idle" | "making" | "ready">("idle");
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const later = (fn: () => void, ms: number) => timers.current.push(window.setTimeout(fn, ms));

  const approve = () => {
    if (stage !== "idle") return;
    setStage("checking");
    later(() => setStage("done"), 1500);
  };
  const share = () => {
    if (proof === "ready") return setProof("idle");
    if (proof === "making") return;
    setProof("making");
    later(() => setProof("ready"), 1300);
  };
  const signed = stage === "done" ? 2 : 1;

  return (
    <div className="glass relative mx-auto w-full max-w-[480px] rounded-3xl p-5 sm:p-6">
      {/* Wallet balances */}
      <div className="flex items-center justify-between">
        <div className="flex min-w-0 items-center gap-3">
            <Avatar name="My Coffer wallet" variant="blocks" shape="squircle" size={40} colors={COFFER_COLORS} motion="hover" interactive className="shrink-0" />
          <div className="min-w-0">
          <div className="text-[14px] text-ink/55">My private wallet</div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[13px] text-ink/50">
            <LockKey size={14} weight="bold" />
            {shown ? "Balances revealed on this device" : "Balances sealed on Stellar"}
          </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          aria-pressed={shown}
          aria-label={shown ? "Hide balances" : "Reveal balances"}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface text-ink ring-1 ring-inset ring-ink/[0.08] transition-transform active:scale-95"
        >
          {shown ? <EyeSlash size={20} /> : <Eye size={20} />}
        </button>
      </div>
      <ul className="mt-4 space-y-2.5">
        {BALANCES.map((b) => (
          <li key={b.sym} className="flex items-center gap-3 rounded-2xl bg-well px-4 py-3 ring-1 ring-inset ring-ink/[0.05]">
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${b.dot}`} />
            <span className="text-[15px] font-medium">{b.sym}</span>
            <span key={String(shown)} className={`ml-auto min-w-0 animate-[fade_300ms_ease] truncate text-[15px] tabular-nums ${shown ? "" : "font-mono text-[13px] text-ink/45"}`}>
              {shown ? b.real : b.sealed}
            </span>
          </li>
        ))}
      </ul>

      {/* Safe approval */}
      <div className="mt-5 rounded-2xl bg-surface p-4 ring-1 ring-inset ring-ink/[0.07]">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <Avatar name="Coffer Team Safe" variant="blocks" shape="squircle" size={38} colors={COFFER_COLORS} motion="hover" interactive className="shrink-0" />
          <div className="min-w-0">
            <div className="truncate text-[15px] font-medium">Team Safe · 2 of 3</div>
            <div className="text-[13px] text-ink/50">Waiting for your signature</div>
          </div>
          </div>
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-medium tabular-nums transition-colors ${stage === "done" ? "bg-[#05a800]/15 text-ok" : "bg-ink text-on-ink"}`}>{signed}/2 signed</span>
        </div>
        <div className="mt-3 flex items-center justify-between gap-3 text-[14px]">
          <span className="min-w-0 truncate text-ink/70">
            Send{" "}
            <span className={`inline-block align-bottom font-medium text-ink tabular-nums transition-[filter] duration-500 ${stage === "done" ? "" : "sealed"}`}>2,500.00 cUSDC</span> to GBK4…7QX2
          </span>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex items-center gap-2">
            <AvatarGroup
              names={["Ama Mensah", "You (Kofi)", "Yaw Boateng"]}
              variant="bloom"
              shape="circle"
              size={30}
              overlap={8}
              colors={COFFER_COLORS}
              motion="hover"
              interactive
              ringColor="var(--color-surface)"
              ringWidth={2}
              aria-label="Co-signers"
            />
            <div className="flex items-center gap-1" aria-label="Co-signers">
              {[
                { n: "Ama", ok: true },
                { n: "You", ok: stage === "done" },
                { n: "Yaw", ok: false },
              ].map((o) => (
                <span key={o.n} className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] ring-1 ring-inset transition-colors ${o.ok ? "bg-[#05a800]/10 text-ink ring-[#05a800]/30" : "text-ink/50 ring-ink/10"}`}>
                  {o.ok && <CheckCircle size={12} weight="fill" className="text-ok" />}
                  {o.n}
                </span>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-1.5 text-[12px] text-ink/55">
            <Avatar name="Coffer Safe Auditor" variant="blocks" shape="circle" size={24} colors={COFFER_COLORS} motion="hover" interactive />
            Auditor
          </div>
        </div>
        <button
          type="button"
          onClick={approve}
          disabled={stage !== "idle"}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-ink px-4 py-3 text-[15px] font-medium text-on-ink transition-opacity hover:opacity-85 disabled:cursor-default disabled:opacity-100"
        >
          {stage === "idle" && (
            <>
              <Fingerprint size={18} /> Preview &amp; Approve
            </>
          )}
          {stage === "checking" && (
            <>
              <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent" /> Checking the amount in your browser…
            </>
          )}
          {stage === "done" && (
            <>
              <CheckCircle size={18} weight="fill" /> Amount verified · ready to execute
            </>
          )}
        </button>
        {stage === "done" && (
          <button type="button" onClick={() => setStage("idle")} className="mt-2 w-full text-center text-[13px] text-ink/50 underline-offset-4 hover:underline">
            Replay
          </button>
        )}
      </div>

      {/* Selective disclosure */}
      <button
        type="button"
        onClick={share}
        className="mt-3 flex w-full items-center gap-3 rounded-2xl bg-well px-4 py-3 text-left ring-1 ring-inset ring-ink/[0.05] transition-colors hover:bg-well-2"
      >
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-surface ring-1 ring-inset ring-ink/[0.08]">
          {proof === "ready" ? <SealCheck size={18} weight="fill" className="text-ok" /> : <SealCheck size={18} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-medium">
            {proof === "idle" && "Share proof of transfer #4821"}
            {proof === "making" && "Making the proof…"}
            {proof === "ready" && "Proof ready · sealed to your tax desk"}
          </span>
          <span className="block truncate text-[12px] text-ink/50">{proof === "ready" ? "Shows this one payment. Nothing else in your wallet." : "Show one payment to anyone you choose"}</span>
        </span>
        <ArrowRight size={16} className="shrink-0 text-ink/40" />
      </button>
    </div>
  );
}
