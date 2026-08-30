import { useEffect, useRef, useState, type ReactNode } from "react";
import { Code, type Lang } from "../lib/highlight";

/* ------------------------------------------------ scroll reveal */

export function Reveal({
  children,
  delay = 0,
  className = "",
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            el.classList.add("in");
            io.disconnect();
          }
        }
      },
      { threshold: 0.12 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={`rv ${className}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

/* ------------------------------------------------ section header */

export function SectionHead({
  index,
  kicker,
  title,
  lede,
}: {
  index: string;
  kicker: string;
  title: string;
  lede: ReactNode;
}) {
  return (
    <Reveal>
      <div className="flex items-start gap-5 md:gap-8">
        <div className="font-display text-5xl md:text-7xl font-bold leading-none text-transparent [-webkit-text-stroke:1px_rgba(255,178,36,0.55)] select-none shrink-0">
          {index}
        </div>
        <div className="min-w-0">
          <div className="font-mono text-[11px] tracking-[0.3em] text-amp uppercase mb-2">
            ▸ {kicker}
          </div>
          <h2 className="font-display text-2xl md:text-4xl font-bold uppercase tracking-tight text-fog leading-[1.05]">
            {title}
          </h2>
        </div>
      </div>
      <p className="mt-5 max-w-3xl text-[15px] leading-relaxed text-dim">{lede}</p>
    </Reveal>
  );
}

/* ------------------------------------------------ code block */

export function CodeBlock({
  file,
  lang,
  code,
  live = false,
  maxH = "max-h-[560px]",
}: {
  file: string;
  lang: Lang;
  code: string;
  live?: boolean;
  maxH?: string;
}) {
  const [copied, setCopied] = useState(false);
  const lines = code.split("\n").length;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="panel panel-ticks overflow-hidden">
      <div className="flex items-center gap-3 px-4 py-2 border-b border-line bg-ink-800/60">
        <span className="flex gap-1.5">
          <i className="w-2 h-2 rounded-full bg-volt/80" />
          <i className="w-2 h-2 rounded-full bg-amp/70" />
          <i className="w-2 h-2 rounded-full bg-phase/60" />
        </span>
        <span className="font-mono text-xs text-fog">{file}</span>
        {live && (
          <span className="font-mono text-[10px] px-1.5 py-0.5 border border-amp/50 text-amp tracking-widest flex items-center gap-1.5">
            <i className="w-1.5 h-1.5 rounded-full bg-amp led-blink" />
            LIVE — THIS SOURCE IS RUNNING
          </span>
        )}
        <span className="ml-auto font-mono text-[10px] text-mute uppercase tracking-widest">
          {lang} · {lines} lines
        </span>
        <button
          onClick={copy}
          className="font-mono text-[10px] tracking-widest uppercase px-2 py-1 border border-line hover:border-volt hover:text-volt text-dim transition-colors"
        >
          {copied ? "✓ COPIED" : "COPY"}
        </button>
      </div>
      <div className={`overflow-y-auto ${maxH} bg-ink-950/60`}>
        <Code code={code} lang={lang} />
      </div>
    </div>
  );
}

/* ------------------------------------------------ bits */

export function Chip({ children, tone = "dim" }: { children: ReactNode; tone?: "volt" | "amp" | "phase" | "dim" | "alarm" }) {
  const map = {
    volt: "border-volt/50 text-volt",
    amp: "border-amp/50 text-amp",
    phase: "border-phase/50 text-phase",
    alarm: "border-alarm/50 text-alarm",
    dim: "border-line text-dim",
  } as const;
  return (
    <span className={`inline-flex items-center gap-1.5 border px-2 py-1 font-mono text-[10.5px] tracking-wider uppercase ${map[tone]}`}>
      {children}
    </span>
  );
}

export function Led({ tone, blink = false }: { tone: "amp" | "volt" | "alarm" | "phase"; blink?: boolean }) {
  const c = { amp: "bg-amp shadow-[0_0_8px_rgba(61,227,164,0.8)]", volt: "bg-volt shadow-[0_0_8px_rgba(255,178,36,0.8)]", alarm: "bg-alarm shadow-[0_0_8px_rgba(255,93,93,0.8)]", phase: "bg-phase shadow-[0_0_8px_rgba(116,199,255,0.8)]" }[tone];
  return <i className={`inline-block w-2 h-2 rounded-full ${c} ${blink ? "led-blink" : ""}`} />;
}

/* ------------------------------------------------ format */

export const fmtNum = (n: number, d = 0) =>
  n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

export const fmtLkr = (n: number, d = 2) => `LKR ${fmtNum(n, d)}`;
