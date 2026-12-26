"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { isG, short } from "@/lib/config";
import { createSafe, newSafeSecret, type CreateStep } from "@/lib/client/safe";
import { friendlyError } from "@/lib/client/engine";
import { useAccountInfo, useRefreshAll, useSession } from "@/lib/client/session";
import { Field, LiveSteps, Stepper, inputCls, type LiveState } from "../kite/extra";
import { Icon } from "../kite/icons";
import { Badge, Button, Card, StatusNote } from "../kite/ui";
import { AccountAvatar, PersonAvatar } from "./bits";
import { ConnectButton } from "./connect";
import { FundButton } from "./new-tx";
import { InviteLinkCard, Signers } from "./safe-ui";
import { AppShell } from "./shell";
import { KiteSelect, KiteSuggest } from "../kite/select";

const STEPS = ["Name & co-signers", "Review & create"] as const;
const PROGRESS: { k: CreateStep; label: string; detail: string }[] = [
  { k: "deploy", label: "Create the Safe on Stellar Testnet", detail: "Your wallet signs and pays a small fee." },
  { k: "auditor", label: "Give the Safe its own auditor", detail: "Lets every co-signer read the Safe's private history." },
  { k: "proving", label: "Prepare the private balance", detail: "A proof made in your browser, a few seconds." },
  { k: "approve", label: "Add your approval", detail: "The setup waits in the queue for the other co-signers." },
];

export function NewSafeWizard() {
  const router = useRouter();
  const { signer, contacts, rememberSafe, nameOf } = useSession();
  const acct = useAccountInfo(signer?.publicKey);
  const refresh = useRefreshAll();
  const [at, setAt] = useState(0);
  const [name, setName] = useState("Team Safe");
  const [owners, setOwners] = useState<string[]>(["", "", ""]);
  const [threshold, setThreshold] = useState(2);
  const [step, setStep] = useState<CreateStep | null>(null);
  const [suggest, setSuggest] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);

  useEffect(() => {
    if (signer && !owners[0]) setOwners((o) => [signer.publicKey, ...o.slice(1)]);
  }, [signer, owners]);

  const clean = owners.map((o) => o.trim());
  const valid = clean.filter(isG);
  const dupes = new Set(valid).size !== valid.length;
  const youIn = !!signer && valid.includes(signer.publicKey);
  const allValid = clean.every(isG);
  const ok1 = name.trim().length > 0 && name.trim().length <= 32 && allValid && !dupes && (youIn || !signer) && clean.length >= 2 && threshold >= 1 && threshold <= clean.length;
  const busy = step !== null && step !== "done";

  const create = async () => {
    if (!signer) return;
    setErr(null);
    try {
      const r = await createSafe({ signer, name: name.trim(), owners: clean, threshold, secret: newSafeSecret(), onStep: setStep });
      rememberSafe(r.record.address);
      refresh();
      setCreated(r.record.address);
    } catch (e) {
      setErr(friendlyError(e));
      setStep(null);
    }
  };

  const order = PROGRESS.map((p) => p.k);
  const stateOf = (k: CreateStep): LiveState => {
    if (!step) return err ? "wait" : "wait";
    const i = order.indexOf(k);
    const cur = step === "done" ? order.length : order.indexOf(step);
    return i < cur ? "done" : i === cur ? (err ? "fail" : "now") : "wait";
  };

  return (
    <AppShell>
      {created ? (
        <div className="mx-auto max-w-[620px] pt-10 pb-16">
          <h1 className="text-[34px] leading-tight tracking-[-0.04em] sm:text-[40px]">Your Safe is ready</h1>
          <p className="mt-1 mb-6 text-[15px] text-muted">Invite your co-signers, then open the Safe to approve its private-balance setup.</p>
          <Card className="p-5 sm:p-6">
            <InviteLinkCard address={created} />
            <Button variant="dark" className="mt-5 w-full" icon="arrow-right" onClick={() => router.push(`/app/safe/${created}/transactions`)}>Open Safe</Button>
          </Card>
        </div>
      ) : (
      <div className="mx-auto max-w-[620px] pt-10 pb-16">
        <h1 className="text-[34px] leading-tight tracking-[-0.04em] sm:text-[40px]">Create a Safe</h1>
        <p className="mt-1 mb-6 text-[15px] text-muted">A shared account with a private balance. Nothing moves until enough co-signers approve.</p>
        <Stepper steps={STEPS} at={at} onPick={busy ? undefined : setAt} />

        {at === 0 ? (
          <Card className="mt-6 space-y-5 p-5 sm:p-6">
            <div className="flex items-end gap-3">
              <AccountAvatar seed={name || "safe"} size={46} />
              <div className="min-w-0 flex-1">
                <Field label="Safe name">
                  <input value={name} onChange={(e) => setName(e.target.value)} maxLength={32} className={inputCls} />
                </Field>
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[13px] text-ink/70">Co-signers</span>
                <Signers owners={valid.length ? valid : ["?"]} signed={[]} />
              </div>
              <div className="space-y-2">
                {owners.map((o, i) => {
                  const v = o.trim();
                  const bad = v.length > 0 && !isG(v);
                  return (
                    <div key={i} className="flex items-center gap-2">
                      <span className="shrink-0">{isG(v) ? <PersonAvatar seed={v} size={30} /> : <span className="grid h-[30px] w-[30px] place-items-center rounded-full bg-well text-[12px] text-muted">{i + 1}</span>}</span>
                      <div className="relative min-w-0 flex-1">
                        <input
                          value={o}
                          onChange={(e) => setOwners(owners.map((x, j) => (j === i ? e.target.value : x)))}
                          onFocus={() => setSuggest(i)}
                          onBlur={() => setSuggest((s) => (s === i ? null : s))}
                          onKeyDown={(e) => e.key === "Escape" && setSuggest(null)}
                          autoComplete="off"
                          placeholder="Stellar address (G…)"
                          spellCheck={false}
                                                    aria-label={`Co-signer ${i + 1}`}
                          aria-invalid={bad}
                          className={`${inputCls} font-mono text-[13px] ${bad ? "ring-[#c43d3d]/50" : ""} ${signer && v === signer.publicKey ? "pr-14" : ""}`}
                        />
                        {signer && v === signer.publicKey && <span className="absolute top-1/2 right-3 -translate-y-1/2"><Badge tone="blue">You</Badge></span>}
                        <KiteSuggest
                          open={suggest === i}
                          items={contacts
                            .filter((c) => c.address !== v && !clean.includes(c.address) && (!v || c.address.includes(v.toUpperCase()) || c.name.toLowerCase().includes(v.toLowerCase())))
                            .slice(0, 6)
                            .map((c) => ({ value: c.address, label: c.name, detail: c.address }))}
                          onPick={(a) => { setOwners(owners.map((x, j) => (j === i ? a : x))); setSuggest(null); }}
                          onClose={() => setSuggest(null)}
                        />
                      </div>
                      <button
                        type="button"
                        disabled={owners.length <= 2}
                        onClick={() => { const next = owners.filter((_, j) => j !== i); setOwners(next); setThreshold((t) => Math.min(t, next.length)); }}
                        aria-label={`Remove co-signer ${i + 1}`}
                        className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full text-ink/45 hover:bg-well hover:text-ink disabled:cursor-not-allowed disabled:opacity-30"
                      >
                        <Icon name="trash" size={16} />
                      </button>
                    </div>
                  );
                })}
              </div>
              {owners.length < 10 && (
                <Button size="sm" icon="plus" className="mt-3" onClick={() => setOwners([...owners, ""])}>Add co-signer</Button>
              )}
              {signer && !youIn && <p className="mt-2 text-[12px] text-[#c43d3d] dark:text-[#fb7185]">Your own address ({short(signer.publicKey, 4)}) must be one of the co-signers.</p>}
              {dupes && <p className="mt-2 text-[12px] text-[#c43d3d] dark:text-[#fb7185]">Each co-signer can only appear once.</p>}
              {clean.some((v) => v && !isG(v)) && <p className="mt-2 text-[12px] text-[#c43d3d] dark:text-[#fb7185]">Stellar addresses start with G and are 56 characters long.</p>}
            </div>

            <Field label="Approvals needed" hint="How many co-signers must approve before a transaction can go through.">
              <div className="flex items-center gap-3">
                <KiteSelect
                  value={String(threshold)}
                  onChange={(v) => setThreshold(Number(v))}
                  options={owners.map((_, i) => ({ value: String(i + 1), label: String(i + 1) }))}
                  label="Approvals needed"
                  className="w-24"
                />
                <span className="text-[14px] text-ink/70">of {owners.length} co-signers</span>
              </div>
            </Field>

            <div className="flex items-start gap-2.5 rounded-2xl bg-well px-4 py-3 text-[13px] leading-5 text-ink/70">
              <Icon name="key" size={16} />
              <span>No password needed. Coffer creates the Safe&apos;s key for you and keeps it in this browser. After creation you get an invite link to share with your co-signers.</span>
            </div>

            <Button variant="dark" className="w-full" icon="arrow-right" disabled={!ok1} onClick={() => setAt(1)}>Review</Button>
          </Card>
        ) : (
          <Card className="mt-6 p-5 sm:p-6">
            <div className="flex items-center gap-3">
              <AccountAvatar seed={name} size={46} />
              <div className="min-w-0">
                <div className="truncate text-[18px] tracking-[-0.02em]">{name.trim()}</div>
                <div className="text-[13px] text-muted">{threshold} of {clean.length} approvals needed · Stellar Testnet</div>
              </div>
            </div>
            <div className="mt-5 overflow-hidden rounded-2xl ring-1 ring-inset ring-ink/[0.07]">
              {clean.map((o) => (
                <div key={o} className="flex min-h-12 items-center gap-3 border-t border-ink/[0.06] px-4 py-2 first:border-t-0">
                  <PersonAvatar seed={o} size={28} />
                  <span className="min-w-0 flex-1 truncate font-mono text-[13px]">{nameOf(o) ? `${nameOf(o)} · ` : ""}{short(o, 8)}</span>
                  {signer && o === signer.publicKey && <Badge tone="blue">You</Badge>}
                </div>
              ))}
            </div>
            <div className="mt-5">
              {step || err ? (
                <LiveSteps steps={PROGRESS.map((p) => ({ label: p.label, state: stateOf(p.k), detail: p.detail }))} />
              ) : (
                <p className="text-[14px] leading-6 text-ink/70">Creating the Safe takes about a minute. After that, one more co-signer approval turns on its private balance.</p>
              )}
            </div>
            {err && <StatusNote tone="err" className="mt-4">{err}</StatusNote>}
            {!signer ? (
              <div className="mt-5">
                <p className="mb-3 text-[13px] text-muted">Connect the wallet you will sign with. It becomes the first co-signer.</p>
                <ConnectButton variant="primary" />
              </div>
            ) : signer && !youIn ? (
              <div className="mt-5 flex gap-2">
                <Button onClick={() => setAt(0)} icon="arrow-left">Back</Button>
                <p className="self-center text-[13px] text-[#c43d3d] dark:text-[#fb7185]">Your own address ({short(signer.publicKey, 4)}) must be one of the co-signers.</p>
              </div>
            ) : acct.data && !acct.data.funded ? (
              <div className="mt-5"><p className="mb-3 text-[13px] text-muted">Your wallet needs test XLM to pay the network fee.</p><FundButton /></div>
            ) : (
              <div className="mt-5 flex gap-2">
                <Button disabled={busy} onClick={() => setAt(0)} icon="arrow-left">Back</Button>
                <Button variant="dark" className="flex-1" icon="shield" loading={busy} disabled={busy} onClick={() => void create()}>
                  {busy ? "Creating…" : err ? "Try again" : "Create Safe"}
                </Button>
              </div>
            )}
          </Card>
        )}
      </div>
    )}
      </AppShell>
  );
}
