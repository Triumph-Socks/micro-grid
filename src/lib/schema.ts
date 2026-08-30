export interface SchemaTable {
  id: string;
  file: string;
  store: "timescaledb" | "postgresql";
  title: string;
  sql: string;
  notes: string[];
}

export const SCHEMA_TABLES: SchemaTable[] = [
  {
    id: "meters",
    file: "01_meters.sql",
    store: "postgresql",
    title: "meters — device registry & mTLS identity",
    sql: `-- Device registry. One row per physical smart meter / inverter gateway.
CREATE TABLE meters (
  meter_id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id       UUID NOT NULL REFERENCES accounts (account_id),
  device_eid       TEXT NOT NULL UNIQUE,              -- etched ID, e.g. MTR-0007
  meter_class      TEXT NOT NULL
                   CHECK (meter_class IN ('PROSUMER','CONSUMER','GRID_TIE')),
  inverter_model   TEXT,                              -- Huawei SUN2000 / Solis / Growatt
  transformer_id   TEXT NOT NULL,                     -- e.g. TRF-KAT-04
  feeder_id        TEXT NOT NULL,                     -- e.g. FDR-KAT-11
  geo_location     GEOGRAPHY(POINT, 4326),
  mtls_cert_fp     TEXT NOT NULL,                     -- SHA-256 fingerprint of device cert
  ct_ratio         NUMERIC(8,2) NOT NULL DEFAULT 1.0, -- current-transformer scaling
  status           TEXT NOT NULL DEFAULT 'ACTIVE'
                   CHECK (status IN ('ACTIVE','SUSPENDED','DECOMMISSIONED')),
  tamper_flags     INT  NOT NULL DEFAULT 0,           -- bitmask raised by validator
  commissioned_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_meters_feeder ON meters (feeder_id, transformer_id);
CREATE INDEX idx_meters_cert   ON meters (mtls_cert_fp);`,
    notes: [
      "device_eid ↔ mTLS certificate fingerprint binding: the broker rejects any frame whose client-cert fp does not resolve to this row.",
      "transformer_id + feeder_id power the matching engine's electrical-distance ranking (wheeling hop classes).",
    ],
  },
  {
    id: "energy_reads",
    file: "02_energy_reads.sql",
    store: "timescaledb",
    title: "energy_reads — 15-min telemetry hypertable",
    sql: `-- 15-minute interval reads. Hash-chained per meter for evidentiary value.
CREATE TABLE energy_reads (
  time             TIMESTAMPTZ NOT NULL,       -- interval END timestamp
  meter_id         UUID NOT NULL REFERENCES meters (meter_id),
  voltage_v        NUMERIC(6,1)  NOT NULL,
  current_a        NUMERIC(8,2)  NOT NULL,
  active_power_kw  NUMERIC(10,3) NOT NULL,     -- signed: negative = export
  reactive_kvar    NUMERIC(10,3),
  power_factor     NUMERIC(4,3)  NOT NULL CHECK (power_factor BETWEEN -1 AND 1),
  frequency_hz     NUMERIC(5,2)  NOT NULL,
  phase_angle_deg  NUMERIC(6,2),
  energy_kwh_cum   NUMERIC(14,2) NOT NULL,     -- monotonic register
  import_kwh       NUMERIC(12,3) NOT NULL DEFAULT 0,
  export_kwh       NUMERIC(12,3) NOT NULL DEFAULT 0,
  source           TEXT NOT NULL DEFAULT 'MQTT' CHECK (source IN ('MQTT','COAP','REST','BACKFILL')),
  anomaly_flags    TEXT[] NOT NULL DEFAULT '{}',
  read_hash        TEXT NOT NULL,              -- FNV/SHA chain link
  prev_hash        TEXT NOT NULL
);

SELECT create_hypertable('energy_reads', 'time',
       chunk_time_interval => INTERVAL '1 day');

CREATE INDEX idx_reads_meter_time ON energy_reads (meter_id, time DESC);

-- Append-time integrity: reject any read whose prev_hash breaks the chain.
CREATE OR REPLACE FUNCTION trg_read_chain() RETURNS TRIGGER AS $$
DECLARE last TEXT;
BEGIN
  SELECT read_hash INTO last FROM energy_reads
   WHERE meter_id = NEW.meter_id ORDER BY time DESC LIMIT 1;
  IF last IS NOT NULL AND NEW.prev_hash <> last THEN
    RAISE EXCEPTION 'hash chain broken for meter %', NEW.meter_id;
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;

CREATE TRIGGER energy_reads_chain BEFORE INSERT ON energy_reads
  FOR EACH ROW EXECUTE FUNCTION trg_read_chain();

-- 15-minute settlement rollup fed to the matcher & billing engine.
CREATE MATERIALIZED VIEW energy_reads_15m
WITH (timescaledb.continuous) AS
  SELECT time_bucket('15 minutes', time) AS bucket,
         meter_id,
         avg(active_power_kw)   AS avg_kw,
         max(export_kwh) - min(export_kwh) AS delta_export_kwh,
         max(import_kwh) - min(import_kwh) AS delta_import_kwh,
         avg(power_factor)      AS avg_pf
    FROM energy_reads
   GROUP BY bucket, meter_id;

SELECT add_compression_policy('energy_reads', INTERVAL '7 days');
SELECT add_retention_policy('energy_reads', INTERVAL '13 months');`,
    notes: [
      "Hypertable chunked daily; compressed after 7 days; 13-month retention covers two full utility billing audit cycles.",
      "Per-meter hash chain + BEFORE INSERT trigger make back-dated tampering fail loudly — this is the evidence layer for net-metering disputes.",
    ],
  },
  {
    id: "p2p_orders",
    file: "03_p2p_orders.sql",
    store: "postgresql",
    title: "p2p_orders — limit orders per peak window",
    sql: `CREATE TYPE order_side AS ENUM ('BUY','SELL');
CREATE TYPE order_state AS ENUM ('OPEN','PARTIAL','FILLED','CANCELLED','EXPIRED');

CREATE TABLE p2p_orders (
  order_id       BIGSERIAL PRIMARY KEY,
  account_id     UUID NOT NULL REFERENCES accounts (account_id),
  side           order_side NOT NULL,
  feeder_id      TEXT NOT NULL,
  transformer_id TEXT NOT NULL,
  qty_kwh        NUMERIC(10,2) NOT NULL CHECK (qty_kwh > 0),
  filled_kwh     NUMERIC(10,2) NOT NULL DEFAULT 0,
  limit_price    NUMERIC(8,2)  NOT NULL,         -- LKR / kWh
  window_start   TIMESTAMPTZ NOT NULL,
  window_end     TIMESTAMPTZ NOT NULL,
  state          order_state NOT NULL DEFAULT 'OPEN',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (window_end > window_start),
  -- Regulatory band — mirrors the engine's floor/ceiling invariants.
  CHECK (limit_price BETWEEN 25.00 AND 64.60)
);

-- One open offer per account per side per window (anti-wash rule).
CREATE UNIQUE INDEX uq_orders_one_per_window
  ON p2p_orders (account_id, side, window_start)
  WHERE state IN ('OPEN','PARTIAL');

CREATE INDEX idx_orders_book
  ON p2p_orders (side, limit_price, created_at)
  WHERE state IN ('OPEN','PARTIAL');`,
    notes: [
      "The CHECK band (LKR 25.00–64.60) is the SQL-level twin of the engine's feed-in floor / peak-ceiling clamp — defence in depth.",
      "Partial unique index blocks layering/wash orders inside a single settlement window.",
    ],
  },
  {
    id: "p2p_trades",
    file: "04_p2p_trades.sql",
    store: "postgresql",
    title: "p2p_trades — cleared prints + wheeling split",
    sql: `CREATE TYPE settle_state AS ENUM ('ESCROWED','VERIFIED','SETTLED','REVERSED');

CREATE TABLE p2p_trades (
  trade_id         BIGSERIAL PRIMARY KEY,
  buy_order_id     BIGINT NOT NULL REFERENCES p2p_orders (order_id),
  sell_order_id    BIGINT NOT NULL REFERENCES p2p_orders (order_id),
  qty_kwh          NUMERIC(10,2) NOT NULL,
  strike_price     NUMERIC(8,2)  NOT NULL,        -- LKR / kWh, band-clamped
  hop_class        TEXT NOT NULL
                   CHECK (hop_class IN ('same-transformer','same-feeder','cross-feeder')),
  wheeling_per_kwh NUMERIC(6,2)  NOT NULL,        -- owed to CEB/LECO
  seller_net_lkr   NUMERIC(12,2) NOT NULL,
  buyer_all_in_lkr NUMERIC(12,2) NOT NULL,
  loss_allowance_kwh NUMERIC(8,3) NOT NULL DEFAULT 0,
  window_start     TIMESTAMPTZ NOT NULL,
  settlement       settle_state NOT NULL DEFAULT 'ESCROWED',
  traded_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  settled_at       TIMESTAMPTZ
);

CREATE INDEX idx_trades_window ON p2p_trades (window_start, settlement);`,
    notes: [
      "Every print carries its hop class and wheeling line — the utility's wheeling invoice is a GROUP BY over this table, nothing more.",
      "Settlement state machine: ESCROWED → VERIFIED (consumption confirmed by meters) → SETTLED (ledger legs committed).",
    ],
  },
  {
    id: "ledger",
    file: "05_energy_ledger.sql",
    store: "postgresql",
    title: "energy_ledger_transactions — append-only double-entry",
    sql: `CREATE TYPE asset_code AS ENUM ('ETOKEN','LKR');       -- 1 ETOKEN = 1 kWh
CREATE TYPE leg_side   AS ENUM ('DEBIT','CREDIT');

CREATE TABLE energy_ledger_transactions (
  ledger_id    BIGSERIAL PRIMARY KEY,
  txn_ref      UUID NOT NULL,                 -- groups legs of one event
  leg          leg_side NOT NULL,
  account_id   UUID NOT NULL REFERENCES accounts (account_id),
  asset        asset_code NOT NULL,
  amount       NUMERIC(20,4) NOT NULL CHECK (amount > 0),
  trade_id     BIGINT REFERENCES p2p_trades (trade_id),  -- NULL for mints
  memo         TEXT NOT NULL,        -- MINT / ESCROW_LOCK / SETTLE / WHEELING / REDEEM
  window_start TIMESTAMPTZ,
  prev_hash    TEXT NOT NULL,
  row_hash     TEXT NOT NULL,
  signed_by    TEXT NOT NULL,        -- clearinghouse HSM key id
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Append-only: the ledger never mutates, it only grows.
REVOKE UPDATE, DELETE ON energy_ledger_transactions FROM PUBLIC;

-- Every event must balance: sum(debits) = sum(credits) per txn_ref.
CREATE OR REPLACE FUNCTION trg_ledger_balanced() RETURNS TRIGGER AS $$
DECLARE d NUMERIC; c NUMERIC;
BEGIN
  SELECT COALESCE(SUM(amount) FILTER (WHERE leg='DEBIT'),0),
         COALESCE(SUM(amount) FILTER (WHERE leg='CREDIT'),0)
    INTO d, c
    FROM energy_ledger_transactions WHERE txn_ref = NEW.txn_ref;
  IF d <> c THEN
    RAISE EXCEPTION 'txn % unbalanced: DR % vs CR %', NEW.txn_ref, d, c;
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER ledger_balanced
  AFTER INSERT ON energy_ledger_transactions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION trg_ledger_balanced();`,
    notes: [
      "Minting pattern: generation verified → DR 'NETWORK:MINT_SINK', CR seller ETOKEN. Escrow: DR seller available, CR seller escrow. Settlement: DR buyer LKR / CR seller LKR plus the escrow release legs — always ≥ 4 legs, always balanced.",
      "Deferred constraint trigger lets a multi-leg event commit atomically while still refusing any unbalanced txn_ref at COMMIT.",
    ],
  },
  {
    id: "balances",
    file: "06_token_balances.sql",
    store: "postgresql",
    title: "token_balances — wallets with optimistic locking",
    sql: `CREATE TABLE token_balances (
  account_id       UUID PRIMARY KEY REFERENCES accounts (account_id),
  etoken_available NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (etoken_available >= 0),
  etoken_escrow    NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (etoken_escrow    >= 0),
  lkr_milli        BIGINT        NOT NULL DEFAULT 0 CHECK (lkr_milli        >= 0),
  version          INT           NOT NULL DEFAULT 0,   -- optimistic lock
  updated_at       TIMESTAMPTZ   NOT NULL DEFAULT now()
);

-- Settlement transfer with optimistic concurrency control.
CREATE OR REPLACE FUNCTION transfer_etokens(
  from_acct UUID, to_acct UUID, qty NUMERIC
) RETURNS VOID AS $$
DECLARE v INT;
BEGIN
  SELECT version INTO v FROM token_balances
   WHERE account_id = from_acct FOR UPDATE;

  UPDATE token_balances
     SET etoken_available = etoken_available - qty,
         version = version + 1, updated_at = now()
   WHERE account_id = from_acct AND version = v AND etoken_available >= qty;
  IF NOT FOUND THEN RAISE EXCEPTION 'insufficient or contested balance'; END IF;

  UPDATE token_balances
     SET etoken_available = etoken_available + qty,
         version = version + 1, updated_at = now()
   WHERE account_id = to_acct;
END; $$ LANGUAGE plpgsql;`,
    notes: [
      "Non-negative CHECK constraints make overdrafts structurally impossible; escrow is a first-class column, not a memo field.",
      "version column gives the settlement worker conflict-free retries under peak-window concurrency (≈ 4k settlements/min target).",
    ],
  },
];
