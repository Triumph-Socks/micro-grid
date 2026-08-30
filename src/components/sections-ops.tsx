import { useState } from "react";
import { Chip, Led, Reveal, SectionHead, fmtLkr, fmtNum } from "./ui";

/* ================================================================
   05 — REGULATORY & EDGE CASES
================================================================ */

function StateMachine({ islanded }: { islanded: boolean }) {
  const S = ({
    x, y, w, h, title, lines, tone = "#263630", hot = false,
  }: {
    x: number; y: number; w: number; h: number; title: string; lines: string[]; tone?: string; hot?: boolean;
  }) => (
    <g>
      <rect
        x={x} y={y} width={w} height={h}
        fill={hot ? "rgba(255,178,36,0.10)" : "rgba(20,28,26,0.85)"}
        stroke={hot ? "#ffb224" : tone} strokeWidth={hot ? 1.8 : 1.2}
      />
      <text x={x + 11} y={y + 19} fontFamily="Chakra Petch" fontWeight="700" fontSize="10.5" fill={hot ? "#ffb224" : "#e7f0ea"} letterSpacing="0.5">
        {title}
      </text>
      {lines.map((l, i) => (
        <text key={i} x={x + 11} y={y + 35 + i * 13} fontFamily="IBM Plex Mono" fontSize="8.5" fill="#9fb4a9">
          {l}
        </text>
      ))}
    </g>
  );

  return (
    <svg viewBox="0 0 1040 330" className="w-full h-auto select-none">
      <defs>
        <marker id="arr2" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
          <path d="M0 0 L8 4 L0 8 z" fill="#9fb4a9" />
        </marker>
      </defs>

      <S x={24} y={92} w={148} h={74} tone="#2c6b52" hot={!islanded} title="GRID-TIED" lines={["synchronised · 50.00 Hz", "matcher OPEN · QoS 1"]} />
      <S x={232} y={92} w={152} h={74} tone="#8a6420" title="ISLAND DETECT" lines={["f/v excursion > 200 ms", "SCADA mode signal"]} />
      <S x={444} y={92} w={152} h={74} tone="#8a6420" hot={islanded} title="LOAD-SHED T1" lines={["−30% non-critical", "cmd/shed downlink"]} />
      <S x={656} y={92} w={152} h={74} tone="#3f5a74" hot={islanded} title="FREQ HOLD" lines={["inverter droop control", "PV curtail to load"]} />
      <S x={868} y={92} w={148} h={74} tone="#2c6b52" title="RESYNC" lines={["synchro-check", "±0.2 Hz · ±10°"]} />

      {/* market branch */}
      <S x={232} y={226} w={182} h={74} tone="#5a3f3f" title="ESCROW FREEZE" lines={["active window? freeze book", "orders → EXPIRED(GRID_ISLAND)"]} />
      <S x={474} y={226} w={196} h={74} tone="#2c6b52" title="PARTIAL SETTLEMENT" lines={["verified intervals settle", "unverified → REVERSED"]} />

      <path d="M172 129 H 232" stroke="#9fb4a9" strokeWidth="1.3" className="flowline" markerEnd="url(#arr2)" fill="none" />
      <path d="M384 129 H 444" stroke="#9fb4a9" strokeWidth="1.3" className="flowline" markerEnd="url(#arr2)" fill="none" />
      <path d="M596 129 H 656" stroke="#9fb4a9" strokeWidth="1.3" className="flowline" markerEnd="url(#arr2)" fill="none" />
      <path d="M808 129 H 868" stroke="#9fb4a9" strokeWidth="1.3" className="flowline" markerEnd="url(#arr2)" fill="none" />
      <path d="M942 92 C 942 30 98 30 98 92" stroke="#3de3a4" strokeWidth="1.3" className="flowline-slow" markerEnd="url(#arr2)" fill="none" />
      <text x="520" y="24" textAnchor="middle" fontFamily="IBM Plex Mono" fontSize="8.5" fill="#3de3a4">
        mains restored · window re-opens next interval
      </text>

      <path d="M308 166 V 226" stroke="#ff5d5d" strokeWidth="1.2" className="flowline-slow" markerEnd="url(#arr2)" fill="none" />
      <text x="318" y="200" fontFamily="IBM Plex Mono" fontSize="8.5" fill="#ff5d5d">trade window active</text>
      <path d="M414 263 H 474" stroke="#9fb4a9" strokeWidth="1.2" className="flowline" markerEnd="url(#arr2)" fill="none" />

      <text x="24" y="320" fontFamily="IBM Plex Mono" fontSize="9" fill="#64796e">
        TIER 2 −55% · TIER 3 critical-only · wheeling accrues only on kWh physically delivered
      </text>
    </svg>
  );
}

const FAILURE_PROTOCOL: [string, string][] = [
  ["Detect", "SCADA reports frequency/voltage excursion sustained > 200 ms — or a storm of meter LWTs arrives on the broker. Island declared; a signed mode-signal publishes to ledger/events."],
  ["Freeze the market", "The matcher stops admitting orders immediately. Open orders expire with reason GRID_ISLAND; mid-flight negotiations cannot strand energy on a dead feeder."],
  ["Freeze escrow", "Trades in the active window hold in ESCROWED. No new mints, no releases — the ledger simply pauses on that window while verified history stays immutable."],
  ["Shed load in tiers", "Downlink commands on meters/{eid}/cmd/shed: tier 1 drops 30% non-critical (HVAC, compressors), tier 2 55%, tier 3 sustains cold-chain and safety circuits only."],
  ["Hold frequency", "Hybrid inverters switch to droop control; PV curtails to the shed load profile. The validator's frequency gate doubles as the island watchdog."],
  ["Resync & settle", "On mains return, synchro-check (±0.2 Hz, ±10°) closes the breaker. Intervals verified by meter reads settle normally; anything unverified reverses. Window re-opens on the next 15-minute boundary."],
];

const DISPUTES: [string, string, string, string][] = [
  ["Utility contests exported kWh", "Interval delta vs utility revenue meter drifts > 2%", "Per-meter hash chain is produced as evidence; reconciliation at the transformer reference meter; escrowed difference released on ruling", "5 biz days"],
  ["Meter drift / CT saturation", "Validator flags P ≈ V·I·PF disagreement repeatedly", "Field calibration; interval backfilled as source='BACKFILL' with dual sign-off (operator + utility observer)", "72 h"],
  ["Buyer fiat default", "LKR leg fails at clearing rail", "Impossible by design — buyer's LKR is encumbered at match time; failed rail transfer retries from escrow, trade never unbacks", "same day"],
  ["Grid failure mid-window", "SCADA island signal", "Verified intervals settle; unverified prints REVERSE; wheeling charged only on kWh physically delivered", "next interval"],
  ["Token ↔ fiat mismatch", "Nightly double-entry sweep", "sum-by-txn_ref invariant + balance replay; variance parks in a suspense account with mandatory human review", "24 h"],
];

const COMPLIANCE = [
  "Distribution-licence exemption filing (PUCSL) for the closed micro-grid zone",
  "Net-metering → net-accounting conversion per prosumer, preserving feed-in parity floor",
  "Wheeling-charge methodology lodged with the utility — hop-class table is the tariff",
  "KYC / AML onboarding for LKR wallets; corporate docs for estate accounts",
  "eToken legal opinion: prepaid utility credit, not a security; no secondary market at launch",
  "Data residency: all telemetry and ledger data in-country, encrypted at rest",
  "13-month retention aligned to utility billing audit cycles",
  "Island-mode safety audit — anti-backfeed interlocks verified before energisation",
];

const HOPS = [
  { label: "Same transformer", fee: 1.8, loss: 1.2 },
  { label: "Same feeder", fee: 2.6, loss: 2.1 },
  { label: "Cross-feeder", fee: 3.9, loss: 3.4 },
];

function WheelingCalculator() {
  const [kwh, setKwh] = useState(620);
  const [hopIdx, setHopIdx] = useState(1);
  const [strike, setStrike] = useState(34.5);

  const hop = HOPS[hopIdx];
  const CEILING = 64.6;
  const FLOOR = 25.0;

  const wheeling = hop.fee * kwh;
  const lossKwh = (kwh * hop.loss) / 100;
  const sellerNet = (strike - hop.fee / 2) * kwh;
  const buyerAllIn = (strike + hop.fee / 2) * kwh;
  const buyerPerKwh = strike + hop.fee / 2;
  const sellerPerKwh = strike - hop.fee / 2;
  const savingVsGrid = CEILING - buyerPerKwh;

  return (
    <div className="grid lg:grid-cols-[1fr_1.2fr] gap-5">
      <div className="panel p-5">
        <div className="font-display font-semibold text-fog text-base mb-4">Wheeling model inputs</div>

        <div className="font-mono text-[9.5px] tracking-[0.2em] text-mute uppercase mb-1 flex justify-between">
          <span>Energy traded</span>
          <span className="text-fog">{fmtNum(kwh)} kWh</span>
        </div>
        <input type="range" min={100} max={2000} step={20} value={kwh} onChange={(e) => setKwh(Number(e.target.value))} className="w-full mb-4" />

        <div className="font-mono text-[9.5px] tracking-[0.2em] text-mute uppercase mb-2">Electrical route</div>
        <div className="grid grid-cols-3 gap-1.5 mb-4">
          {HOPS.map((h, i) => (
            <button
              key={h.label}
              onClick={() => setHopIdx(i)}
              className={`font-mono text-[9.5px] leading-tight px-2 py-2.5 border transition-all ${
                hopIdx === i ? "border-volt text-volt bg-volt/[0.07]" : "border-line-soft text-mute hover:text-dim"
              }`}
            >
              {h.label.toUpperCase()}
              <span className="block text-[8.5px] mt-1 opacity-70">
                {h.fee.toFixed(2)} LKR · {h.loss}% loss
              </span>
            </button>
          ))}
        </div>

        <div className="font-mono text-[9.5px] tracking-[0.2em] text-mute uppercase mb-1 flex justify-between">
          <span>Cleared strike</span>
          <span className="text-fog">{strike.toFixed(2)} LKR/kWh</span>
        </div>
        <input type="range" min={25} max={64.5} step={0.25} value={strike} onChange={(e) => setStrike(Number(e.target.value))} className="w-full mb-3" />
        <div className="font-mono text-[9px] text-mute">
          band {FLOOR.toFixed(2)} (feed-in floor) — {CEILING.toFixed(2)} (peak − 5%)
        </div>
      </div>

      <div className="panel panel-ticks p-5">
        <div className="font-display font-semibold text-fog text-base mb-4">Settlement split — per interval</div>
        <div className="space-y-2 font-mono text-[12px]">
          {[
            ["Gross energy value", fmtLkr(strike * kwh, 0), "text-fog"],
            ["Wheeling fee → CEB/LECO", `− ${fmtLkr(wheeling, 0)}`, "text-phase"],
            ["Line-loss allowance", `${fmtNum(lossKwh, 1)} kWh borne by seller`, "text-mute"],
            ["Seller net (strike − ½ wheeling)", fmtLkr(sellerNet, 0), "text-volt"],
            ["Buyer all-in (strike + ½ wheeling)", fmtLkr(buyerAllIn, 0), "text-amp"],
          ].map(([l, v, c]) => (
            <div key={l as string} className="flex items-baseline justify-between gap-4 border-b border-line-soft pb-2">
              <span className="text-dim text-[11px]">{l}</span>
              <span className={`${c} tabular-nums text-[13px]`}>{v}</span>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-2 mt-4">
          <div className="border border-line-soft bg-ink-950/50 p-3">
            <div className="font-mono text-[8.5px] tracking-[0.15em] text-mute">SELLER NET / kWh</div>
            <div className="font-display font-bold text-xl text-volt tabular-nums">{sellerPerKwh.toFixed(2)}</div>
            <div className="font-mono text-[9px] text-mute">+{(((sellerPerKwh - FLOOR) / FLOOR) * 100).toFixed(0)}% vs feed-in</div>
          </div>
          <div className="border border-line-soft bg-ink-950/50 p-3">
            <div className="font-mono text-[8.5px] tracking-[0.15em] text-mute">BUYER ALL-IN / kWh</div>
            <div className="font-display font-bold text-xl text-amp tabular-nums">{buyerPerKwh.toFixed(2)}</div>
            <div className="font-mono text-[9px] text-mute">vs grid peak 68.00</div>
          </div>
          <div className="border border-line-soft bg-ink-950/50 p-3">
            <div className="font-mono text-[8.5px] tracking-[0.15em] text-mute">BUYER SAVING / kWh</div>
            <div className="font-display font-bold text-xl text-fog tabular-nums">{savingVsGrid.toFixed(2)}</div>
            <div className="font-mono text-[9px] text-mute">{((savingVsGrid / CEILING) * 100).toFixed(0)}% vs ceiling</div>
          </div>
        </div>

        {/* price bar */}
        <div className="mt-5">
          <div className="relative h-8 border border-line-soft bg-ink-950/60 overflow-hidden">
            <div className="absolute inset-y-0 left-0 bg-phase/15" style={{ width: `${(buyerPerKwh / 70) * 100}%` }} />
            <div className="absolute inset-y-0 w-[2px] bg-volt" style={{ left: `${(FLOOR / 70) * 100}%` }} title="floor" />
            <div className="absolute inset-y-0 w-[2px] bg-alarm" style={{ left: `${(CEILING / 70) * 100}%` }} title="ceiling" />
            <span className="absolute top-1 font-mono text-[8.5px] text-volt" style={{ left: `calc(${(FLOOR / 70) * 100}% + 4px)` }}>
              floor {FLOOR.toFixed(0)}
            </span>
            <span className="absolute bottom-1 font-mono text-[8.5px] text-alarm" style={{ left: `calc(${(CEILING / 70) * 100}% - 74px)` }}>
              ceiling {CEILING.toFixed(1)}
            </span>
          </div>
          <div className="flex justify-between font-mono text-[9px] text-mute mt-1">
            <span>0</span>
            <span>buyer all-in {buyerPerKwh.toFixed(2)} LKR/kWh — shaded</span>
            <span>70</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function RegulatorySection({ islanded }: { islanded: boolean }) {
  return (
    <section id="regulatory" className="py-16 md:py-24 border-t border-line-soft">
      <div className="max-w-[1400px] mx-auto px-4 md:px-8">
        <SectionHead
          index="05"
          kicker="Deliverable five"
          title="Regulatory & edge-case strategy"
          lede={
            <>
              A micro-grid clearinghouse lives or dies on its failure modes. The platform treats the utility as a
              <span className="text-fog"> priced counterparty, not an adversary</span>: wheeling is accrued per print,
              net-metering parity is enforced as a hard price floor, and every kilowatt-hour carries a hash-chained
              evidence trail for dispute resolution. The state machine below is live — toggle{" "}
              <span className={islanded ? "text-volt" : "text-amp"}>{islanded ? "ISLANDED" : "GRID-TIED"}</span> in the top bar to walk it.
            </>
          }
        />

        <Reveal delay={100}>
          <div className="panel panel-ticks p-4 md:p-6 mt-10">
            <div className="flex items-center gap-3 mb-4">
              <Led tone={islanded ? "volt" : "amp"} blink />
              <span className="font-mono text-[10.5px] tracking-[0.25em] uppercase text-dim">
                Fig. 5.1 — dual-mode interconnect state machine
              </span>
              <Chip tone={islanded ? "volt" : "amp"}>{islanded ? "ISLAND PATH ACTIVE" : "NORMAL PATH ACTIVE"}</Chip>
            </div>
            <StateMachine islanded={islanded} />
          </div>
        </Reveal>

        <div className="grid lg:grid-cols-[380px_1fr] gap-5 mt-6">
          <Reveal>
            <div className="panel p-5 h-full">
              <div className="font-display font-semibold text-fog text-base mb-4">Grid-failure protocol — active trade window</div>
              <div className="space-y-3.5">
                {FAILURE_PROTOCOL.map(([t, d], i) => (
                  <div key={t} className="flex gap-3.5">
                    <div className="font-display font-bold text-volt text-lg leading-none w-6 shrink-0">{i + 1}</div>
                    <div>
                      <div className="font-mono text-[11px] tracking-widest uppercase text-fog">{t}</div>
                      <p className="text-[12.5px] leading-relaxed text-dim mt-1">{d}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </Reveal>
          <Reveal delay={90}>
            <div>
              <div className="font-mono text-[10.5px] tracking-[0.25em] uppercase text-mute mb-3">
                Fig. 5.2 — wheeling & interconnect accounting model (interactive)
              </div>
              <WheelingCalculator />
            </div>
          </Reveal>
        </div>

        <Reveal delay={60}>
          <div className="mt-6">
            <div className="font-mono text-[10.5px] tracking-[0.25em] uppercase text-mute mb-3">
              Fig. 5.3 — dispute & edge-case matrix
            </div>
            <div className="panel overflow-x-auto">
              <table className="w-full text-left min-w-[820px]">
                <thead>
                  <tr className="font-mono text-[9.5px] tracking-[0.22em] uppercase text-mute border-b border-line">
                    <th className="px-4 py-3 font-medium">Edge case</th>
                    <th className="px-4 py-3 font-medium">Detection</th>
                    <th className="px-4 py-3 font-medium">Resolution mechanism</th>
                    <th className="px-4 py-3 font-medium">SLA</th>
                  </tr>
                </thead>
                <tbody>
                  {DISPUTES.map(([a, b, c, d], i) => (
                    <tr key={a} className={`border-b border-line-soft last:border-0 hover:bg-volt/[0.03] transition-colors ${i % 2 ? "bg-ink-950/40" : ""}`}>
                      <td className="px-4 py-3.5 font-display font-semibold text-fog text-[13.5px]">{a}</td>
                      <td className="px-4 py-3.5 text-[12.5px] text-dim">{b}</td>
                      <td className="px-4 py-3.5 text-[12.5px] text-dim">{c}</td>
                      <td className="px-4 py-3.5 font-mono text-[11px] text-volt whitespace-nowrap">{d}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </Reveal>

        <Reveal delay={60}>
          <div className="grid md:grid-cols-2 gap-5 mt-6">
            <div className="panel p-5">
              <div className="font-display font-semibold text-fog text-base mb-3">Fiat clearing modes</div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="border border-line-soft p-3.5">
                  <div className="font-mono text-[10px] tracking-widest text-amp">INSTANT</div>
                  <p className="text-[12.5px] text-dim leading-relaxed mt-1.5">
                    LKR legs clear over SLIPS/CEFTS rails at settlement; sub-15-minute finality for wallets with
                    pre-funded float.
                  </p>
                </div>
                <div className="border border-line-soft p-3.5">
                  <div className="font-mono text-[10px] tracking-widest text-phase">MONTHLY NETTING</div>
                  <p className="text-[12.5px] text-dim leading-relaxed mt-1.5">
                    Positions net against the utility billing cycle; a single statement per account reconciles
                    energy, wheeling and fiat — compatible with CEB/LECO invoices.
                  </p>
                </div>
              </div>
            </div>
            <div className="panel p-5">
              <div className="font-display font-semibold text-fog text-base mb-3">Pre-energisation compliance checklist</div>
              <ul className="grid sm:grid-cols-2 gap-x-5 gap-y-2">
                {COMPLIANCE.map((c) => (
                  <li key={c} className="flex gap-2.5 text-[12px] leading-snug text-dim">
                    <svg width="13" height="13" viewBox="0 0 14 14" className="shrink-0 mt-0.5">
                      <rect width="14" height="14" rx="2" fill="none" stroke="#263630" />
                      <path d="M3.5 7.5 6 10 10.5 4.5" stroke="#3de3a4" strokeWidth="1.8" fill="none" />
                    </svg>
                    {c}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ================================================================
   FOOTER
================================================================ */

export function Footer() {
  return (
    <footer className="border-t border-line mt-4">
      <div className="max-w-[1400px] mx-auto px-4 md:px-8 py-12">
        <div className="grid md:grid-cols-3 gap-8">
          <div>
            <div className="font-mono text-[10px] tracking-[0.28em] uppercase text-mute mb-3">Production stack</div>
            <ul className="space-y-1.5 font-mono text-[11.5px] text-dim">
              <li><span className="text-volt">▸</span> Node 20 · TypeScript strict · Fastify + Aedes MQTT broker</li>
              <li><span className="text-volt">▸</span> TimescaleDB (telemetry) + PostgreSQL 16 (ledger)</li>
              <li><span className="text-volt">▸</span> MQTT 5 · CoAP fallback · REST admin API</li>
              <li><span className="text-volt">▸</span> Next.js operator console · React Native field apps</li>
            </ul>
          </div>
          <div>
            <div className="font-mono text-[10px] tracking-[0.28em] uppercase text-mute mb-3">Security posture</div>
            <ul className="space-y-1.5 font-mono text-[11.5px] text-dim">
              <li><span className="text-amp">▸</span> Mutual TLS — device certs pinned to meter registry</li>
              <li><span className="text-amp">▸</span> JWT + per-topic ACLs for every application client</li>
              <li><span className="text-amp">▸</span> HSM-signed ledger legs · append-only tables</li>
              <li><span className="text-amp">▸</span> Per-meter hash chains for evidentiary reads</li>
            </ul>
          </div>
          <div>
            <div className="font-mono text-[10px] tracking-[0.28em] uppercase text-mute mb-3">Pilot scope</div>
            <ul className="space-y-1.5 font-mono text-[11.5px] text-dim">
              <li><span className="text-phase">▸</span> Western Province — Katunayake · Biyagama · Ekala</li>
              <li><span className="text-phase">▸</span> 42 meters · 3 feeders · 2 transformer zones</li>
              <li><span className="text-phase">▸</span> Target: −8% peak energy cost, −3.1 t CO₂/month</li>
              <li><span className="text-phase">▸</span> Go-live gate: island-mode safety audit passed</li>
            </ul>
          </div>
        </div>

        <div className="mt-10 pt-5 border-t border-line-soft flex flex-wrap items-center gap-4">
          <svg width="20" height="20" viewBox="0 0 32 32">
            <rect width="32" height="32" rx="5" fill="#141c1a" stroke="#263630" />
            <path d="M17.5 3 7 18h6l-1.5 11L22 13h-6l1.5-10z" fill="#ffb224" />
          </svg>
          <span className="font-display font-bold text-fog">
            VOLT<span className="text-volt">SHARE</span>
            <span className="font-mono font-normal text-[10px] text-mute ml-2 tracking-widest uppercase">/ SunP2P clearinghouse</span>
          </span>
          <span className="ml-auto font-mono text-[10px] text-mute">
            blueprint v0.9.3 · single-line diagram rev C · 1 eToken = 1 kWh, always
          </span>
        </div>
      </div>
    </footer>
  );
}
