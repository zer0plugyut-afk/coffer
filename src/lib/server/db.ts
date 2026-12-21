import "server-only";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DEFAULT_TOKENS } from "@/lib/config";

/** One SQLite file for the indexer, token list and Safe records. /data is a Railway volume when mounted. */
function dataDir() {
  const dir = process.env.COFFER_DATA_DIR || (existsSync("/data") ? "/data" : join(process.cwd(), ".data"));
  mkdirSync(dir, { recursive: true });
  return dir;
}

const g = globalThis as unknown as { __cofferDb?: DatabaseSync };

export function db(): DatabaseSync {
  if (g.__cofferDb) return g.__cofferDb;
  const d = new DatabaseSync(join(dataDir(), "coffer.sqlite"));
  d.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS tokens (
      contract TEXT PRIMARY KEY, symbol TEXT NOT NULL, name TEXT NOT NULL, underlying TEXT NOT NULL,
      underlying_symbol TEXT NOT NULL, decimals INTEGER NOT NULL, factory TEXT NOT NULL, added_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY, contract TEXT NOT NULL, ledger INTEGER NOT NULL, closed_at TEXT, tx_hash TEXT NOT NULL,
      type TEXT NOT NULL, a1 TEXT, a2 TEXT, a3 TEXT, amount TEXT, auditor_id INTEGER, topic_xdr TEXT NOT NULL, value_xdr TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS events_a1 ON events(a1);
    CREATE INDEX IF NOT EXISTS events_a2 ON events(a2);
    CREATE INDEX IF NOT EXISTS events_ledger ON events(ledger);
    CREATE TABLE IF NOT EXISTS safe_accounts (
      address TEXT PRIMARY KEY, name TEXT NOT NULL, threshold INTEGER NOT NULL, owners TEXT NOT NULL, creator TEXT NOT NULL,
      auditor_id INTEGER NOT NULL UNIQUE, auditor_key TEXT NOT NULL, auditor_tx TEXT, vault TEXT NOT NULL, created_tx TEXT, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS safe_proposals (
      id TEXT PRIMARY KEY, safe TEXT NOT NULL, kind TEXT NOT NULL, to_addr TEXT, sealed TEXT, call TEXT NOT NULL,
      proposer TEXT NOT NULL, signatures TEXT NOT NULL DEFAULT '{}', rejections TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL, exec_hash TEXT, executed_by TEXT, expires_at_ledger INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS safe_proposals_safe ON safe_proposals(safe, created_at);
    CREATE TABLE IF NOT EXISTS disclosure_proofs (
      id TEXT PRIMARY KEY, tx_hash TEXT NOT NULL, token_symbol TEXT NOT NULL, token_contract TEXT NOT NULL, role TEXT NOT NULL,
      amount_display TEXT, sender_address TEXT, recipient_address TEXT, proof_json TEXT NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS disclosure_proofs_tx ON disclosure_proofs(tx_hash);
    CREATE TABLE IF NOT EXISTS earn_requests (id TEXT PRIMARY KEY, venue TEXT NOT NULL DEFAULT 'blend', kind TEXT NOT NULL, user TEXT NOT NULL, tx_hash TEXT NOT NULL UNIQUE, seal TEXT,
      amount TEXT, payout TEXT, payout_seal TEXT, payout_tx TEXT, batch_id TEXT, status TEXT NOT NULL, steps TEXT NOT NULL DEFAULT '[]', note TEXT,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS earn_requests_user ON earn_requests(user, created_at);
    CREATE TABLE IF NOT EXISTS earn_batches (id TEXT PRIMARY KEY, venue TEXT NOT NULL DEFAULT 'blend', kind TEXT NOT NULL, total TEXT NOT NULL, status TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}',
      note TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS earn_stats (ts INTEGER PRIMARY KEY, total_assets REAL, share_price REAL, supply_apy REAL, borrow_apy REAL, utilization REAL);
    CREATE TABLE IF NOT EXISTS earn_faucet (address TEXT PRIMARY KEY, last_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS loans (
      id TEXT PRIMARY KEY,
      venue TEXT NOT NULL,
      user TEXT NOT NULL,
      collateral_asset TEXT NOT NULL,
      debt_asset TEXT NOT NULL,
      collateral_amount TEXT NOT NULL,
      debt_amount TEXT NOT NULL,
      collateral_seal TEXT,
      debt_seal TEXT,
      payout_seal TEXT,
      open_tx TEXT NOT NULL UNIQUE,
      settle_tx TEXT,
      payout_tx TEXT,
      status TEXT NOT NULL,
      note TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS loans_user ON loans(user, created_at);
    CREATE TABLE IF NOT EXISTS loan_events (
      id TEXT PRIMARY KEY,
      loan_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      user TEXT NOT NULL,
      tx_hash TEXT NOT NULL UNIQUE,
      amount TEXT NOT NULL,
      seal TEXT,
      status TEXT NOT NULL,
      settle_tx TEXT,
      note TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS loan_events_loan ON loan_events(loan_id, created_at);
  `);
  const cols = (d.prepare("PRAGMA table_info(safe_proposals)").all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes("token")) d.exec("ALTER TABLE safe_proposals ADD COLUMN token TEXT");
  const erCols = (d.prepare("PRAGMA table_info(earn_requests)").all() as { name: string }[]).map((c) => c.name);
  if (!erCols.includes("venue")) d.exec("ALTER TABLE earn_requests ADD COLUMN venue TEXT NOT NULL DEFAULT 'blend'");
  const ebCols = (d.prepare("PRAGMA table_info(earn_batches)").all() as { name: string }[]).map((c) => c.name);
  if (!ebCols.includes("venue")) d.exec("ALTER TABLE earn_batches ADD COLUMN venue TEXT NOT NULL DEFAULT 'blend'");
  // One-time cleanup: purge pre-migration Morpho/Sepolia rows (before Dec 20, 2026 17:00 UTC or containing 0x EVM hashes)
  const cleaned = d.prepare("SELECT v FROM meta WHERE k = 'earn_cleanup_v2'").get() as { v: string } | undefined;
  if (!cleaned) {
    d.prepare("DELETE FROM earn_requests WHERE steps LIKE '%0x%' OR created_at < 1797786000000").run();
    d.prepare("DELETE FROM earn_batches WHERE data LIKE '%0x%' OR created_at < 1797786000000").run();
    d.prepare("INSERT OR REPLACE INTO meta (k, v) VALUES ('earn_cleanup_v2', ?)").run(String(Date.now()));
  }
  const ins = d.prepare(
    "INSERT OR IGNORE INTO tokens (contract, symbol, name, underlying, underlying_symbol, decimals, factory, added_at) VALUES (?,?,?,?,?,?,?,?)",
  );
  d.prepare(`DELETE FROM tokens WHERE contract NOT IN (${DEFAULT_TOKENS.map(() => "?").join(",")})`).run(...DEFAULT_TOKENS.map((t) => t.contract));
  for (const t of DEFAULT_TOKENS) ins.run(t.contract, t.symbol, t.name, t.underlying, t.underlyingSymbol, t.decimals, t.factory, Date.now());
  g.__cofferDb = d;
  return d;
}

export function getMeta(k: string): string | undefined {
  const r = db().prepare("SELECT v FROM meta WHERE k = ?").get(k) as { v: string } | undefined;
  return r?.v;
}
export function setMeta(k: string, v: string) {
  db().prepare("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(k, v);
}
