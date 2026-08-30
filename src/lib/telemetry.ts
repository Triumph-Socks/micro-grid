/**
 * voltshare / telemetry.ts
 * ------------------------------------------------------------------
 * Smart-meter wire codec, frame validator and hash-chainer for the
 * VoltShare ingest pipeline. Runs unchanged in the Node.js ingest
 * workers (Aedes MQTT hook) and in the browser (this blueprint's
 * live simulator executes this exact module).
 *
 * Wire format — 33-byte binary frame, big-endian:
 *   [0..1]    magic        0xE7 0x56 ("bolt-V")
 *   [2..9]    eid          8-byte ASCII meter ID, e.g. "MTR-0007"
 *   [10..13]  epoch        uint32 unix seconds, END of 15-min interval
 *   [14..15]  voltage      uint16 volts × 10
 *   [16..17]  current      uint16 amps × 100
 *   [18..21]  activePower  int32  watts, SIGNED (negative = export /
 *                                 reverse flow toward the feeder)
 *   [22..25]  energy       uint32 cumulative kWh × 100 (monotonic)
 *   [26..27]  powerFactor  uint16 × 1000
 *   [28..29]  frequency    uint16 Hz × 100
 *   [30]      flags        uint8  meter MCU tamper bitmask
 *   [31..32]  crc16        Modbus CRC-16 over bytes [0..30]
 * ------------------------------------------------------------------
 */

export const FRAME_BYTES = 33;
export const MAGIC_0 = 0xe7;
export const MAGIC_1 = 0x56;
export const INTERVAL_S = 900; // 15-minute settlement intervals

export interface MeterFrame {
  eid: string;
  epoch: number;
  voltage: number;      // V
  current: number;      // A
  activePowerW: number; // signed W
  energyKwhX100: number;
  powerFactor: number;  // 0..1
  frequency: number;    // Hz
  flags: number;        // tamper bitmask
  crcOk: boolean;
}

export type AnomalyCode =
  | "CRC_FAIL"
  | "INTERVAL_GAP"
  | "VOLTAGE_OUT_OF_BAND"
  | "PF_OUT_OF_BAND"
  | "POWER_MISMATCH"
  | "ENERGY_NON_MONOTONIC"
  | "REVERSE_CURRENT"
  | "FREQ_EXCURSION"
  | "FREQ_TRIP"
  | "TAMPER_BIT";

export interface Validation {
  accepted: boolean;
  flags: AnomalyCode[];
  readHash: string; // chained FNV-1a over (eid|epoch|energy|prevHash)
}

export interface DeviceProfile {
  eid: string;
  owner: string;
  kind: "prosumer" | "consumer";
  transformer: string;
  feeder: string;
  baseKw: number;
  capKw: number;
}

/* ---------------------------------------------------------- CRC */

export function crc16Modbus(data: Uint8Array): number {
  let crc = 0xffff;
  for (let i = 0; i < data.length; i++) {
    crc ^= data[i];
    for (let b = 0; b < 8; b++) {
      crc = crc & 1 ? (crc >> 1) ^ 0xa001 : crc >> 1;
    }
  }
  return crc & 0xffff;
}

function fnv1aHex(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return ("00000000" + h.toString(16)).slice(-8);
}

/* ---------------------------------------------------- encode/decode */

export interface FrameInput {
  eid: string;
  epoch: number;
  voltage: number;
  current: number;
  activePowerW: number;
  energyKwhX100: number;
  powerFactor: number;
  frequency: number;
  flags: number;
}

export function encodeFrame(f: FrameInput): Uint8Array {
  const buf = new Uint8Array(FRAME_BYTES);
  const dv = new DataView(buf.buffer);
  buf[0] = MAGIC_0;
  buf[1] = MAGIC_1;
  const eid = f.eid.padEnd(8, " ").slice(0, 8);
  for (let i = 0; i < 8; i++) buf[2 + i] = eid.charCodeAt(i);
  dv.setUint32(10, f.epoch >>> 0);
  dv.setUint16(14, Math.round(f.voltage * 10));
  dv.setUint16(16, Math.round(f.current * 100));
  dv.setInt32(18, Math.round(f.activePowerW));
  dv.setUint32(22, f.energyKwhX100 >>> 0);
  dv.setUint16(26, Math.round(f.powerFactor * 1000));
  dv.setUint16(28, Math.round(f.frequency * 100));
  buf[30] = f.flags & 0xff;
  const crc = crc16Modbus(buf.subarray(0, 31));
  dv.setUint16(31, crc, true); // CRC stored little-endian, per Modbus RTU
  return buf;
}

export type DecodeResult =
  | { ok: true; frame: MeterFrame }
  | { ok: false; error: string };

export function decodeFrame(bytes: Uint8Array): DecodeResult {
  if (bytes.length !== FRAME_BYTES)
    return { ok: false, error: `frame length ${bytes.length} ≠ ${FRAME_BYTES}` };
  if (bytes[0] !== MAGIC_0 || bytes[1] !== MAGIC_1)
    return { ok: false, error: "bad magic bytes" };
  const dv = new DataView(bytes.buffer, bytes.byteOffset, FRAME_BYTES);
  const crc = crc16Modbus(bytes.subarray(0, 31));
  const wire = dv.getUint16(31, true);
  let eid = "";
  for (let i = 2; i < 10; i++) eid += String.fromCharCode(bytes[i]);
  return {
    ok: true,
    frame: {
      eid: eid.trim(),
      epoch: dv.getUint32(10),
      voltage: dv.getUint16(14) / 10,
      current: dv.getUint16(16) / 100,
      activePowerW: dv.getInt32(18),
      energyKwhX100: dv.getUint32(22),
      powerFactor: dv.getUint16(26) / 1000,
      frequency: dv.getUint16(28) / 100,
      flags: bytes[30],
      crcOk: crc === wire,
    },
  };
}

/* --------------------------------------------------- validation */

const TOLERANCE = 0.12; // P ↔ V·I·PF agreement band (1-ph approx)

export function validateRead(
  frame: MeterFrame,
  prev: MeterFrame | undefined,
  profile: DeviceProfile,
  prevHash: string
): Validation {
  const flags: AnomalyCode[] = [];
  if (!frame.crcOk) flags.push("CRC_FAIL");

  if (prev) {
    const gap = frame.epoch - prev.epoch;
    if (gap < INTERVAL_S - 30 || gap > INTERVAL_S + 30) flags.push("INTERVAL_GAP");
    if (frame.energyKwhX100 < prev.energyKwhX100) flags.push("ENERGY_NON_MONOTONIC");
  }

  if (frame.voltage < 198 || frame.voltage > 253) flags.push("VOLTAGE_OUT_OF_BAND");
  if (frame.powerFactor < 0.85) flags.push("PF_OUT_OF_BAND");

  const apparent = frame.voltage * frame.current * frame.powerFactor;
  const p = Math.abs(frame.activePowerW);
  if (apparent > 200 && Math.abs(p - apparent) > TOLERANCE * Math.max(p, apparent))
    flags.push("POWER_MISMATCH");

  // Reverse-current rule: prosumers must export (P < 0) during the
  // solar window; consumers must never feed the feeder.
  if (profile.kind === "prosumer" && frame.activePowerW > 100) flags.push("REVERSE_CURRENT");
  if (profile.kind === "consumer" && frame.activePowerW < 0) flags.push("REVERSE_CURRENT");

  if (frame.frequency < 49.0 || frame.frequency > 51.0) flags.push("FREQ_TRIP");
  else if (frame.frequency < 49.5 || frame.frequency > 50.5) flags.push("FREQ_EXCURSION");

  if ((frame.flags & 0x07) !== 0) flags.push("TAMPER_BIT");

  const rejected: AnomalyCode[] = [
    "CRC_FAIL",
    "ENERGY_NON_MONOTONIC",
    "FREQ_TRIP",
    "TAMPER_BIT",
    "POWER_MISMATCH",
  ];
  const accepted = !flags.some((f) => rejected.includes(f));

  const readHash = accepted
    ? fnv1aHex(`${frame.eid}|${frame.epoch}|${frame.energyKwhX100}|${prevHash}`)
    : "QUARANTINED";

  return { accepted, flags, readHash };
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(" ");
}

/* -------------------------------------------- fleet simulator
 * Stands in for the field fleet in this blueprint. In production the
 * frames arrive on vshare/{site}/meters/{eid}/reads via MQTT 5.0.  */

export const FLEET: DeviceProfile[] = [
  { eid: "MTR-0007", owner: "Suncrest Textiles · 840 kWp roof", kind: "prosumer", transformer: "TRF-KAT-04", feeder: "FDR-KAT-11", baseKw: 615, capKw: 840 },
  { eid: "MTR-0012", owner: "Highland Tea Estate · 320 kWp", kind: "prosumer", transformer: "TRF-KAT-04", feeder: "FDR-KAT-11", baseKw: 208, capKw: 320 },
  { eid: "MTR-0021", owner: "ColdChain Warehouse №2", kind: "consumer", transformer: "TRF-BIY-02", feeder: "FDR-BIY-03", baseKw: 472, capKw: 560 },
  { eid: "MTR-0033", owner: "Lanka Weld Works", kind: "consumer", transformer: "TRF-EKL-01", feeder: "FDR-EKL-07", baseKw: 148, capKw: 260 },
];

export interface SimTick {
  bytes: Uint8Array;
  hex: string;
  frame: MeterFrame;
  validation: Validation;
  profile: DeviceProfile;
}

export class MeterSimulator {
  private cursor = 0;
  private tickCount = 0;
  private energy: Record<string, number> = {};
  private epoch: Record<string, number> = {};
  private lastFrame: Record<string, MeterFrame> = {};
  private lastHash: Record<string, string> = {};

  constructor() {
    const now = Math.floor(Date.now() / 1000);
    for (const m of FLEET) {
      this.energy[m.eid] = 18400 + Math.floor(Math.random() * 9000) * 100;
      this.epoch[m.eid] = now - (now % INTERVAL_S);
      this.lastHash[m.eid] = fnv1aHex(`genesis|${m.eid}`);
    }
  }

  tick(islanded: boolean): SimTick {
    this.tickCount++;
    const profile = FLEET[this.cursor % FLEET.length];
    this.cursor++;

    const solar = 0.82 + 0.18 * Math.sin(this.tickCount / 7 + this.cursor);
    const noise = () => (Math.random() - 0.5);
    let kw = profile.baseKw * solar + noise() * profile.capKw * 0.06;
    if (islanded && profile.kind === "consumer") kw *= 0.62; // load-shed tier 1
    kw = Math.max(8, Math.min(profile.capKw, kw));

    const voltage = 230 + noise() * 4 - (islanded ? 4 : 0);
    let pf = 0.92 + Math.random() * 0.06;
    const freq = islanded
      ? 50 + noise() * 1.1
      : 50 + noise() * 0.08;
    const sign = profile.kind === "prosumer" ? -1 : 1; // prosumer exports
    let powerW = sign * kw * 1000;

    this.epoch[profile.eid] += INTERVAL_S;
    this.energy[profile.eid] += Math.round(kw * 0.25 * 100); // kWh over 15 min

    // Inject faults on a rotating pattern so the validator is provable.
    let flags = 0;
    const t = this.tickCount;
    if (t % 11 === 4) powerW = profile.kind === "prosumer" ? 2400 : -1800;   // reverse current
    if (t % 17 === 9) pf = 0.41 + Math.random() * 0.05;                      // capacitor bank offline
    let energyX100 = this.energy[profile.eid];
    if (t % 23 === 15) energyX100 -= 9000;                                   // register rewind attempt

    const bytes = encodeFrame({
      eid: profile.eid,
      epoch: this.epoch[profile.eid],
      voltage,
      current: Math.abs(powerW) / (voltage * pf),
      activePowerW: powerW,
      energyKwhX100: energyX100,
      powerFactor: Math.min(0.999, pf),
      frequency: freq,
      flags,
    });

    const decoded = decodeFrame(bytes);
    const frame = decoded.ok ? decoded.frame : null;
    const validation = frame
      ? validateRead(frame, this.lastFrame[profile.eid], profile, this.lastHash[profile.eid])
      : { accepted: false, flags: ["CRC_FAIL"] as AnomalyCode[], readHash: "QUARANTINED" };

    if (frame && validation.accepted) {
      this.lastFrame[profile.eid] = frame;
      this.lastHash[profile.eid] = validation.readHash;
    }

    return { bytes, hex: toHex(bytes), frame: frame!, validation, profile };
  }
}
