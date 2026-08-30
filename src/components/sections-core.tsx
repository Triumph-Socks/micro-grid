import { useState } from "react";
import { SCHEMA_TABLES } from "../lib/schema";
import { CodeBlock, Led, Reveal, SectionHead } from "./ui";

/* ================================================================
   01 — ARCHITECTURE
================================================================ */

function ABox({
  x, y, w, h, title, lines, tone = "#263630",
}: {
  x: number; y: number; w: number; h: number; title: string; lines: string[]; tone?: string;
}) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill="rgba(20,28,26,0.85)" stroke={tone} strokeWidth="1.2" />
      <path d={`M${x} ${y + 9} V${y} H${x + 9}`} fill="none" stroke="#ffb224" strokeWidth="1.6" opacity="0.8" />
      <text x={x + 12} y={y + 20} fontFamily="Chakra Petch" fontWeight="700" fontSize="11" fill="#e7f0ea" letterSpacing="0.5">
        {title}
      </text>
      {lines.map((l, i) => (
        <text key={i} x={x + 12} y={y + 38 + i * 14} fontFamily="IBM Plex Mono" fontSize="8.8" fill="#9fb4a9">
          {l}
        </text>
      ))}
    </g>
  );
}

function Flow({ d, tone = "#ffb224", slow = false }: { d: string; tone?: string; slow?: boolean }) {
  return (
    <g>
      <path d={d} fill="none" stroke={tone} strokeWidth="1.4" opacity="0.22" />
      <path d={d} fill="none" stroke={tone} strokeWidth="1.4" className={slow ? "flowline-slow" : "flowline"} />
    </g>
  );
}

function ArchitectureDiagram() {
  return (
    <svg viewBox="0 0 1120 480" className="w-full h-auto select-none">
      <defs>
        <marker id="arr" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0 L8 4 L0 8 z" fill="#ffb224" />
        </marker>
        <marker id="arrAmp" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0 L8 4 L0 8 z" fill="#3de3a4" />
        </marker>
      </defs>

      {/* lane labels */}
      {[
        [110, "FIELD LAYER"], [340, "CONNECTIVITY"], [585, "INGEST & STATE"], [830, "MARKET"], [1032, "SETTLE / APPS"],
      ].map(([x, t]) => (
        <text key={t as string} x={x as number} y={26} textAnchor="middle" fontFamily="IBM Plex Mono" fontSize="9" fill="#64796e" letterSpacing="2.5">
          {t as string}
        </text>
      ))}

      {/* field */}
      <ABox x={24} y={52} w={172} h={78} title="PV SMART METERS" lines={["Modbus RTU / TCP", "revenue grade · CT-scaled"]} />
      <ABox x={24} y={150} w={172} h={78} title="HYBRID INVERTERS" lines={["Huawei · Solis · Growatt", "SunSpec / RS-485 gateway"]} />
      <ABox x={24} y={248} w={172} h={78} title="GRID-TIE CT UNITS" lines={["import/export split", "50 ms sampling"]} />

      {/* broker */}
      <ABox x={252} y={110} w={176} h={150} tone="#8a6420" title="MQTT 5.0 BROKER" lines={["TLS 1.3 · mutual TLS", "per-device cert pinning", "QoS 1 · LWT offline", "topic ACLs via JWT", "Aedes + Redis bridge"]} />

      {/* ingest + stores */}
      <ABox x={484} y={52} w={202} h={102} tone="#3f5a74" title="INGEST & VALIDATION" lines={["CRC-16 frame check", "plausibility engine", "hash-chain append", "15-min interval align"]} />
      <ABox x={484} y={196} w={202} h={78} tone="#2c6b52" title="TIMESCALEDB" lines={["energy_reads hypertable", "continuous agg · 15m"]} />
      <ABox x={484} y={298} w={202} h={78} tone="#2c6b52" title="POSTGRESQL 16" lines={["orders · trades · ledger", "balances · accounts"]} />

      {/* matching */}
      <ABox x={742} y={110} w={176} h={150} tone="#8a6420" title="PEAK AUCTION ENGINE" lines={["double auction · maker", "floor 25.00 / ceil 64.60", "feeder-affinity rank", "escrow lock on match", "≈4k settlements/min"]} />

      {/* ledger + apps */}
      <ABox x={974} y={52} w={122} h={102} tone="#2c6b52" title="kWh LEDGER" lines={["double-entry", "append-only", "HSM-signed"]} />
      <ABox x={974} y={184} w={122} h={60} title="OPS CONSOLE" lines={["Next.js · SSE feed"]} />
      <ABox x={974} y={262} w={122} h={60} title="FIELD APPS" lines={["React Native"]} />
      <ABox x={974} y={340} w={122} h={60} title="UTILITY REPORT" lines={["wheeling invoice"]} />

      {/* SCADA side channel */}
      <ABox x={484} y={404} w={434} h={56} tone="#5a3f3f" title="GRID INTERCONNECT — SCADA / ISLAND DETECTION" lines={["frequency · voltage excursion · synchro-check · mode signal → matcher & validator"]} />

      {/* data plane (amber) */}
      <Flow d="M196 91 C 230 91 226 160 252 168" />
      <Flow d="M196 189 H 252" />
      <Flow d="M196 287 C 232 287 226 210 252 202" />
      <Flow d="M428 185 C 458 185 452 118 484 110" />
      <Flow d="M585 154 V 196" />
      <Flow d="M686 103 C 716 103 714 150 742 158" />
      <Flow d="M686 130 C 716 140 714 190 742 200" />
      <Flow d="M918 160 C 948 160 946 103 974 103" />
      <Flow d="M1035 154 V 184" />
      <Flow d="M1035 244 V 262" />
      <Flow d="M1035 322 V 340" />

      {/* money plane (green, right → left) */}
      <Flow d="M974 132 C 930 150 930 337 686 337" tone="#3de3a4" slow />
      <Flow d="M686 337 C 560 337 480 300 428 278" tone="#3de3a4" slow />

      {/* SCADA dashed uplinks */}
      <path d="M585 404 V 376" stroke="#74c7ff" strokeWidth="1.2" className="flowline-slow" fill="none" />
      <path d="M830 404 V 260" stroke="#74c7ff" strokeWidth="1.2" className="flowline-slow" fill="none" />

      {/* plane legend */}
      <g fontFamily="IBM Plex Mono" fontSize="9">
        <line x1="30" y1="452" x2="66" y2="452" stroke="#ffb224" strokeWidth="1.6" className="flowline" />
        <text x="74" y="455" fill="#9fb4a9">DATA PLANE — telemetry → matching</text>
        <line x1="330" y1="452" x2="366" y2="452" stroke="#3de3a4" strokeWidth="1.6" className="flowline-slow" />
        <text x="374" y="455" fill="#9fb4a9">MONEY PLANE — settlement legs → balances</text>
        <line x1="680" y1="452" x2="716" y2="452" stroke="#74c7ff" strokeWidth="1.4" className="flowline-slow" />
        <text x="724" y="455" fill="#9fb4a9">CONTROL — island / mode signalling</text>
      </g>
    </svg>
  );
}

const MERMAID_SRC = `flowchart LR
  subgraph FIELD["FIELD LAYER"]
    direction TB
    M1[PV smart meters — Modbus RTU/TCP]
    M2[Hybrid inverters — Huawei · Solis · Growatt]
    M3[Grid-tie CT units]
  end
  subgraph EDGE["CONNECTIVITY"]
    B[MQTT 5.0 broker<br/>TLS 1.3 · mutual TLS<br/>QoS 1 · LWT · topic ACLs]
  end
  subgraph CORE["CLEARINGHOUSE CORE"]
    V[Ingest & validation<br/>CRC-16 · plausibility · hash-chain]
    TS[(TimescaleDB<br/>energy_reads hypertable)]
    PG[(PostgreSQL 16<br/>orders · trades · ledger · balances)]
    ME[Double-auction matcher<br/>floor/ceiling band · feeder affinity]
    LD[kWh ledger<br/>double-entry · escrow · mints]
  end
  subgraph APPS["APPLICATIONS"]
    OP[Operator console — Next.js]
    MOB[Field apps — React Native]
    UTL[Utility settlement — wheeling invoice]
  end
  M1 & M2 & M3 -->|binary 33-B frames| B
  B -->|vshare/{site}/meters/+/reads| V
  V --> TS
  V -->|validated 15-min reads| ME
  ME -->|cleared trades| LD
  LD --> PG
  LD -->|settlement events| B
  SCADA[Grid interconnect SCADA<br/>frequency · island detect] -.->|mode signal| V
  SCADA -.-> ME
  B --> OP
  B --> MOB
  LD --> UTL`;

const TOPIC_TREE = `vshare/                              # root — ACL per account JWT
├─ {site}/
│  ├─ meters/{eid}/reads        QoS 1 · binary 33-B frame (see §04)
│  ├─ meters/{eid}/status       RETAINED · LWT = "offline"
│  ├─ meters/{eid}/cmd/shed     downlink — island-mode load shed tiers
│  ├─ market/orders             admitted limit orders (fan-out)
│  ├─ market/trades             settlement prints · strike + hop
│  └─ ledger/events             mint · escrow_lock · settle · wheeling
└─ $SYS/broker/clients/connected     ops health`;

const PROTOCOL_NOTES: [string, string][] = [
  ["mTLS identity pinning", "Each meter holds a device certificate issued at commissioning; the broker pins mtls_cert_fp from the meters table and drops sessions whose fingerprint doesn't resolve. No cert, no topic."],
  ["QoS 1 + LWT", "Reads publish at-least-once; the (meter_id, epoch) primary key makes ingest idempotent. Last-Will flags offline meters to the validator within one keep-alive."],
  ["Backpressure & scale", "50k meters on a 15-min cadence ≈ 5.6k msg/s steady. Aedes workers shard by site prefix, with Redis-bridged fan-out to the matching engine's read-model."],
  ["Dual data path", "Inverter clouds (Huawei FusionSolar, Solis Cloud) fall back to REST polling tagged source='REST'; the validator down-weights those reads for settlement until a frame-level read confirms them."],
];

export function ArchitectureSection() {
  return (
    <section id="architecture" className="py-16 md:py-24 border-t border-line-soft">
      <div className="max-w-[1400px] mx-auto px-4 md:px-8">
        <SectionHead
          index="01"
          kicker="Deliverable one"
          title="System architecture & data flow"
          lede={
            <>
              Five lanes, two planes. Telemetry crosses the <span className="text-volt">data plane</span> left
              to right — field devices through a mutually-authenticated broker into the validation engine, the
              time-series store and the auction. Settlement returns on the <span className="text-amp">money plane</span>:
              every cleared trade commits balanced ledger legs that land in <code className="font-mono text-[13px] text-fog">token_balances</code>.
              A dashed <span className="text-phase">control plane</span> from grid-interconnect SCADA can freeze the
              matcher and island the micro-grid in under 200 ms.
            </>
          }
        />

        <Reveal delay={120}>
          <div className="panel panel-ticks p-4 md:p-6 mt-10">
            <div className="flex items-center gap-3 mb-4">
              <Led tone="volt" blink />
              <span className="font-mono text-[10.5px] tracking-[0.25em] uppercase text-dim">
                Fig. 1.1 — clearinghouse data flow (animated)
              </span>
            </div>
            <ArchitectureDiagram />
          </div>
        </Reveal>

        <div className="grid lg:grid-cols-2 gap-5 mt-6">
          <Reveal>
            <div>
              <div className="font-mono text-[10.5px] tracking-[0.25em] uppercase text-mute mb-3">
                Fig. 1.2 — MQTT topic tree
              </div>
              <CodeBlock file="topics.tree" lang="topic" code={TOPIC_TREE} maxH="max-h-[400px]" />
            </div>
          </Reveal>
          <Reveal delay={100}>
            <div>
              <div className="font-mono text-[10.5px] tracking-[0.25em] uppercase text-mute mb-3">
                Fig. 1.3 — mermaid source (for design docs)
              </div>
              <CodeBlock file="architecture.mmd" lang="mermaid" code={MERMAID_SRC} maxH="max-h-[400px]" />
            </div>
          </Reveal>
        </div>

        <div className="grid md:grid-cols-2 gap-px bg-line-soft border border-line-soft mt-6">
          {PROTOCOL_NOTES.map(([t, d], i) => (
            <Reveal key={t} delay={i * 70}>
              <div className="bg-ink-900/80 p-5 hover:bg-ink-800/80 transition-colors h-full">
                <div className="font-display font-semibold text-fog text-[15px] flex items-center gap-2.5">
                  <span className="text-volt font-mono text-xs">{String(i + 1).padStart(2, "0")}</span> {t}
                </div>
                <p className="mt-2 text-[13.5px] leading-relaxed text-dim">{d}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ================================================================
   02 — SCHEMA
================================================================ */

export function SchemaSection() {
  const [active, setActive] = useState(0);
  const t = SCHEMA_TABLES[active];

  return (
    <section id="schema" className="py-16 md:py-24 border-t border-line-soft">
      <div className="max-w-[1400px] mx-auto px-4 md:px-8">
        <SectionHead
          index="02"
          kicker="Deliverable two"
          title="Database & time-series schema"
          lede={
            <>
              Two stores, one invariant: <span className="text-fog">reads are evidence, the ledger is truth</span>.
              TimescaleDB absorbs the telemetry firehose — daily chunks, 7-day compression, 13-month retention —
              while PostgreSQL 16 holds the order book and an append-only, hash-chained double-entry ledger whose
              integrity triggers are part of the schema itself, not the application layer.
            </>
          }
        />

        <div className="grid lg:grid-cols-[240px_1fr] gap-5 mt-10">
          <Reveal>
            <div className="flex lg:flex-col gap-2 overflow-x-auto pb-2 lg:pb-0">
              {SCHEMA_TABLES.map((tb, i) => (
                <button
                  key={tb.id}
                  onClick={() => setActive(i)}
                  className={`shrink-0 lg:shrink text-left px-3.5 py-3 border font-mono text-xs transition-all ${
                    i === active
                      ? "border-volt/70 bg-volt/[0.07] text-volt"
                      : "border-line text-dim hover:border-volt/40 hover:text-fog"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className={tb.store === "timescaledb" ? "text-amp" : "text-phase"}>
                      {tb.store === "timescaledb" ? "◆" : "◇"}
                    </span>
                    {tb.id}
                  </div>
                  <div className="text-[9.5px] text-mute mt-1 hidden lg:block">{tb.file}</div>
                </button>
              ))}
              <div className="hidden lg:block mt-4 px-3.5 font-mono text-[10px] text-mute leading-relaxed">
                <span className="text-amp">◆</span> timescaledb hypertable
                <br />
                <span className="text-phase">◇</span> postgresql 16
              </div>
            </div>
          </Reveal>

          <Reveal delay={90}>
            <div key={t.id} className="tape-in">
              <div className="font-display font-semibold text-fog text-lg mb-3">{t.title}</div>
              <CodeBlock file={t.file} lang="sql" code={t.sql} maxH="max-h-[520px]" />
              <div className="grid md:grid-cols-2 gap-3 mt-4">
                {t.notes.map((n, i) => (
                  <div key={i} className="border border-line-soft bg-ink-900/70 p-4 flex gap-3">
                    <span className="text-volt font-mono text-sm leading-none mt-0.5">▸</span>
                    <p className="text-[12.5px] leading-relaxed text-dim">{n}</p>
                  </div>
                ))}
              </div>
            </div>
          </Reveal>
        </div>

        <Reveal delay={80}>
          <div className="panel p-5 mt-6">
            <div className="font-mono text-[10.5px] tracking-[0.25em] uppercase text-mute mb-3">
              Referential spine
            </div>
            <div className="font-mono text-[11.5px] md:text-xs leading-[2.1] text-dim overflow-x-auto whitespace-nowrap">
              <span className="text-fog">meters</span> <span className="text-volt">1 ── n</span> <span className="text-fog">energy_reads</span> <span className="text-mute">(meter_id · hash chain)</span>
              {"   ·   "}
              <span className="text-fog">p2p_orders</span> <span className="text-volt">n ── n</span> <span className="text-fog">p2p_trades</span> <span className="text-mute">(buy/sell order refs)</span>
              {"   ·   "}
              <span className="text-fog">p2p_trades</span> <span className="text-volt">1 ── n</span> <span className="text-fog">energy_ledger_transactions</span> <span className="text-mute">(≥4 balanced legs)</span>
              {"   ·   "}
              <span className="text-fog">ledger</span> <span className="text-amp">── applies →</span> <span className="text-fog">token_balances</span> <span className="text-mute">(version-locked)</span>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
