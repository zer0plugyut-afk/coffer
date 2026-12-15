"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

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
