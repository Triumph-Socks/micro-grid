import { useEffect, useRef, useState } from "react";
import matchingSource from "../lib/matching.ts?raw";
import telemetrySource from "../lib/telemetry.ts?raw";
import {
  PeakAuctionEngine,
  TARIFF,
  defaultConfig,
  type GridNode,
  type Side,
} from "../lib/matching";
import { MeterSimulator, type AnomalyCode, type SimTick } from "../lib/telemetry";
import { Code } from "../lib/highlight";
import { CodeBlock, Led, Reveal, SectionHead, fmtNum, fmtLkr } from "./ui";

/* ================================================================
   03 — MATCHING ENGINE
================================================================ */

interface SeedSpec {
  side: Side;
  account: string;
  node: GridNode;
  qtyKwh: number;
  limitPrice: number;
}

const SEED: SeedSpec[] = [
  { side: "SELL", account: "Suncrest Textiles", node: { transformer: "TRF-KAT-04", feeder: "FDR-KAT-11" }, qtyKwh: 400, limitPrice: 28.0 },
  { side: "SELL", account: "Highland Tea Estate", node: { transformer: "TRF-KAT-04", feeder: "FDR-KAT-11" }, qtyKwh: 180, limitPrice: 27.25 },
  { side: "SELL", account: "GreenRoof Logistics", node: { transformer: "TRF-BIY-02", feeder: "FDR-BIY-03" }, qtyKwh: 300, limitPrice: 29.75 },
  { side: "SELL", account: "Suncrest Textiles", node: { transformer: "TRF-KAT-04", feeder: "FDR-KAT-11" }, qtyKwh: 220, limitPrice: 31.5 },
  { side: "SELL", account: "EcoPark Cold Stores", node: { transformer: "TRF-EKL-01", feeder: "FDR-EKL-07" }, qtyKwh: 160, limitPrice: 30.5 },
  { side: "SELL", account: "GreenRoof Logistics", node: { transformer: "TRF-BIY-02", feeder: "FDR-BIY-03" }, qtyKwh: 140, limitPrice: 33.0 },
  { side: "BUY", account: "ColdChain Warehouse №2", node: { transformer: "TRF-BIY-02", feeder: "FDR-BIY-03" }, qtyKwh: 350, limitPrice: 47.5 },
  { side: "BUY", account: "Lanka Weld Works", node: { transformer: "TRF-EKL-01", feeder: "FDR-EKL-07" }, qtyKwh: 240, limitPrice: 42.0 },
  { side: "BUY", account: "Textile Unit №9", node: { transformer: "TRF-KAT-04", feeder: "FDR-KAT-11" }, qtyKwh: 200, limitPrice: 38.0 },
  { side: "BUY", account: "PrintHouse Lanka", node: { transformer: "TRF-BIY-02", feeder: "FDR-BIY-03" }, qtyKwh: 150, limitPrice: 34.5 },
  { side: "BUY", account: "IceFactory Express", node: { transformer: "TRF-EKL-01", feeder: "FDR-EKL-07" }, qtyKwh: 220, limitPrice: 45.0 },
];

const FEEDERS: { feeder: string; transformer: string }[] = [
  { feeder: "FDR-KAT-11", transformer: "TRF-KAT-04" },
  { feeder: "FDR-BIY-03", transformer: "TRF-BIY-02" },
  { feeder: "FDR-EKL-07", transformer: "TRF-EKL-01" },
];

const CLEARING_STEPS: [string, string][] = [
  ["Band admission", "Every order is checked against the regulatory band before touching the book — sells under the LKR 25.00 feed-in floor and buys over the LKR 64.60 ceiling are rejected at the API gate."],
  ["Affinity ranking", "Contra-side candidates sort by electrical distance first (same transformer → same feeder → cross-feeder), then price, then queue time. Kilowatt-hours stay local."],
  ["Maker-price print", "Trades print at the resting order's limit — the passive side sets price — hard-clamped into [floor, ceiling] so no print can ever violate the band."],
  ["Wheeling accrual", "Each print carries its hop-class wheeling fee, split 50/50 between the parties and accrued to the CEB/LECO liability account in the same transaction."],
  ["Escrow legs", "Match → 4 balanced ledger legs: seller's eTokens move to escrow, buyer's LKR is encumbered. Consumption verification in the next 15-min read releases both."],
];

function MatchingPlayground() {
  const engineRef = useRef<PeakAuctionEngine | null>(null);
  const timers = useRef<number[]>([]);
  const [, bump] = useState(0);
  const [running, setRunning] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const [side, setSide] = useState<Side>("BUY");
  const [feederIdx, setFeederIdx] = useState(0);
  const [qty, setQty] = useState(250);
  const [price, setPrice] = useState(40);

  const engine = () => {
    if (!engineRef.current) engineRef.current = new PeakAuctionEngine(defaultConfig());
    return engineRef.current;
  };

  const runAuction = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    engineRef.current = new PeakAuctionEngine(defaultConfig());
    setRunning(true);
    setFeedback(null);
    SEED.forEach((spec, i) => {
      timers.current.push(
        window.setTimeout(() => {
          engineRef.current!.submit(spec);
          bump((v) => v + 1);
          if (i === SEED.length - 1) setRunning(false);
        }, 200 * (i + 1))
      );
    });
  };

  useEffect(() => {
    runAuction();
    return () => timers.current.forEach((t) => window.clearTimeout(t));
  }, []);

  const submitYours = () => {
    const node = FEEDERS[feederIdx];
    const res = engine().submit({
      side,
      account: "YOUR FACILITY",
      node: { transformer: node.transformer, feeder: node.feeder },
      qtyKwh: qty,
      limitPrice: price,
    });
    if (!res.accepted) {
      setFeedback({ ok: false, msg: res.reason ?? "rejected" });
    } else if (res.trades.length > 0) {
      const kwh = res.trades.reduce((s, t) => s + t.qtyKwh, 0);
      const avg = res.trades.reduce((s, t) => s + t.strikePrice * t.qtyKwh, 0) / kwh;
      setFeedback({
        ok: true,
        msg: `MATCHED — ${res.trades.length} print${res.trades.length > 1 ? "s" : ""} · ${fmtNum(kwh)} kWh @ avg ${fmtLkr(avg)} · wheeling ${fmtLkr(res.trades.reduce((s, t) => s + t.wheelingTotal, 0))}`,
      });
    } else {
      setFeedback({ ok: true, msg: "RESTING ON BOOK — no contra-side crosses your limit right now" });
    }
    bump((v) => v + 1);
  };

  const e = engine();
  const stats = e.stats();
  const asks = [...e.asks].sort((a, b) => a.limitPrice - b.limitPrice);
  const bids = [...e.bids].sort((a, b) => b.limitPrice - a.limitPrice);
  const maxQty = Math.max(1, ...e.asks.map((o) => o.remainingKwh), ...e.bids.map((o) => o.remainingKwh));
  const tape = [...e.trades].reverse().slice(0, 8);
  const cfg = e.cfg;

  return (
    <div className="grid xl:grid-cols-[1fr_360px] gap-5">
      {/* book + tape */}
      <div className="panel panel-ticks p-4 md:p-5">
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <Led tone={running ? "volt" : "amp"} blink={running} />
          <span className="font-mono text-[10.5px] tracking-[0.25em] uppercase text-dim">
            {cfg.window} · band {fmtLkr(cfg.floorPrice)} – {fmtLkr(cfg.ceilingPrice)}
          </span>
          <button
            onClick={runAuction}
            className="ml-auto font-mono text-[10px] tracking-widest uppercase px-3 py-1.5 border border-volt/60 text-volt hover:bg-volt/10 transition-colors"
          >
            ⟳ RE-RUN AUCTION
          </button>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <div className="font-mono text-[9.5px] tracking-[0.22em] text-volt uppercase mb-2">
              Offers · SELL ({asks.length})
            </div>
            <div className="space-y-1 min-h-[150px]">
              {asks.length === 0 && <div className="font-mono text-[11px] text-mute">— book fully cleared —</div>}
              {asks.map((o) => (
                <div key={o.id} className="relative border border-line-soft bg-ink-950/50 px-2.5 py-1.5 overflow-hidden">
                  <div className="absolute inset-y-0 left-0 bg-volt/10" style={{ width: `${(o.remainingKwh / maxQty) * 100}%` }} />
                  <div className="relative flex items-baseline gap-2 font-mono text-[11px]">
                    <span className={`truncate ${o.account === "YOUR FACILITY" ? "text-volt" : "text-dim"}`}>{o.account}</span>
                    <span className="text-mute text-[9.5px]">{o.node.feeder.slice(4)}</span>
                    <span className="ml-auto text-fog tabular-nums">{fmtNum(o.remainingKwh)} kWh</span>
                    <span className="text-volt tabular-nums w-14 text-right">{o.limitPrice.toFixed(2)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div>
            <div className="font-mono text-[9.5px] tracking-[0.22em] text-amp uppercase mb-2">
              Bids · BUY ({bids.length})
            </div>
            <div className="space-y-1 min-h-[150px]">
              {bids.length === 0 && <div className="font-mono text-[11px] text-mute">— book fully cleared —</div>}
              {bids.map((o) => (
                <div key={o.id} className="relative border border-line-soft bg-ink-950/50 px-2.5 py-1.5 overflow-hidden">
                  <div className="absolute inset-y-0 left-0 bg-amp/10" style={{ width: `${(o.remainingKwh / maxQty) * 100}%` }} />
                  <div className="relative flex items-baseline gap-2 font-mono text-[11px]">
                    <span className={`truncate ${o.account === "YOUR FACILITY" ? "text-amp" : "text-dim"}`}>{o.account}</span>
                    <span className="text-mute text-[9.5px]">{o.node.feeder.slice(4)}</span>
                    <span className="ml-auto text-fog tabular-nums">{fmtNum(o.remainingKwh)} kWh</span>
                    <span className="text-amp tabular-nums w-14 text-right">{o.limitPrice.toFixed(2)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-line-soft border border-line-soft mt-4">
          {[
            ["CLEARED", `${fmtNum(stats.clearedKwh)} kWh`, "text-fog"],
            ["VWAP", fmtLkr(stats.vwap), "text-volt"],
            ["WHEELING → UTILITY", fmtLkr(stats.wheelingToUtility), "text-phase"],
            ["BUYER SAVING / kWh", fmtLkr(stats.buyerSavingPerKwh), "text-amp"],
          ].map(([l, v, c]) => (
            <div key={l} className="bg-ink-900/90 px-3.5 py-2.5">
              <div className="font-mono text-[8.5px] tracking-[0.18em] text-mute">{l}</div>
              <div className={`font-display font-bold text-lg tabular-nums ${c}`}>{v}</div>
            </div>
          ))}
        </div>

        {/* tape */}
        <div className="mt-4 border-t border-line pt-3">
          <div className="font-mono text-[9.5px] tracking-[0.22em] text-mute uppercase mb-2">
            Trade tape — {e.trades.length} prints this window
          </div>
          <div className="space-y-1">
            {tape.length === 0 && <div className="font-mono text-[11px] text-mute">awaiting first print…</div>}
            {tape.map((t) => (
              <div key={t.id} className="tape-in flex flex-wrap items-baseline gap-x-3 gap-y-0.5 font-mono text-[10.5px] text-dim border border-line-soft bg-ink-950/40 px-2.5 py-1.5">
                <span className="text-mute">{t.id}</span>
                <span className="text-fog tabular-nums">{fmtNum(t.qtyKwh)} kWh</span>
                <span className="text-volt tabular-nums">@ {t.strikePrice.toFixed(2)}</span>
                <span
                  className={`text-[9px] px-1.5 border ${
                    t.hop === "same-transformer" ? "border-amp/50 text-amp" : t.hop === "same-feeder" ? "border-phase/50 text-phase" : "border-alarm/50 text-alarm"
                  }`}
                >
                  {t.hop.toUpperCase()} · +{t.wheelingPerKwh.toFixed(2)}
                </span>
                <span className="truncate">
                  <span className="text-amp">{t.buyer}</span> <span className="text-mute">←</span> <span className="text-volt">{t.seller}</span>
                </span>
                <span className="ml-auto text-mute hidden md:inline">net seller {fmtLkr(t.sellerNetTotal, 0)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* order entry */}
      <div className="panel p-4 md:p-5 h-fit">
        <div className="font-display font-semibold text-fog text-base mb-4">Inject an order</div>

        <div className="grid grid-cols-2 gap-2 mb-4">
          {(["BUY", "SELL"] as Side[]).map((s) => (
            <button
              key={s}
              onClick={() => setSide(s)}
              className={`font-mono text-[11px] tracking-widest py-2 border transition-all ${
                side === s
                  ? s === "BUY"
                    ? "border-amp text-amp bg-amp/10"
                    : "border-volt text-volt bg-volt/10"
                  : "border-line text-mute hover:text-dim"
              }`}
            >
              {s === "BUY" ? "▼ BUY kWh" : "▲ SELL kWh"}
            </button>
          ))}
        </div>

        <div className="font-mono text-[9.5px] tracking-[0.2em] text-mute uppercase mb-2">Grid node</div>
        <div className="space-y-1.5 mb-4">
          {FEEDERS.map((f, i) => (
            <button
              key={f.feeder}
              onClick={() => setFeederIdx(i)}
              className={`w-full text-left font-mono text-[11px] px-2.5 py-2 border flex justify-between transition-all ${
                feederIdx === i ? "border-volt/70 text-fog bg-volt/[0.06]" : "border-line-soft text-mute hover:text-dim"
              }`}
            >
              <span>{f.feeder}</span>
              <span className="text-mute">{f.transformer}</span>
            </button>
          ))}
        </div>

        <div className="font-mono text-[9.5px] tracking-[0.2em] text-mute uppercase mb-1 flex justify-between">
          <span>Quantity</span>
          <span className="text-fog">{fmtNum(qty)} kWh</span>
        </div>
        <input type="range" min={50} max={600} step={10} value={qty} onChange={(ev) => setQty(Number(ev.target.value))} className="w-full mb-4" />

        <div className="font-mono text-[9.5px] tracking-[0.2em] text-mute uppercase mb-1 flex justify-between">
          <span>Limit price <span className="normal-case">(band 25.00–64.60)</span></span>
          <span className="text-fog">{price.toFixed(2)} LKR</span>
        </div>
        <input type="range" min={20} max={70} step={0.25} value={price} onChange={(ev) => setPrice(Number(ev.target.value))} className="w-full mb-1" />
        <div className="flex justify-between font-mono text-[9px] text-mute mb-4">
          <span>20 · below floor → reject</span>
          <span>70 · above ceil → reject</span>
        </div>

        <button
          onClick={submitYours}
          className="w-full font-display font-bold tracking-widest text-sm uppercase py-2.5 bg-volt text-ink-950 hover:bg-volt-deep transition-colors"
        >
          ⚡ Submit to matcher
        </button>

        {feedback && (
          <div
            className={`tape-in mt-3 border px-3 py-2.5 font-mono text-[10.5px] leading-relaxed ${
              feedback.ok ? "border-amp/50 text-amp bg-amp/[0.05]" : "border-alarm/50 text-alarm bg-alarm/[0.05]"
            }`}
          >
            {feedback.ok ? "✓ " : "✗ "}
            {feedback.msg}
          </div>
        )}

        <div className="mt-5 border-t border-line pt-4">
          <div className="font-mono text-[9.5px] tracking-[0.22em] text-mute uppercase mb-2">Wheeling tariff (to CEB/LECO)</div>
          {Object.entries(cfg.wheelingPerKwh).map(([hop, fee]) => (
            <div key={hop} className="flex justify-between font-mono text-[11px] text-dim py-1 border-b border-line-soft last:border-0">
              <span>{hop}</span>
              <span className="text-phase">{fee.toFixed(2)} LKR/kWh</span>
            </div>
          ))}
          <p className="mt-3 text-[11.5px] leading-relaxed text-mute">
            Try a SELL at 22.00 or a BUY at 68.00 — the engine refuses to violate the feed-in floor or the
            peak-tariff ceiling, exactly like production.
          </p>
        </div>
      </div>
    </div>
  );
}

export function MatchingSection() {
  return (
    <section id="matching" className="py-16 md:py-24 border-t border-line-soft">
      <div className="max-w-[1400px] mx-auto px-4 md:px-8">
        <SectionHead
          index="03"
          kicker="Deliverable three"
          title="P2P matching & dynamic pricing engine"
          lede={
            <>
              A continuous double auction, constrained like a regulated market. The band is the contract:
              sellers never clear below the net-metering feed-in credit (<span className="text-volt">floor {fmtLkr(TARIFF.feedInCredit)}</span>),
              buyers never pay above the industrial peak tariff minus a 5% discount (<span className="text-amp">ceiling {fmtLkr(TARIFF.peakIndustrial * (1 - TARIFF.buyerDiscount))}</span>).
              Location-aware routing ranks contra-orders by electrical distance so trades wheel over the
              shortest possible section of the utility's network — and pay the smallest wheeling fee.
            </>
          }
        />

        <div className="grid lg:grid-cols-[1fr_380px] gap-5 mt-10">
          <Reveal>
            <CodeBlock file="src/lib/matching.ts" lang="ts" code={matchingSource} live maxH="max-h-[620px]" />
          </Reveal>
          <Reveal delay={100}>
            <div className="panel p-5 h-fit">
              <div className="font-display font-semibold text-fog text-base mb-4">Clearing cycle — per order</div>
              <div className="space-y-4">
                {CLEARING_STEPS.map(([t, d], i) => (
                  <div key={t} className="flex gap-3.5">
                    <div className="font-display font-bold text-volt text-lg leading-none w-6 shrink-0">{i + 1}</div>
                    <div>
                      <div className="font-mono text-[11px] tracking-widest uppercase text-fog">{t}</div>
                      <p className="text-[12.5px] leading-relaxed text-dim mt-1">{d}</p>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-5 border-t border-line pt-4 font-mono text-[11px] text-mute leading-relaxed">
                strike = clamp(resting.limit, floor, ceiling)
                <br />
                hop = same-transformer → same-feeder → cross-feeder
                <br />
                wheeling split 50 / 50 · accrued per print
              </div>
            </div>
          </Reveal>
        </div>

        <Reveal delay={80}>
          <div className="mt-6">
            <div className="flex items-center gap-3 mb-3">
              <span className="font-mono text-[10.5px] tracking-[0.25em] uppercase text-mute">
                Fig. 3.1 — live order book · the panel below runs <span className="text-volt">matching.ts</span> in your browser
              </span>
            </div>
            <MatchingPlayground />
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ================================================================
   04 — TELEMETRY PARSER
================================================================ */

const CHECKS: { label: string; bad: AnomalyCode[] }[] = [
  { label: "CRC-16 MODBUS", bad: ["CRC_FAIL"] },
  { label: "15-MIN ALIGN", bad: ["INTERVAL_GAP"] },
  { label: "P ≈ V·I·PF", bad: ["POWER_MISMATCH"] },
  { label: "ΣkWh MONOTONIC", bad: ["ENERGY_NON_MONOTONIC"] },
  { label: "50 Hz BAND", bad: ["FREQ_TRIP", "FREQ_EXCURSION"] },
  { label: "FLOW DIRECTION", bad: ["REVERSE_CURRENT", "TAMPER_BIT", "PF_OUT_OF_BAND"] },
];

function TelemetrySim() {
  const simRef = useRef<MeterSimulator | null>(null);
  if (!simRef.current) simRef.current = new MeterSimulator();
  const [tick, setTick] = useState<SimTick | null>(null);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    setTick(simRef.current!.tick(false));
    const id = window.setInterval(() => setTick(simRef.current!.tick(false)), 1500);
    return () => window.clearInterval(id);
  }, [paused]);

  const f = tick?.frame;
  const parsed = f
    ? JSON.stringify(
        {
          eid: f.eid,
          epoch: f.epoch,
          interval_end: new Date(f.epoch * 1000).toISOString(),
          voltage_v: f.voltage,
          current_a: +f.current.toFixed(2),
          active_power_kw: +(f.activePowerW / 1000).toFixed(3),
          energy_kwh_cum: f.energyKwhX100 / 100,
          power_factor: f.powerFactor,
          frequency_hz: f.frequency,
          tamper_flags: f.flags,
          crc_ok: f.crcOk,
          read_hash: tick!.validation.readHash,
        },
        null,
        2
      )
    : "{}";

  return (
    <div className="panel panel-ticks p-4 md:p-5">
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <Led tone={tick?.validation.accepted ? "amp" : "alarm"} blink={!tick?.validation.accepted} />
        <span className="font-mono text-[10.5px] tracking-[0.25em] uppercase text-dim">
          Fig. 4.1 — frame ingest · decode · validate (1.5 s cadence)
        </span>
        <button
          onClick={() => setPaused((p) => !p)}
          className="ml-auto font-mono text-[10px] tracking-widest uppercase px-3 py-1.5 border border-line text-dim hover:border-volt hover:text-volt transition-colors"
        >
          {paused ? "▶ RESUME" : "❚❚ HOLD"}
        </button>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <div>
          <div className="font-mono text-[9.5px] tracking-[0.22em] text-mute uppercase mb-2">
            Raw frame · 33 bytes · vshare/west/meters/{f?.eid ?? "—"}/reads
          </div>
          <div className="border border-line-soft bg-ink-950/70 p-3 font-mono text-[10.5px] leading-[1.9] text-volt/90 break-all min-h-[88px]">
            {tick?.hex}
          </div>

          <div className="font-mono text-[9.5px] tracking-[0.22em] text-mute uppercase mt-4 mb-2">
            Validator gates
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {CHECKS.map((c) => {
              const bad = tick ? tick.validation.flags.some((fl) => c.bad.includes(fl)) : false;
              return (
                <div
                  key={c.label}
                  className={`flex items-center gap-2 border px-2.5 py-2 font-mono text-[10px] tracking-wider transition-colors ${
                    bad ? "border-alarm/60 text-alarm bg-alarm/[0.06]" : "border-line-soft text-dim"
                  }`}
                >
                  <Led tone={bad ? "alarm" : "amp"} blink={bad} />
                  {c.label}
                  <span className="ml-auto">{bad ? "FAIL" : "PASS"}</span>
                </div>
              );
            })}
          </div>

          {tick && tick.validation.flags.length > 0 && (
            <div className="tape-in mt-3 border border-alarm/50 bg-alarm/[0.06] px-3 py-2 font-mono text-[10.5px] text-alarm">
              ⚠ {tick.validation.flags.join(" · ")} — frame quarantined; meter tamper_flags bitmask raised; escrow releases for {tick.profile.eid} held until reference-meter reconciliation.
            </div>
          )}
        </div>

        <div>
          <div className="font-mono text-[9.5px] tracking-[0.22em] text-mute uppercase mb-2">
            Parsed read · written to energy_reads on accept
          </div>
          <div className="border border-line-soft bg-ink-950/70 max-h-[340px] overflow-y-auto">
            <Code code={parsed} lang="json" />
          </div>
          <p className="mt-3 text-[11.5px] leading-relaxed text-mute">
            The simulator injects a fault roughly every sixth frame — reverse current, PF collapse, register
            rewind — so every validator gate is provably live. Accepted reads chain{" "}
            <span className="font-mono text-dim">read_hash → prev_hash</span> into the per-meter evidence chain
            used for net-metering disputes (§05).
          </p>
        </div>
      </div>
    </div>
  );
}

export function TelemetrySection() {
  return (
    <section id="telemetry" className="py-16 md:py-24 border-t border-line-soft">
      <div className="max-w-[1400px] mx-auto px-4 md:px-8">
        <SectionHead
          index="04"
          kicker="Deliverable four"
          title="IoT telemetry parser & validation engine"
          lede={
            <>
              One codec, both directions. Meters publish a compact <span className="text-fog">33-byte binary frame</span> —
              magic, EID, epoch, V/I/P/ΣkWh/PF/Hz, tamper bits, Modbus CRC-16. The ingest worker decodes, verifies
              the checksum, runs six plausibility gates, then hash-chains the accepted read into{" "}
              <code className="font-mono text-[13px] text-fog">energy_reads</code>. Quarantined frames never touch the
              settlement rollups, but they are retained as forensic evidence.
            </>
          }
        />

        <div className="mt-10">
          <Reveal>
            <CodeBlock file="src/lib/telemetry.ts" lang="ts" code={telemetrySource} live maxH="max-h-[560px]" />
          </Reveal>
        </div>

        <Reveal delay={100}>
          <div className="mt-6">
            <TelemetrySim />
          </div>
        </Reveal>

        <Reveal delay={60}>
          <div className="grid md:grid-cols-3 gap-px bg-line-soft border border-line-soft mt-6">
            {[
              ["Decode", "Length + magic check, CRC-16 verified before a single field is trusted. Bad frames are dropped at the broker hook with an alert to ops."],
              ["Validate", "Six gates: interval alignment, voltage band, PF band, P≈V·I·PF agreement, ΣkWh monotonicity, flow direction per meter class. Frequency gates double as island-detection signal."],
              ["Register", "Accepted reads append with read_hash chained to the meter's previous hash — a rewind or splice attempt breaks the chain and trips the insert trigger."],
            ].map(([t, d], i) => (
              <div key={t} className="bg-ink-900/80 p-5">
                <div className="font-display font-semibold text-fog flex items-center gap-2.5">
                  <span className="text-volt font-mono text-xs">S{i + 1}</span> {t}
                </div>
                <p className="mt-2 text-[13px] leading-relaxed text-dim">{d}</p>
              </div>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
