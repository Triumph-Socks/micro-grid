/**
 * voltshare / matching.ts
 * ------------------------------------------------------------------
 * Peak-hour P2P clearing engine — continuous double auction with
 * location-aware routing. One instance runs per trading window
 * (e.g. 18:30–21:30 EEST peak block). The same module settles the
 * simulated book rendered in this blueprint.
 *
 * Price-band invariants enforced on EVERY order and every print:
 *   floor   = utility net-metering feed-in credit        (LKR 25.00)
 *   ceiling = industrial peak tariff × (1 − buyer discount) (LKR 64.60)
 * Sellers can never clear below the grid-export parity; buyers can
 * never pay more than the discounted peak tariff.
 *
 * Feeder-affinity routing: candidate contra-orders are ranked by
 * electrical distance FIRST (wheeling penalty), then price, then
 * time — so kWh stays inside the transformer node where possible.
 * ------------------------------------------------------------------
 */

export type Side = "BUY" | "SELL";

export type HopClass = "same-transformer" | "same-feeder" | "cross-feeder";

export interface GridNode {
  transformer: string; // e.g. TRF-KAT-04
  feeder: string;      // e.g. FDR-KAT-11
}

export interface MarketConfig {
  window: string;               // human label, e.g. "PEAK 18:30–21:30"
  floorPrice: number;           // LKR / kWh — feed-in parity
  ceilingPrice: number;         // LKR / kWh — discounted peak tariff
  wheelingPerKwh: Record<HopClass, number>; // fee owed to CEB/LECO
}

export interface Order {
  id: string;
  side: Side;
  account: string;
  node: GridNode;
  qtyKwh: number;       // original size
  remainingKwh: number; // live size
  limitPrice: number;   // LKR / kWh
  ts: number;
}

export interface ClearedTrade {
  id: string;
  window: string;
  buyer: string;
  seller: string;
  qtyKwh: number;
  strikePrice: number;       // clamped to [floor, ceiling]
  hop: HopClass;
  wheelingPerKwh: number;
  wheelingTotal: number;     // owed to the distribution utility
  sellerNetTotal: number;    // strike − ½ wheeling, × qty
  buyerAllInTotal: number;   // strike + ½ wheeling, × qty
  ts: number;
}

export interface SubmitResult {
  accepted: boolean;
  reason?: string;
  order?: Order;
  trades: ClearedTrade[];
}

export function hopBetween(a: GridNode, b: GridNode): HopClass {
  if (a.transformer === b.transformer && a.feeder === b.feeder) return "same-transformer";
  if (a.feeder === b.feeder) return "same-feeder";
  return "cross-feeder";
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

export class PeakAuctionEngine {
  readonly cfg: MarketConfig;
  bids: Order[] = [];
  asks: Order[] = [];
  trades: ClearedTrade[] = [];
  private seq = 0;

  constructor(cfg: MarketConfig) {
    this.cfg = cfg;
  }

  /** Admit an order, then clear anything that crosses. */
  submit(input: Omit<Order, "id" | "remainingKwh" | "ts"> & { ts?: number }): SubmitResult {
    const { floorPrice: floor, ceilingPrice: ceil } = this.cfg;

    if (input.qtyKwh <= 0) return { accepted: false, reason: "non-positive quantity", trades: [] };
    if (input.side === "SELL" && input.limitPrice < floor)
      return {
        accepted: false,
        reason: `SELL @ ${input.limitPrice.toFixed(2)} rejected — below feed-in floor ${floor.toFixed(2)} (grid-export parity protected)`,
        trades: [],
      };
    if (input.side === "BUY" && input.limitPrice > ceil)
      return {
        accepted: false,
        reason: `BUY @ ${input.limitPrice.toFixed(2)} rejected — above ceiling ${ceil.toFixed(2)} (peak-tariff discount violated)`,
        trades: [],
      };

    const order: Order = {
      ...input,
      id: `ORD-${String(++this.seq).padStart(4, "0")}`,
      remainingKwh: input.qtyKwh,
      ts: input.ts ?? Date.now(),
    };

    const trades = this.clear(order);

    if (order.remainingKwh >= 1) (order.side === "BUY" ? this.bids : this.asks).push(order);
    else this.drop(order);

    return { accepted: true, order, trades };
  }

  /** Rank contra-side candidates: electrical distance → price → time. */
  private candidates(order: Order): Order[] {
    const book = order.side === "BUY" ? this.asks : this.bids;
    const crosses = (c: Order) =>
      order.side === "BUY" ? c.limitPrice <= order.limitPrice : c.limitPrice >= order.limitPrice;
    const penalty = (c: Order) => {
      const hop = hopBetween(order.node, c.node);
      return hop === "same-transformer" ? 0 : hop === "same-feeder" ? 1 : 2;
    };
    return book
      .filter(crosses)
      .sort((a, b) => {
        const pa = penalty(a) - penalty(b);
        if (pa !== 0) return pa;
        const px = order.side === "BUY" ? a.limitPrice - b.limitPrice : b.limitPrice - a.limitPrice;
        if (px !== 0) return px;
        return a.ts - b.ts;
      });
  }

  private clear(incoming: Order): ClearedTrade[] {
    const made: ClearedTrade[] = [];
    let queue = this.candidates(incoming);

    while (incoming.remainingKwh >= 1 && queue.length > 0) {
      const resting = queue[0];
      const hop = hopBetween(incoming.node, resting.node);
      // Maker-price print, hard-clamped into the regulatory band.
      const strike = clamp(resting.limitPrice, this.cfg.floorPrice, this.cfg.ceilingPrice);
      const qty = Math.round(Math.min(incoming.remainingKwh, resting.remainingKwh));
      const wheeling = this.cfg.wheelingPerKwh[hop];
      const [buyer, seller] =
        incoming.side === "BUY" ? [incoming, resting] : [resting, incoming];

      made.push({
        id: `TRD-${String(++this.seq).padStart(4, "0")}`,
        window: this.cfg.window,
        buyer: buyer.account,
        seller: seller.account,
        qtyKwh: qty,
        strikePrice: strike,
        hop,
        wheelingPerKwh: wheeling,
        wheelingTotal: round2(wheeling * qty),
        sellerNetTotal: round2((strike - wheeling / 2) * qty),
        buyerAllInTotal: round2((strike + wheeling / 2) * qty),
        ts: Date.now(),
      });

      incoming.remainingKwh -= qty;
      resting.remainingKwh -= qty;
      if (resting.remainingKwh < 1) this.drop(resting);
      queue = this.candidates(incoming);
    }
    this.trades.push(...made);
    return made;
  }

  private drop(o: Order) {
    this.bids = this.bids.filter((x) => x !== o);
    this.asks = this.asks.filter((x) => x !== o);
  }

  /** Window statistics for the settlement report. */
  stats() {
    const clearedKwh = this.trades.reduce((s, t) => s + t.qtyKwh, 0);
    const notional = this.trades.reduce((s, t) => s + t.strikePrice * t.qtyKwh, 0);
    const wheeling = this.trades.reduce((s, t) => s + t.wheelingTotal, 0);
    const buyerAllIn = this.trades.reduce((s, t) => s + t.buyerAllInTotal, 0);
    return {
      clearedKwh,
      vwap: clearedKwh ? notional / clearedKwh : 0,
      wheelingToUtility: wheeling,
      buyerAvgAllIn: clearedKwh ? buyerAllIn / clearedKwh : 0,
      buyerSavingPerKwh: clearedKwh ? this.cfg.ceilingPrice - buyerAllIn / clearedKwh : 0,
    };
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/* --------------------------------------------- tariff reference
 * CEB/LECO (illustrative gazette figures, LKR per kWh)            */

export const TARIFF = {
  peakIndustrial: 68.0,
  buyerDiscount: 0.05,
  feedInCredit: 25.0,
};

export function defaultConfig(): MarketConfig {
  return {
    window: "PEAK 18:30–21:30",
    floorPrice: TARIFF.feedInCredit,
    ceilingPrice: round2(TARIFF.peakIndustrial * (1 - TARIFF.buyerDiscount)),
    wheelingPerKwh: { "same-transformer": 1.8, "same-feeder": 2.6, "cross-feeder": 3.9 },
  };
}
