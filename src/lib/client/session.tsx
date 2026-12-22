"use client";

import { QueryClient, QueryClientProvider, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BORROW_TOKENS, DEFAULT_TOKENS, DEPLOYED_LEDGER, EARN_TOKENS, type TokenInfo } from "@/lib/config";
import { CofferWallet, chainClient, friendlyError, type PrivateAccount, type PrivateView } from "./engine";
import { SafeSession, forgetSafeSecret, keyFromHash, type Proposal, type SafeRecord } from "./safe";
import { fetchEvents, isDisclosableEvent } from "stellar-confidential-token-sdk";
import { burnerSigner, forgetBurner, varialSigner, hasBurner, type CofferSigner } from "./signers";
import { clearPasskeySessionKeys, lockPasskeySigner } from "./passkey-wallet";

export type Contact = { address: string; name: string };
type View = "Private" | "Public";

type Session = {
  signer: CofferSigner | null;
  ready: boolean;
  connect: (kind: "varial" | "burner") => Promise<void>;
  /** Connect an unlocked passkey wallet. */
  connectPasskey: (signer: CofferSigner) => void;
  /** Lock the passkey wallet (wipes the decrypted key from memory) and disconnect. */
  lockPasskey: () => void;
  disconnect: () => void;
  forgetTestKey: () => void;
  wallet: CofferWallet | null;
  /** Unlocked personal wallets by confidential token contract. */
  wallets: Record<string, CofferWallet>;
  /** Open the personal wallet for one token. Varial Wallet asks for a signature the first time each token is opened. */
  unlockToken: (token: string) => Promise<CofferWallet | null>;
  unlocking: boolean;
  unlockError: string | null;
  unlock: () => Promise<CofferWallet | null>;
  view: View;
  setView: (v: View) => void;
  revealed: Set<string>;
  toggleReveal: (k: string) => void;
  revealAll: (keys: string[]) => void;
  contacts: Contact[];
  saveContact: (c: Contact) => void;
  removeContact: (address: string) => void;
  nameOf: (address: string) => string | undefined;
  knownSafes: string[];
  rememberSafe: (a: string) => void;
  forgetSafe: (a: string) => void;
  notes: Record<string, string>;
  addNote: (hash: string, text: string) => void;
  /** Safes opened in this browser (cached key, invite link, or legacy password). */
  safeSessions: Record<string, SafeSession>;
  unlockSafe: (record: SafeRecord, secret: string) => Promise<void>;
  restoreSafe: (record: SafeRecord) => void;
  lockSafe: (address: string) => void;
  restoreDone: Record<string, boolean>;
};

/** True when this tab already holds the Varial-derived confidential key for a token (reopening it needs no signature). */
function hasSessionKey(token: string, address: string): boolean {
  try {
    return !!sessionStorage.getItem(`coffer:sk:${token}:${address}`);
  } catch {
    return false;
  }
}

const Ctx = createContext<Session | null>(null);
const LS = {
  get<T>(k: string, d: T): T {
    try {
      const v = localStorage.getItem(k);
      return v ? (JSON.parse(v) as T) : d;
    } catch {
      return d;
    }
  },
  set(k: string, v: unknown) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {}
  },
};

export function Providers({ children }: { children: ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 5_000, refetchOnWindowFocus: false, retry: 1 } } }));
  return (
    <QueryClientProvider client={qc}>
      <SessionProvider>{children}</SessionProvider>
    </QueryClientProvider>
  );
}

function SessionProvider({ children }: { children: ReactNode }) {
  const [signer, setSigner] = useState<CofferSigner | null>(null);
  const [ready, setReady] = useState(false);
  const [wallets, setWallets] = useState<Record<string, CofferWallet>>({});
  const wallet = wallets[DEFAULT_TOKENS[0]!.contract] ?? null;
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [view, setViewS] = useState<View>("Private");
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [knownSafes, setKnownSafes] = useState<string[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const unlockRef = useRef<Record<string, Promise<CofferWallet | null>>>({});
  const walletsRef = useRef(wallets);
  walletsRef.current = wallets;
  const [safeSessions, setSafeSessions] = useState<Record<string, SafeSession>>({});
  const unlockSafe = useCallback(async (record: SafeRecord, secret: string) => {
    const s = await SafeSession.unlock(record, secret);
    setSafeSessions((m) => ({ ...m, [record.address]: s }));
  }, []);
  const restoring = useRef<Set<string>>(new Set());
  const [restoreDone, setRestoreDone] = useState<Record<string, boolean>>({});
  const restoreSafe = useCallback((record: SafeRecord) => {
    const a = record.address;
    setSafeSessions((m) => {
      if (m[a]) return m;
      const s = SafeSession.fromCache(record);
      return s ? { ...m, [a]: s } : m;
    });
    if (restoring.current.has(a)) return;
    if (SafeSession.fromCache(record)) {
      // Already open in this tab: still take an invite key from the link, cache it, and strip it from the URL.
      const k = keyFromHash();
      if (k) {
        window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
        void SafeSession.unlock(record, k).catch(() => undefined);
      }
      return;
    }
    restoring.current.add(a);
    void (async () => {
      try {
        // 1. Invite link: #key=... in the address bar. Read it, open, cache, then strip it from the URL.
        const fromLink = keyFromHash();
        if (fromLink) {
          window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
          try {
            const s = await SafeSession.unlock(record, fromLink);
            setSafeSessions((m) => (m[a] ? m : { ...m, [a]: s }));
            return;
          } catch { /* fall through to the cached key */ }
        }
        // 2. Key cached in this browser.
        const s = await SafeSession.fromStoredSecret(record);
        if (s) setSafeSessions((m) => (m[a] ? m : { ...m, [a]: s }));
      } finally {
        restoring.current.delete(a);
        setRestoreDone((d) => ({ ...d, [a]: true }));
      }
    })();
  }, []);
  const lockSafe = useCallback((address: string) => {
    SafeSession.lock(address);
    forgetSafeSecret(address);
    setSafeSessions((m) => {
      const n = { ...m };
      void n[address]?.destroy();
      delete n[address];
      return n;
    });
  }, []);

  // Restore the last connection without prompting.
  useEffect(() => {
    setContacts(LS.get("coffer:contacts", []));
    setKnownSafes(LS.get("coffer:safes", []));
    setNotes(LS.get("coffer:notes", {}));
    setViewS(LS.get<View>("coffer:view", "Private"));
    const last = LS.get<string | null>("coffer:conn", null);
    (async () => {
      try {
        if (last === "burner" && hasBurner()) setSigner(burnerSigner());
        else if (last === "varial" || last === "freighter") setSigner(await varialSigner(true));
      } catch {}
      setReady(true);
    })();
  }, []);

  const signerRef = useRef(signer);
  signerRef.current = signer;
  const wipePasskey = () => {
    const prev = signerRef.current;
    if (prev?.kind === "passkey") {
      lockPasskeySigner(prev);
      clearPasskeySessionKeys(prev.publicKey);
    }
  };
  const resetWallet = useCallback(() => {
    for (const w of Object.values(walletsRef.current)) void w.destroy();
    setWallets({});
    setUnlockError(null);
    setRevealed(new Set());
    unlockRef.current = {};
  }, [wallet]);

  const connect = useCallback(
    async (kind: "varial" | "burner") => {
      const s = kind === "burner" ? burnerSigner(true) : await varialSigner(false);
      if (!s) return;
      wipePasskey();
      resetWallet();
      setSigner(s);
      LS.set("coffer:conn", kind);
    },
    [resetWallet],
  );
  const connectPasskey = useCallback(
    (s: CofferSigner) => {
      if (signerRef.current !== s) wipePasskey();
      resetWallet();
      setSigner(s);
      LS.set("coffer:conn", "passkey");
    },
    [resetWallet],
  );
  const disconnect = useCallback(() => {
    wipePasskey();
    resetWallet();
    setSigner(null);
    LS.set("coffer:conn", null);
  }, [resetWallet]);
  const lockPasskey = disconnect;
  const forgetTestKey = useCallback(() => {
    forgetBurner();
    disconnect();
  }, [disconnect]);

  const unlockToken = useCallback(
    async (token: string) => {
      if (!signer) return null;
      const have = walletsRef.current[token];
      if (have) return have;
      if (token in unlockRef.current) return unlockRef.current[token]!;
      const info = [...DEFAULT_TOKENS, ...EARN_TOKENS, ...BORROW_TOKENS].find((t) => t.contract === token) ?? DEFAULT_TOKENS[0]!;
      setUnlocking(true);
      setUnlockError(null);
      const p = CofferWallet.open(signer, info)
        .then((w) => {
          setWallets((m) => ({ ...m, [token]: w }));
          return w;
        })
        .catch((e) => {
          setUnlockError(friendlyError(e));
          delete unlockRef.current[token];
          return null;
        })
        .finally(() => setUnlocking(false));
      unlockRef.current[token] = p;
      return p;
    },
    [signer],
  );
  const unlock = useCallback(() => unlockToken(DEFAULT_TOKENS[0]!.contract), [unlockToken]);

  // A test key unlocks on its own: no prompts needed. Varial Wallet keys already signed in this tab are kept in
  // sessionStorage, so every token opened earlier in this tab reopens on reload without asking again.
  useEffect(() => {
    if (!signer) return;
    const tokens = [...new Map([...DEFAULT_TOKENS, ...BORROW_TOKENS, ...EARN_TOKENS].map((t) => [t.contract, t])).values()];
    for (const t of tokens) {
      if (walletsRef.current[t.contract] || t.contract in unlockRef.current) continue;
      if (signer.kind === "burner" || signer.kind === "passkey" || hasSessionKey(t.contract, signer.publicKey)) void unlockToken(t.contract);
    }
  }, [signer, wallets, unlockToken]);

  const value = useMemo<Session>(
    () => ({
      signer, ready, connect, connectPasskey, lockPasskey, disconnect, forgetTestKey, wallet, wallets, unlockToken, unlocking, unlockError, unlock,
      view,
      setView: (v) => {
        setViewS(v);
        LS.set("coffer:view", v);
      },
      revealed,
      toggleReveal: (k) =>
        setRevealed((s) => {
          const n = new Set(s);
          if (n.has(k)) n.delete(k);
          else n.add(k);
          return n;
        }),
      revealAll: (keys) => setRevealed((s) => (keys.every((k) => s.has(k)) ? new Set() : new Set([...s, ...keys]))),
      contacts,
      saveContact: (c) =>
        setContacts((cs) => {
          const n = [...cs.filter((x) => x.address !== c.address), c].sort((a, b) => a.name.localeCompare(b.name));
          LS.set("coffer:contacts", n);
          return n;
        }),
      removeContact: (a) =>
        setContacts((cs) => {
          const n = cs.filter((x) => x.address !== a);
          LS.set("coffer:contacts", n);
          return n;
        }),
      nameOf: (a) => contacts.find((c) => c.address === a)?.name,
      knownSafes,
      rememberSafe: (a) => {
        // Read storage directly: this can run before the restore effect above.
        const cur = LS.get<string[]>("coffer:safes", []);
        const n = cur.includes(a) ? cur : [a, ...cur];
        LS.set("coffer:safes", n);
        setKnownSafes((s) => (s.length === n.length && s.every((x, i) => x === n[i]) ? s : n));
      },
      forgetSafe: (a) =>
        setKnownSafes((s) => {
          const n = s.filter((x) => x !== a);
          LS.set("coffer:safes", n);
          return n;
        }),
      notes,
      addNote: (h, t) =>
        setNotes((n) => {
          const x = { ...n, [h]: t };
          LS.set("coffer:notes", x);
          return x;
        }),
      safeSessions, unlockSafe, restoreSafe, lockSafe, restoreDone,
    }),
    [signer, ready, connect, connectPasskey, lockPasskey, disconnect, forgetTestKey, wallet, wallets, unlockToken, unlocking, unlockError, unlock, view, revealed, contacts, knownSafes, notes, safeSessions, unlockSafe, restoreSafe, lockSafe, restoreDone],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error("useSession outside Providers");
  return s;
}

/* ───────────── Data ───────────── */

export type IndexedEvent = {
  id: string; contract: string; ledger: number; closedAt: string | null; txHash: string; type: string;
  from: string | null; to: string | null; account: string | null; amount: string | null; auditorId: number | null;
  /** Set for Earn and Swap activity: what kind of action it was, and for swaps the token pair (sold → bought). */
  tag?: { kind: "earn_deposit" | "earn_withdraw" | "swap" | "borrow_open" | "borrow_topup" | "borrow_repay" | "borrow_payout"; pair?: [string, string]; venue?: "blend" | "xoxno" };
};
export type AccountInfo = {
  address: string;
  funded: boolean;
  balances: { code: string; issuer: string | null; amount: string }[];
  confidential: { token: string; symbol: string; registered: boolean; auditorId: number | null }[];
  events: IndexedEvent[];
};
export type TokensInfo = {
  factory: { contract: string; live: boolean };
  verifier: string;
  auditorRegistry: string;
  tokens: (TokenInfo & { live: boolean })[];
};

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: "no-store" });
  const j = await r.json();
  if (!r.ok) throw new Error((j as { error?: string }).error ?? `Request failed (${r.status})`);
  return j as T;
}

export function useAccountInfo(address?: string | null) {
  return useQuery({ queryKey: ["account", address], enabled: !!address, queryFn: () => getJson<AccountInfo>(`/api/account/${address}`), refetchInterval: 15_000 });
}
export function useTokens() {
  return useQuery({ queryKey: ["tokens"], queryFn: () => getJson<TokensInfo>("/api/tokens"), staleTime: 60_000 });
}
export function useSafesOnRecord() {
  return useQuery({ queryKey: ["safes"], queryFn: () => getJson<SafeRecord[]>("/api/safes"), staleTime: 15_000 });
}

export type SafeInfo = { record: SafeRecord | null; chain: { name: string; owners: string[]; threshold: number } | null };

/** One Safe (record + on-chain config) and, when unlocked in this tab, its session. */
export function useSafe(address?: string | null) {
  const { safeSessions, restoreSafe, signer, restoreDone } = useSession();
  const q = useQuery({ queryKey: ["safe", address], enabled: !!address, queryFn: () => getJson<SafeInfo>(`/api/safes/${address}`), staleTime: 30_000, retry: false });
  const record = q.data?.record ?? null;
  useEffect(() => {
    if (record) restoreSafe(record);
  }, [record, restoreSafe]);
  const owners = record?.owners ?? q.data?.chain?.owners ?? [];
  const threshold = record?.threshold ?? q.data?.chain?.threshold ?? 0;
  return {
    ...q, record, owners, threshold,
    name: record?.name ?? q.data?.chain?.name ?? "Safe",
    session: address ? (safeSessions[address] ?? null) : null,
    /** True once the invite link and cached key have been tried for this Safe. */
    restoreChecked: address ? !!restoreDone[address] || !!safeSessions[address] : false,
    isOwner: !!signer && owners.includes(signer.publicKey),
  };
}

export function useProposals(address?: string | null) {
  return useQuery({ queryKey: ["proposals", address], enabled: !!address, queryFn: () => getJson<Proposal[]>(`/api/safes/${address}/proposals`), refetchInterval: 10_000 });
}

export function useLatestLedger() {
  return useQuery({ queryKey: ["ledger"], queryFn: async () => (await getJson<{ latestLedger: number | null }>("/api/health")).latestLedger, refetchInterval: 30_000 });
}

/** Private view of an unlocked Safe. */
export function useSafePrivateView(session: SafeSession | null, token: string = DEFAULT_TOKENS[0]!.contract) {
  return useQuery<PrivateView>({ queryKey: ["safe-private", token, session?.record.address], enabled: !!session, queryFn: () => session!.accountFor(token).view(), refetchInterval: 20_000 });
}

export function useSafePrivateViews(session: SafeSession | null) {
  return useQuery({
    queryKey: ["safe-private-all", session?.record.address],
    enabled: !!session,
    refetchInterval: 20_000,
    queryFn: async () => {
      const out: Record<string, PrivateView> = {};
      await Promise.all(DEFAULT_TOKENS.map(async (t) => { out[t.contract] = await session!.accountFor(t.contract).view(); }));
      return out;
    },
  });
}

/** Amounts of this account's private transfers, decrypted on this device: tx hash → stroops. */
export function useTransferAmounts(account: PrivateAccount | null) {
  return useQuery({
    queryKey: ["transfers", account?.client.cfg.contracts.token, account?.address],
    enabled: !!account,
    refetchInterval: 30_000,
    queryFn: async () => {
      const client = account!.client;
      const { events } = await fetchEvents(client, { startLedger: DEPLOYED_LEDGER });
      const out: Record<string, string> = {};
      for (const ev of events) {
        if (!isDisclosableEvent(ev) || (ev.to !== account!.address && ev.from !== account!.address)) continue;
        const v = await account!.transferAmount(ev).catch(() => null);
        if (v !== null) out[ev.txHash] = v.toString();
      }
      return out;
    },
  });
}

/** Last balances read for each account and token, so pages show them right away while a fresh read runs. */
type StoredView = Omit<PrivateView, "spendable" | "pending"> & { spendable: string; pending: string };
const viewCacheKey = (address: string, token: string) => `coffer:view:${address}:${token}`;
function loadCachedView(address: string, token: string): PrivateView | undefined {
  try {
    const raw = localStorage.getItem(viewCacheKey(address, token));
    if (!raw) return undefined;
    const v = JSON.parse(raw) as StoredView;
    return { ...v, spendable: BigInt(v.spendable), pending: BigInt(v.pending) };
  } catch {
    return undefined;
  }
}
function saveCachedView(address: string, token: string, v: PrivateView) {
  try {
    localStorage.setItem(viewCacheKey(address, token), JSON.stringify({ ...v, spendable: v.spendable.toString(), pending: v.pending.toString() }));
  } catch {}
}

async function readView(address: string, token: string, read: () => Promise<PrivateView>): Promise<PrivateView> {
  const v = await read();
  saveCachedView(address, token, v);
  return v;
}

/** The unlocked private balance (synced from chain events and checked against the on-chain commitments). */
export function usePrivateView(token: string = DEFAULT_TOKENS[0]!.contract) {
  const { wallets } = useSession();
  const wallet = wallets[token] ?? null;
  const address = wallet?.address;
  return useQuery<PrivateView>({
    queryKey: ["private", token, address],
    enabled: !!wallet,
    queryFn: () => readView(address!, token, () => wallet!.view()),
    placeholderData: () => (address ? loadCachedView(address, token) : undefined),
    refetchInterval: 20_000,
  });
}

export type PrivateViewsResult = {
  /** Balances read so far, per token. Each token appears as soon as its own read finishes. */
  data: Record<string, PrivateView> | undefined;
  isLoading: boolean;
  /** Tokens whose latest read failed (and have no earlier balance to show). */
  failed: Record<string, boolean>;
  /** Try the failed reads again. */
  retry: () => void;
};

/**
 * Private views of every unlocked personal token, loaded independently per token: a slow or failing token
 * never holds back or hides the others. Shares its cache with usePrivateView.
 */
export function usePrivateViews(): PrivateViewsResult {
  const { wallets } = useSession();
  const entries = Object.entries(wallets).sort(([a], [b]) => a.localeCompare(b));
  return useQueries({
    queries: entries.map(([t, w]) => ({
      queryKey: ["private", t, w.address],
      queryFn: () => readView(w.address, t, () => w.view()),
      placeholderData: () => loadCachedView(w.address, t),
      refetchInterval: 20_000,
    })),
    combine: (results): PrivateViewsResult => {
      const data: Record<string, PrivateView> = {};
      const failed: Record<string, boolean> = {};
      let any = false;
      results.forEach((r, i) => {
        const t = entries[i]![0];
        if (r.data) {
          data[t] = r.data;
          any = true;
        } else if (r.isError) failed[t] = true;
      });
      return {
        data: any ? data : undefined,
        isLoading: results.some((r) => r.isLoading),
        failed,
        retry: () => results.forEach((r) => { if (r.isError) void r.refetch(); }),
      };
    },
  });
}

export function useRefreshAll() {
  const qc = useQueryClient();
  return () => {
    for (const k of ["private", "private-all", "safe-private-all", "account", "safe-private", "proposals", "transfers", "safes", "my-safes"]) void qc.invalidateQueries({ queryKey: [k] });
  };
}

export function useMySafes() {
  const { signer } = useSession();
  return useQuery({ queryKey: ["my-safes", signer?.publicKey], enabled: !!signer, queryFn: () => getJson<SafeRecord[]>(`/api/safes?owner=${signer!.publicKey}`), staleTime: 15_000 });
}
