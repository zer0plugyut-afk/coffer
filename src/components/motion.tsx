"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";

export function Rise({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setOn(true), 30 + delay);
    return () => clearTimeout(t);
  }, [delay]);
  return (
    <div className={`transition-[opacity,transform,filter] duration-[900ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] ${on ? "translate-y-0 opacity-100 blur-0" : "translate-y-6 opacity-0 blur-[6px]"} ${className}`}>
      {children}
    </div>
  );
}

export function InView({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && (setOn(true), io.disconnect()), { threshold: 0.12 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={`transition-[opacity,transform] duration-700 ease-[cubic-bezier(0.2,0.8,0.2,1)] ${on ? "translate-y-0 opacity-100" : "translate-y-8 opacity-0"} ${className}`}>
      {children}
    </div>
  );
}

/** Cycles one accented word in the headline with a vertical slide + fade. */
export function WordRotate({ words }: { words: string[] }) {
  const [i, setI] = useState(0);
  const prevRef = useRef(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => (x + 1) % words.length), 2400);
    return () => clearInterval(t);
  }, [words.length]);
  useEffect(() => {
    prevRef.current = i;
  }, [i]);
  const prev = prevRef.current;
  return (
    <span className="relative inline-grid align-baseline text-tail-ink">
      {words.map((w) => (
        <span key={`s-${w}`} aria-hidden className="invisible col-start-1 row-start-1 whitespace-nowrap">
          {w}
        </span>
      ))}
      <span className="absolute inset-0 overflow-hidden">
        {words.map((w, j) => {
          const on = j === i;
          const exiting = j === prev && j !== i;
          return (
            <span
              key={w}
              aria-hidden={!on}
              className={`absolute inset-0 whitespace-nowrap ${on ? "translate-y-0 opacity-100" : exiting ? "-translate-y-[0.55em] opacity-0" : "translate-y-[0.55em] opacity-0"} ${on || exiting ? "transition-[opacity,transform] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]" : ""}`}
            >
              {w}
            </span>
          );
        })}
      </span>
    </span>
  );
}

/* ───────────────────────── Coffer motion kit ─────────────────────────
   Pure React + CSS. Everything animates transform / opacity only, and the
   global prefers-reduced-motion rule collapses durations to ~0. */

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Odometer / digit-reel ticker. Each digit is a clipped vertical 0–9 reel that slides with translateY.
 * Columns are keyed from the right, so 99.99 → 104.09 keeps each place stable while the new leading
 * digit slides in. Non-digit characters ($, commas, dots, %, —, letters) render inline without jitter.
 */
export function RollingNumber({ value, className = "", revealed }: { value: string | number | null | undefined; className?: string; revealed?: boolean }) {
  const text = value === null || value === undefined ? "" : String(value);
  const chars = Array.from(text);
  const n = chars.length;
  // Reels start on 0 and roll to their digit once the start position has painted, so a fresh mount or
  // refresh shows the roll instead of jumping straight to the final value.
  const [rolled, setRolled] = useState(false);
  const [snap, setSnap] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const rollFromZero = () => {
    if (prefersReducedMotion()) {
      setRolled(true);
      return () => {};
    }
    setSnap(true);
    setRolled(false);
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      // Make sure the browser has laid out the 0 position before the reels move.
      void rootRef.current?.offsetWidth;
      raf2 = requestAnimationFrame(() => {
        setSnap(false);
        setRolled(true);
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  };
  useIsomorphicLayoutEffect(rollFromZero, []);
  // When a hidden (blurred) amount is revealed, roll the digits into view again.
  const wasRevealed = useRef(revealed);
  useIsomorphicLayoutEffect(() => {
    const prev = wasRevealed.current;
    wasRevealed.current = revealed;
    if (prev === false && revealed === true) return rollFromZero();
  }, [revealed]);
  return (
    <span ref={rootRef} className={`roll ${snap ? "roll-snap" : ""} ${className}`}>
      <span className="sr-only">{text}</span>
      {chars.map((ch, i) => {
        const fromRight = n - 1 - i;
        if (ch >= "0" && ch <= "9") {
          const d = rolled ? ch.charCodeAt(0) - 48 : 0;
          return (
            <span key={`d${fromRight}`} className="roll-col" aria-hidden="true">
              <span className="roll-reel" style={{ transform: `translateY(${-d * 10}%)`, transitionDelay: `${Math.min(fromRight, 8) * 26}ms` }}>
                {DIGITS.map((x) => (
                  <span key={x} className="roll-digit">
                    {x}
                  </span>
                ))}
              </span>
            </span>
          );
        }
        return (
          <span key={`s${fromRight}:${ch}`} className={`roll-sym${ch === " " ? " roll-space" : ""}`} aria-hidden="true">
            {ch}
          </span>
        );
      })}
    </span>
  );
}

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/**
 * Sliding segmented indicator. Attach the returned ref to a positioned container; mark the active child
 * with data-active="true" (or .is-active). The hook writes --ind-x/y/w/h/o on the container so one
 * .slide-ind pill can glide to the active item. The first placement is instant (no slide-in on paint).
 */
type IndRect = { x: number; y: number; w: number; h: number; o: string };
/** Last pill position per indicator id, kept across remounts so a remounted pill glides from where it was. */
const lastIndicator = new Map<string, IndRect>();

export function useSlidingIndicator<T extends HTMLElement = HTMLDivElement>(deps: readonly unknown[] = [], id?: string) {
  const ref = useRef<T>(null);
  useIsomorphicLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    let frame = 0;
    let glideTimer: ReturnType<typeof setTimeout> | undefined;
    let holding = false;
    let first = true;
    const write = (r: IndRect) => {
      root.style.setProperty("--ind-x", `${r.x}px`);
      root.style.setProperty("--ind-y", `${r.y}px`);
      root.style.setProperty("--ind-w", `${r.w}px`);
      root.style.setProperty("--ind-h", `${r.h}px`);
      root.style.setProperty("--ind-o", r.o);
    };
    const measure = () => {
      const active = root.querySelector<HTMLElement>(':scope [data-active="true"], :scope .is-active');
      if (holding) return;
      if (!active || active.offsetWidth === 0) {
        root.style.setProperty("--ind-o", "0");
        if (id) lastIndicator.set(id, { x: 0, y: 0, w: 0, h: 0, o: "0" });
        first = false;
        return;
      }
      // Walk offset parents up to the container so nested markup still measures correctly.
      let x = 0, y = 0;
      let el: HTMLElement | null = active;
      while (el && el !== root) {
        x += el.offsetLeft;
        y += el.offsetTop;
        el = el.offsetParent as HTMLElement | null;
      }
      const next: IndRect = { x, y, w: active.offsetWidth, h: active.offsetHeight, o: "1" };
      if (first && id) {
        first = false;
        const prev = lastIndicator.get(id);
        lastIndicator.set(id, next);
        if (prev && prev.o === "1" && (prev.x !== next.x || prev.y !== next.y || prev.w !== next.w || prev.h !== next.h)) {
          // Remounted after a tab switch: start where the pill was, then glide to the new item.
          write(prev);
          void root.offsetWidth;
          root.setAttribute("data-ind-ready", "");
          holding = true;
          glideTimer = setTimeout(() => {
            holding = false;
            write(next);
          }, 40);
          return;
        }
        write(next);
      } else {
        first = false;
        write(next);
        if (id) lastIndicator.set(id, next);
      }
      if (!root.hasAttribute("data-ind-ready")) {
        // Enable the glide only after the first placement has painted.
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => root.setAttribute("data-ind-ready", ""));
        });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    for (const child of Array.from(root.children)) if (child instanceof HTMLElement) ro.observe(child);
    const mo = new MutationObserver(measure);
    mo.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-active", "class"] });
    window.addEventListener("resize", measure);
    document.fonts?.ready.then(measure).catch(() => {});
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(glideTimer);
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener("resize", measure);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return ref;
}

/** The single gliding pill. Place it as the first child of the container that holds the useSlidingIndicator ref. */
export function SlidingPill({ className = "" }: { className?: string }) {
  return <span aria-hidden="true" className={`slide-ind ${className}`} />;
}

function nodeText(node: ReactNode): string | null {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) {
    const parts = node.map((p) => (p === null || p === undefined || typeof p === "boolean" ? "" : typeof p === "string" || typeof p === "number" ? String(p) : null));
    return parts.every((p) => p !== null) ? parts.join("") : null;
  }
  return null;
}

/**
 * Slide-up label swap for buttons: when the label text changes (idle → confirming → done) the old
 * label slides up and out while the new one rises into place. Non-text children render as-is.
 */
export function ButtonLabel({ children, className = "" }: { children: ReactNode; className?: string }) {
  const text = nodeText(children);
  const [state, setState] = useState<{ cur: string | null; prev: string | null; n: number }>({ cur: text, prev: null, n: 0 });
  if (text !== state.cur) setState({ cur: text, prev: state.cur, n: state.n + 1 });
  useEffect(() => {
    if (state.prev === null) return;
    const t = setTimeout(() => setState((s) => ({ ...s, prev: null })), 420);
    return () => clearTimeout(t);
  }, [state.n, state.prev]);
  if (text === null) return <>{children}</>;
  return (
    <span className={`swap-label ${className}`}>
      <span key={state.n} className={state.n > 0 && state.prev !== null ? "swap-label-in" : undefined}>
        {text}
      </span>
      {state.prev !== null && (
        <span key={`p${state.n}`} aria-hidden="true" className="swap-label-out">
          {state.prev}
        </span>
      )}
    </span>
  );
}

/** Split-flap style text change for live status badges. Flips the new text down into place when it changes. */
export function StatusFlap({ children, className = "" }: { children: ReactNode; className?: string }) {
  const text = nodeText(children);
  const [state, setState] = useState<{ cur: string | null; n: number }>({ cur: text, n: 0 });
  if (text !== state.cur) setState({ cur: text, n: state.n + 1 });
  if (text === null) return <>{children}</>;
  return (
    <span key={state.n} className={`flap ${state.n > 0 ? "flap-in" : ""} ${className}`}>
      {text}
    </span>
  );
}

/* ───────────── View Transitions for route switches ───────────── */

type VTDocument = Document & { startViewTransition?: (cb: () => Promise<void> | void) => { finished: Promise<void>; ready: Promise<void> } };
let pending: { target: string | null; finish: () => void } | null = null;

const normPath = (p: string) => {
  const clean = p.split("#")[0]!.split("?")[0]!;
  return clean.length > 1 ? clean.replace(/\/+$/, "") : clean;
};

/** Called by <RouteCommit/> after a route has rendered; resolves the pending view transition once the target path is showing. */
export function notifyRouteCommit(path: string) {
  if (!pending) return;
  if (pending.target && normPath(path) !== pending.target) return;
  pending.finish();
}

/**
 * Runs a navigation inside document.startViewTransition when supported; falls back (and skips for reduced motion).
 * With a target path, the update callback returns a Promise that resolves only after that path has committed,
 * so the browser snapshots the new tab rather than the old one.
 */
export function runViewTransition(update: () => void, target?: string) {
  const doc = typeof document !== "undefined" ? (document as VTDocument) : null;
  if (!doc || typeof doc.startViewTransition !== "function" || prefersReducedMotion()) {
    update();
    return;
  }
  const root = document.documentElement;
  try {
    root.classList.add("vt-page");
    const vt = doc.startViewTransition(() => {
      if (target === undefined) {
        update();
        return;
      }
      return new Promise<void>((resolve) => {
        pending?.finish();
        let done = false;
        const entry = {
          target: normPath(target),
          finish: () => {
            if (done) return;
            done = true;
            if (pending === entry) pending = null;
            resolve();
          },
        };
        pending = entry;
        update();
        // Never hold the frozen snapshot for long if the route is slow to arrive.
        setTimeout(entry.finish, 450);
      });
    });
    vt.ready.catch(() => {});
    vt.finished.catch(() => {}).finally(() => root.classList.remove("vt-page"));
  } catch {
    root.classList.remove("vt-page");
    update();
  }
}

/** Mount once in the app shell: resolves the pending view transition when the pathname reaches its target. */
export function RouteCommit() {
  const path = usePathname();
  useIsomorphicLayoutEffect(() => {
    notifyRouteCommit(path);
  }, [path]);
  return null;
}

type LinkProps = ComponentProps<typeof Link>;

/** next/link that switches routes inside a View Transition. Modified clicks (new tab, etc.) behave normally. */
export function TransitionLink({ href, onClick, ...rest }: LinkProps) {
  const router = useRouter();
  const path = usePathname();
  return (
    <Link
      href={href}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || rest.target === "_blank") return;
        const to = typeof href === "string" ? href : (href.pathname ?? "");
        if (!to || to === path || /^https?:/.test(to)) return;
        e.preventDefault();
        runViewTransition(() => router.push(to), to);
      }}
      {...rest}
    />
  );
}

/* ───────────── Entrances ───────────── */

/** Wraps a page so its header and top panels rise in with a short stagger on mount. */
export function PageEnter({ children, k, className = "" }: { children: ReactNode; k?: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  // If this page arrived through a route view transition, that transition already animated it in.
  // Mark it before paint so the staggered entrance stays off after the transition ends and the page
  // doesn't drop to invisible and rise a second time. Set on the element directly (not via state) so
  // the mark survives without re-rendering.
  useIsomorphicLayoutEffect(() => {
    const el = ref.current;
    if (el && document.documentElement.classList.contains("vt-page")) el.setAttribute("data-vt-entered", "");
  }, [k]);
  return (
    <div key={k} ref={ref} className={`page-enter ${className}`}>
      {children}
    </div>
  );
}

/** Scroll reveal: rises in once when it enters the viewport (IntersectionObserver). */
export function Reveal({ children, className = "", delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined" || prefersReducedMotion()) {
      setOn(true);
      return;
    }
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setOn(true);
          io.disconnect();
        }
      },
      { threshold: 0.1, rootMargin: "0px 0px -6% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={`reveal ${on ? "reveal-on" : ""} ${className}`} style={delay ? { transitionDelay: `${delay}ms` } : undefined}>
      {children}
    </div>
  );
}
