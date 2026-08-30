import { useEffect, useRef, useState } from "react";
import { FLEET, MeterSimulator } from "../lib/telemetry";
import { Chip, Led, Reveal, fmtNum } from "./ui";

/* ============================================================ TOP BAR */

export function TopBar({
  islanded,
  onToggleMode,
  freq,
}: {
  islanded: boolean;
  onToggleMode: () => void;
  freq: number;
}) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <header className="fixed top-0 inset-x-0 z-50 border-b border-line bg-ink-950/85 backdrop-blur-sm">
      <div className="max-w-[1400px] mx-auto px-4 md:px-8 h-14 flex items-center gap-4">
        <a href="#console" className="flex items-center gap-2.5 group">
          <svg width="26" height="26" viewBox="0 0 32 32" className="shrink-0">
            <rect width="32" height="32" rx="5" fill="#141c1a" stroke="#263630" />
            <path d="M17.5 3 7 18h6l-1.5 11L22 13h-6l1.5-10z" fill="#ffb224" className="group-hover:opacity-80 transition-opacity" />
          </svg>
          <span className="font-display font-bold tracking-wide text-fog text-lg leading-none">
            VOLT<span className="text-volt">SHARE</span>
          </span>
          <span className="hidden lg:inline font-mono text-[9px] tracking-[0.25em] text-mute uppercase mt-0.5">
            P2P micro-grid clearinghouse
          </span>
        </a>

        <div className="ml-auto flex items-center gap-3 md:gap-5">
          <div className="hidden md:flex items-center gap-2 font-mono text-[11px] text-dim">
            <span className="text-mute">FREQ</span>
            <span className={islanded ? "text-volt" : "text-amp"}>{freq.toFixed(2)} Hz</span>
          </div>
          <div className="hidden sm:block font-mono text-[11px] text-dim tabular-nums">
            {now.toLocaleTimeString("en-GB")} <span className="text-mute">+05:30</span>
          </div>
          <div className="hidden md:flex items-center gap-2 font-mono text-[10px] tracking-widest text-dim uppercase">
            <Led tone="amp" blink />
            MQTT · TLS 1.3
          </div>
          <button
            onClick={onToggleMode}
            className={`font-mono text-[10px] tracking-[0.2em] uppercase px-3 py-1.5 border transition-all ${
              islanded
                ? "border-volt text-volt bg-volt/10 shadow-[0_0_14px_rgba(255,178,36,0.25)]"
                : "border-amp/60 text-amp hover:bg-amp/10"
            }`}
            title="Toggle dual-mode grid interconnect logic"
          >
            {islanded ? "⚠ ISLANDED" : "● GRID-TIED"}
          </button>
        </div>
      </div>
    </header>
  );
}

/* ============================================================ CHART */

const N = 110;
const YMAX = 2400;

function LiveChart({ series }: { series: { gen: number[]; load: number[]; net: number[] } }) {
  const toPoints = (arr: number[]) =>
    arr.map((v, i) => `${(i / (N - 1)) * 600 + 34},${210 - (Math.min(v, YMAX) / YMAX) * 190}`).join(" ");
  const genArea = `M34,210 L${toPoints(series.gen).split(" ").join(" L")} L634,210 Z`;

  return (
    <svg viewBox="0 0 640 224" className="w-full h-auto select-none">
      {[0, 600, 1200, 1800, 2400].map((v) => (
        <g key={v}>
          <line x1="34" x2="634" y1={210 - (v / YMAX) * 190} y2={210 - (v / YMAX) * 190} stroke="#1b2723" strokeWidth="1" />
          <text x="28" y={214 - (v / YMAX) * 190} textAnchor="end" fontSize="8.5" fill="#64796e" fontFamily="IBM Plex Mono">
            {v / 1000}k
          </text>
        </g>
      ))}
      <path d={genArea} fill="rgba(255,178,36,0.07)" />
      <polyline points={toPoints(series.net)} fill="none" stroke="#3de3a4" strokeWidth="1.4" strokeOpacity="0.85" />
      <polyline points={toPoints(series.load)} fill="none" stroke="#74c7ff" strokeWidth="1.4" strokeOpacity="0.85" />
      <polyline points={toPoints(series.gen)} fill="none" stroke="#ffb224" strokeWidth="2" />
    </svg>
  );
}

/* ============================================================ CONSOLE */

interface LogEntry {
  id: number;
  t: string;
  tag: string;
  msg: string;
  tone: "amp" | "volt" | "alarm" | "phase" | "dim";
}

interface MeterLive {
  kw: number;
  kwhCum: number;
  flags: string[];
  accepted: boolean;
}

export function OpeningConsole({ islanded }: { islanded: boolean }) {
  const simRef = useRef<MeterSimulator | null>(null);
  if (!simRef.current) simRef.current = new MeterSimulator();

  const [series, setSeries] = useState(() => ({
    gen: Array.from({ length: N }, (_, i) => 1500 + Math.sin(i / 6) * 90),
    load: Array.from({ length: N }, (_, i) => 1180 + Math.cos(i / 5) * 70),
    net: Array.from({ length: N }, (_, i) => 320 + Math.sin(i / 6) * 60),
  }));
  const [meters, setMeters] = useState<Record<string, MeterLive>>({});
  const [log, setLog] = useState<LogEntry[]>([]);
  const [settle, setSettle] = useState({ kwh: 4180, lkr: 148390, wheeling: 9614, tokens: 4180 });
  const idRef = useRef(0);

  useEffect(() => {
    const pushLog = (e: Omit<LogEntry, "id" | "t">) =>
      setLog((l) =>
        [{ ...e, id: ++idRef.current, t: new Date().toLocaleTimeString("en-GB") }, ...l].slice(0, 22)
      );

    const step = () => {
      const tick = simRef.current!.tick(islanded);
      const kw = Math.abs(tick.frame.activePowerW) / 1000;

      setMeters((m) => ({
        ...m,
        [tick.profile.eid]: {
          kw: tick.validation.accepted ? kw : m[tick.profile.eid]?.kw ?? kw,
          kwhCum: tick.frame.energyKwhX100 / 100,
          flags: tick.validation.flags,
          accepted: tick.validation.accepted,
        },
      }));

      if (tick.validation.accepted) {
        pushLog({
          tag: tick.profile.kind === "prosumer" ? "EXPORT" : "IMPORT",
          msg: `${tick.profile.eid} → ${kw.toFixed(1)} kW · pf ${tick.frame.powerFactor.toFixed(2)} · hash ${tick.validation.readHash}`,
          tone: tick.profile.kind === "prosumer" ? "volt" : "phase",
        });
      } else {
        pushLog({
          tag: "ANOMALY",
          msg: `${tick.profile.eid} ${tick.validation.flags.join(" · ")} — frame quarantined, escrow held`,
          tone: "alarm",
        });
      }

      setSeries((s) => {
        const g = (s.gen[s.gen.length - 1] ?? 1500) + (Math.random() - 0.5) * 60 + Math.sin(Date.now() / 9000) * 6 - (islanded ? 4 : 0);
        const ld = islanded
          ? (s.load[s.load.length - 1] ?? 800) * 0.72 + (Math.random() - 0.42) * 30
          : (s.load[s.load.length - 1] ?? 1180) + (Math.random() - 0.5) * 55;
        const gen = [...s.gen.slice(1), Math.max(700, Math.min(2300, g))];
        const load = [...s.load.slice(1), Math.max(250, Math.min(2300, ld))];
        const net = [...s.net.slice(1), gen[gen.length - 1] - load[load.length - 1]];
        return { gen, load, net };
      });

      // micro-settlements keep the strip alive
      if (idRef.current % 2 === 0) {
        const q = 12 + Math.round(Math.random() * 42);
        setSettle((st) => ({
          kwh: st.kwh + q,
          tokens: st.tokens + q,
          wheeling: st.wheeling + q * 2.6,
          lkr: st.lkr + q * (34 + Math.random() * 8),
        }));
      }
      if (idRef.current % 9 === 0) {
        pushLog({
          tag: "LEDGER",
          msg: `mint ${24 + Math.round(Math.random() * 60)} eToken → verified PV injection · 4 legs balanced`,
          tone: "amp",
        });
      }
    };

    step();
    const id = window.setInterval(step, 850);
    return () => window.clearInterval(id);
  }, [islanded]);

  const genNow = series.gen[series.gen.length - 1];
  const loadNow = series.load[series.load.length - 1];
  const netNow = series.net[series.net.length - 1];

  return (
    <section id="console" className="relative pt-24 md:pt-28 pb-10">
      <div className="max-w-[1400px] mx-auto px-4 md:px-8">
        {/* masthead + console */}
        <div className="grid lg:grid-cols-[1.05fr_1fr] gap-10 lg:gap-14 items-start">
          <Reveal>
            <div className="font-mono text-[10.5px] tracking-[0.32em] uppercase text-mute mb-5">
              Engineering blueprint · build spec v0.9.3 · Western Province pilot
            </div>
            <h1 className="font-display font-bold uppercase leading-[0.98] tracking-tight text-fog text-[2.6rem] sm:text-5xl xl:text-[3.6rem]">
              The distribution grid,
              <br />
              re-wired as a{" "}
              <span className="relative inline-block text-volt">
                marketplace
                <svg className="absolute -bottom-1.5 left-0 w-full" height="6" viewBox="0 0 200 6" preserveAspectRatio="none">
                  <path d="M0 4 L200 2" stroke="#ffb224" strokeWidth="2" opacity="0.6" />
                </svg>
              </span>
              .
            </h1>
            <p className="mt-6 text-[15px] leading-relaxed text-dim max-w-xl">
              VoltShare clears excess rooftop solar between neighbouring industrial estates during peak
              tariff hours. Smart meters stream 15-minute reads over MQTT; a banded double auction
              matches prosumers to buyers on the same feeder; every kilowatt-hour settles as an
              escrowed <span className="text-fog">eToken</span> on a double-entry ledger — with wheeling
              fees accrued to CEB/LECO on each print.
            </p>
            <div className="mt-7 flex flex-wrap gap-2">
              <Chip tone="volt">1 eToken = 1 kWh</Chip>
              <Chip tone="amp">MQTT 5 · TLS 1.3 · mTLS</Chip>
              <Chip tone="phase">15-min settlement</Chip>
              <Chip>Floor LKR 25.00 · Ceiling LKR 64.60</Chip>
              <Chip>TimescaleDB + PostgreSQL 16</Chip>
            </div>

            {/* deliverables index */}
            <div className="mt-10 border-t border-line">
              {[
                ["01", "System architecture & data flow", "Meter → broker → matcher → ledger → client", "#architecture"],
                ["02", "Database & time-series schema", "meters · energy_reads · orders · ledger · balances", "#schema"],
                ["03", "Matching & pricing engine", "Banded double auction with feeder-affinity routing", "#matching"],
                ["04", "IoT telemetry parser", "33-byte frame codec, CRC-16, anomaly validator", "#telemetry"],
                ["05", "Regulatory & edge-case strategy", "Grid failure, wheeling math, dispute resolution", "#regulatory"],
              ].map(([n, t, d, href], i) => (
                <Reveal key={n} delay={i * 70}>
                  <a
                    href={href}
                    className="group flex items-baseline gap-4 md:gap-6 py-3.5 border-b border-line-soft hover:border-volt/60 hover:bg-volt/[0.03] transition-all px-2 -mx-2"
                  >
                    <span className="font-mono text-xs text-volt w-7 shrink-0">{n}</span>
                    <span className="font-display font-semibold text-fog text-[15px] md:text-base group-hover:translate-x-1 transition-transform">
                      {t}
                    </span>
                    <span className="hidden md:block font-mono text-[11px] text-mute truncate">{d}</span>
                    <span className="ml-auto font-mono text-[10px] text-mute group-hover:text-volt transition-colors shrink-0">
                      OPEN ↓
                    </span>
                  </a>
                </Reveal>
              ))}
            </div>
          </Reveal>

          {/* live console panel */}
          <Reveal delay={120}>
            <div className="panel panel-ticks p-4 md:p-5 relative overflow-hidden">
              <div className="pointer-events-none absolute inset-x-0 top-0 h-10 bg-gradient-to-b from-volt/[0.06] to-transparent scanline" />
              <div className="flex items-center gap-3 mb-3">
                <Led tone={islanded ? "volt" : "amp"} blink />
                <span className="font-mono text-[10.5px] tracking-[0.25em] uppercase text-dim">
                  Live feeder telemetry — TRF-KAT-04 / BIY-02 / EKL-01
                </span>
                <span className="ml-auto font-mono text-[10px] text-mute">QoS 1 · 850 ms</span>
              </div>

              {islanded && (
                <div className="mb-3 border border-volt/60 bg-volt/10 px-3 py-2 font-mono text-[11px] text-volt tracking-wider tape-in">
                  ⚠ MAINS FAILURE — ISLAND MODE · LOAD-SHED TIER 1 (−38%) · MATCHER PAUSED · FREQ HOLD ACTIVE
                </div>
              )}

              <LiveChart series={series} />

              <div className="grid grid-cols-3 gap-2 mt-1">
                {[
                  ["PV GENERATION", genNow, "kW", "text-volt"],
                  ["FACILITY LOAD", loadNow, "kW", "text-phase"],
                  ["NET EXPORT", netNow, "kW", "text-amp"],
                ].map(([label, val, unit, color]) => (
                  <div key={label as string} className="border border-line-soft bg-ink-950/50 px-3 py-2.5">
                    <div className="font-mono text-[9px] tracking-[0.2em] text-mute">{label}</div>
                    <div className={`font-display font-bold text-xl md:text-2xl tabular-nums ${color}`}>
                      {fmtNum(val as number)}
                      <span className="text-[11px] font-mono text-mute ml-1">{unit}</span>
                    </div>
                  </div>
                ))}
              </div>

              {/* event log */}
              <div className="mt-4 border-t border-line pt-3">
                <div className="font-mono text-[9.5px] tracking-[0.25em] text-mute uppercase mb-2">
                  Ingest event log — vshare/west/meters/+/reads
                </div>
                <div className="h-44 overflow-hidden space-y-1 font-mono text-[10.5px] leading-[1.5]">
                  {log.map((e) => (
                    <div key={e.id} className="tape-in flex gap-2 whitespace-nowrap">
                      <span className="text-mute shrink-0">{e.t}</span>
                      <span
                        className={`shrink-0 w-16 ${
                          { amp: "text-amp", volt: "text-volt", alarm: "text-alarm", phase: "text-phase", dim: "text-dim" }[e.tone]
                        }`}
                      >
                        [{e.tag}]
                      </span>
                      <span className="text-dim truncate">{e.msg}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </Reveal>
        </div>

        {/* meter fleet strip */}
        <div className="mt-8 grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {FLEET.map((m, i) => {
            const live = meters[m.eid];
            const bad = live && !live.accepted;
            return (
              <Reveal key={m.eid} delay={i * 80}>
                <div className={`panel p-4 transition-colors ${bad ? "border-alarm/50" : "hover:border-volt/40"}`}>
                  <div className="flex items-center gap-2">
                    <Led tone={bad ? "alarm" : m.kind === "prosumer" ? "volt" : "amp"} blink={!!bad} />
                    <span className="font-mono text-xs text-fog">{m.eid}</span>
                    <span
                      className={`ml-auto font-mono text-[9px] tracking-widest px-1.5 py-0.5 border ${
                        m.kind === "prosumer" ? "border-volt/50 text-volt" : "border-phase/50 text-phase"
                      }`}
                    >
                      {m.kind === "prosumer" ? "PROSUMER" : "CONSUMER"}
                    </span>
                  </div>
                  <div className="mt-2 text-[13px] text-dim truncate">{m.owner}</div>
                  <div className="mt-3 flex items-end justify-between">
                    <div>
                      <div className="font-display font-bold text-2xl text-fog tabular-nums">
                        {live ? live.kw.toFixed(1) : "—"}
                        <span className="font-mono text-[10px] text-mute ml-1">kW</span>
                      </div>
                      <div className="font-mono text-[10px] text-mute">
                        Σ {live ? fmtNum(live.kwhCum / 1000, 2) : "—"} MWh
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-[9.5px] text-mute">{m.transformer}</div>
                      <div className="font-mono text-[9.5px] text-mute">{m.feeder}</div>
                      {bad && live && (
                        <div className="font-mono text-[9px] text-alarm mt-1">{live.flags[0]}</div>
                      )}
                    </div>
                  </div>
                </div>
              </Reveal>
            );
          })}
        </div>

        {/* settlement strip */}
        <Reveal delay={100}>
          <div className="mt-8 panel grid grid-cols-2 lg:grid-cols-4 divide-x divide-line-soft">
            {[
              ["CLEARED THIS WINDOW", fmtNum(settle.kwh), "kWh", "text-fog"],
              ["eTOKENS MINTED", fmtNum(settle.tokens), "1:1 kWh", "text-volt"],
              ["WHEELING → CEB/LECO", fmtNum(settle.wheeling), "LKR", "text-phase"],
              ["NOTIONAL SETTLED", fmtNum(settle.lkr), "LKR gross", "text-amp"],
            ].map(([label, val, unit, color]) => (
              <div key={label} className="px-5 py-4">
                <div className="font-mono text-[9.5px] tracking-[0.22em] text-mute uppercase">{label}</div>
                <div className={`font-display font-bold text-2xl md:text-[1.7rem] tabular-nums ${color} mt-1`}>
                  {val} <span className="font-mono text-[10px] text-mute">{unit}</span>
                </div>
              </div>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
