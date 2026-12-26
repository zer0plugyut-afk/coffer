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
export function RollingNumber({ value, className = "" }: { value: string | number | null | undefined; className?: string }) {
  const text = value === null || value === undefined ? "" : String(value);
  const chars = Array.from(text);
  const n = chars.length;
  return (
    <span className={`roll ${className}`}>
      <span className="sr-only">{text}</span>
      {chars.map((ch, i) => {
        const fromRight = n - 1 - i;
        if (ch >= "0" && ch <= "9") {
          const d = ch.charCodeAt(0) - 48;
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
export function useSlidingIndicator<T extends HTMLElement = HTMLDivElement>(deps: readonly unknown[] = []) {
  const ref = useRef<T>(null);
  useIsomorphicLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    let frame = 0;
    const measure = () => {
      const active = root.querySelector<HTMLElement>(':scope [data-active="true"], :scope .is-active');
      if (!active || active.offsetWidth === 0) {
        root.style.setProperty("--ind-o", "0");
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
      root.style.setProperty("--ind-x", `${x}px`);
      root.style.setProperty("--ind-y", `${y}px`);
      root.style.setProperty("--ind-w", `${active.offsetWidth}px`);
      root.style.setProperty("--ind-h", `${active.offsetHeight}px`);
      root.style.setProperty("--ind-o", "1");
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
let pendingCommit: (() => void) | null = null;

/** Called by <RouteCommit/> after a route change has rendered, so the view transition captures the new page. */
export function notifyRouteCommit() {
  if (pendingCommit) {
    const r = pendingCommit;
    pendingCommit = null;
    r();
  }
}

/** Runs an update inside document.startViewTransition when supported; falls back (and skips for reduced motion). */
export function runViewTransition(update: () => void, waitForCommit = false) {
  const doc = typeof document !== "undefined" ? (document as VTDocument) : null;
  if (!doc || typeof doc.startViewTransition !== "function" || prefersReducedMotion()) {
    update();
    return;
  }
  try {
    const vt = doc.startViewTransition(() => {
      if (!waitForCommit) {
        update();
        return;
      }
      return new Promise<void>((resolve) => {
        pendingCommit?.();
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          if (pendingCommit === finish) pendingCommit = null;
          resolve();
        };
        pendingCommit = finish;
        update();
        // Never hold the frozen snapshot for long if the route is slow to arrive.
        setTimeout(finish, 900);
      });
    });
    vt.ready.catch(() => {});
    vt.finished.catch(() => {});
  } catch {
    update();
  }
}

/** Mount once in a layout: resolves the pending view transition when the pathname changes. */
export function RouteCommit() {
  const path = usePathname();
  useIsomorphicLayoutEffect(() => {
    notifyRouteCommit();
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
        runViewTransition(() => router.push(to), true);
      }}
      {...rest}
    />
  );
}

/* ───────────── Entrances ───────────── */

/** Wraps a page so its header and top panels rise in with a short stagger on mount. */
export function PageEnter({ children, k, className = "" }: { children: ReactNode; k?: string; className?: string }) {
  return (
    <div key={k} className={`page-enter ${className}`}>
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
