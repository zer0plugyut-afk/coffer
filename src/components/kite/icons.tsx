"use client";
import {
  ArrowDown, Bank, ArrowLeft, ArrowRight, ArrowSquareOut, ArrowUp, ArrowsClockwise, ArrowsDownUp, AddressBook, Check, CheckCircle, Clock,
  Copy, CurrencyCircleDollar, DotsThree, Eye, EyeSlash, Gear, House, Key, List, Lock, LockOpen, Plus, QrCode, Question, ShieldCheck, SignOut,
  Trash, UserCircle, Users, Vault, Wallet, X, XCircle, Coins, PaperPlaneTilt, DownloadSimple, UploadSimple, Drop, Info, CaretDown, Sun, Moon, Stack, GitMerge, Fingerprint, SealCheck, Detective, Warning, LockKey, Export, ArrowsLeftRight, Storefront, Hourglass, Handshake, Prohibit, Plant, ChartLineUp, MagnifyingGlass, Gauge,
  type Icon as PIcon,
} from "@phosphor-icons/react";

const MAP = {
  home: House, assets: Coins, list: List, book: AddressBook, settings: Gear, help: Question,
  plus: Plus, check: Check, "check-circle": CheckCircle, x: X, "arrow-left": ArrowLeft, "arrow-right": ArrowRight, up: ArrowUp, down: ArrowDown,
  external: ArrowSquareOut, copy: Copy, dots: DotsThree, eye: Eye, "eye-off": EyeSlash, lock: Lock, unlock: LockOpen, key: Key,
  shield: ShieldCheck, wallet: Wallet, logout: SignOut, user: UserCircle, users: Users, vault: Vault, clock: Clock, refresh: ArrowsClockwise,
  trash: Trash, qr: QrCode, send: PaperPlaneTilt, receive: DownloadSimple, deposit: UploadSimple, faucet: Drop, info: Info, caret: CaretDown,
  flip: ArrowsDownUp, dollar: CurrencyCircleDollar, sun: Sun, moon: Moon, stack: Stack, "x-circle": XCircle, merge: GitMerge, proof: Fingerprint, seal: SealCheck, auditor: Detective, warn: Warning, "lock-key": LockKey, export: Export,
  swap: ArrowsLeftRight, maker: Storefront, hourglass: Hourglass, handshake: Handshake, prohibit: Prohibit, earn: Plant, borrow: Bank, chart: ChartLineUp, gauge: Gauge, search: MagnifyingGlass,
} satisfies Record<string, PIcon>;

export type IconName = keyof typeof MAP;

/** Phosphor icons, regular weight, behind Kite's Icon API (name, size, stroke ignored). */
export function Icon({ name, size = 20, className = "" }: { name: IconName; size?: number; stroke?: number; className?: string }) {
  const C = MAP[name];
  return <C size={size} weight="regular" className={`shrink-0 ${className}`} aria-hidden="true" />;
}
