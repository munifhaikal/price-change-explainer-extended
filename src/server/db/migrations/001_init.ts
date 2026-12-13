// Migration 001. Kept as a TypeScript string so it is bundled into the production build.
export default /* sql */ `
-- 001_init: the system's own database (never the legacy SAP database).
-- Money: exact decimal TEXT ('2.6400') with a currency column. Never REAL.
-- Dates: effective dates are ISO calendar days in Asia/Kuala_Lumpur; timestamps are UTC ISO-8601.

-- ---------- data imported from the legacy export files (read-only copies, re-runnable) ----------
CREATE TABLE import_runs (
  id            INTEGER PRIMARY KEY,
  started_at    TEXT NOT NULL,
  finished_at   TEXT,
  status        TEXT NOT NULL CHECK (status IN ('running', 'ok', 'failed')),
  exports_dir   TEXT,
  company_dir   TEXT,
  triggered_by  INTEGER,
  costing_date  TEXT,
  summary_json  TEXT,
  error         TEXT
);

CREATE TABLE suppliers (
  id            INTEGER PRIMARY KEY,
  vendor_code   TEXT UNIQUE,              -- SAP LIFNR without zeros; NULL when SAP does not know it
  name_key      TEXT NOT NULL UNIQUE,     -- matching key (vendor code or 'X-' + name)
  name          TEXT NOT NULL,
  country       TEXT,
  currency      TEXT,
  known_in_sap  INTEGER NOT NULL DEFAULT 0,
  sap_source    TEXT,
  updated_at    TEXT NOT NULL
);

CREATE TABLE items (
  material      TEXT PRIMARY KEY,         -- SAP MATNR without zeros
  description   TEXT NOT NULL DEFAULT '',
  uom           TEXT,
  known_in_sap  INTEGER NOT NULL DEFAULT 0,
  updated_at    TEXT NOT NULL
);

CREATE TABLE supplier_items (
  supplier_id   INTEGER NOT NULL REFERENCES suppliers(id),
  material      TEXT NOT NULL REFERENCES items(material),
  known_in_sap  INTEGER NOT NULL DEFAULT 0, -- SAP has a price record (info record) for the pair
  sap_per       INTEGER,
  in_price_list INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (supplier_id, material)
);

CREATE TABLE products (
  material         TEXT PRIMARY KEY,
  description      TEXT NOT NULL DEFAULT '',
  sap_costing_date TEXT,
  sap_total        TEXT,                  -- CS03 material cost total, MYR
  old_costing_date TEXT,
  old_total        TEXT,                  -- Old Product Bom material total, MYR
  old_fx_json      TEXT,                  -- rates used in last year's frozen costing
  old_source       TEXT,
  updated_at       TEXT NOT NULL
);

CREATE TABLE bom_lines (
  product       TEXT NOT NULL REFERENCES products(material),
  material      TEXT NOT NULL,
  item_no       TEXT,
  description   TEXT,
  qty           TEXT NOT NULL,
  uom           TEXT,
  sap_unit_cost TEXT,
  sap_value     TEXT,
  currency      TEXT,
  source_file   TEXT,
  source_row    INTEGER,
  PRIMARY KEY (product, material)
);

CREATE TABLE old_bom_lines (
  product       TEXT NOT NULL REFERENCES products(material),
  material      TEXT NOT NULL,
  description   TEXT,
  qty           TEXT,
  unit_cost     TEXT,
  value         TEXT,
  category      TEXT,
  source_file   TEXT,
  source_sheet  TEXT,
  source_row    INTEGER,
  PRIMARY KEY (product, material)
);

CREATE TABLE fx_rates (
  currency      TEXT NOT NULL,            -- MYR per 1 unit of currency
  valid_from    TEXT NOT NULL,
  rate          TEXT NOT NULL,
  source_row    INTEGER,
  PRIMARY KEY (currency, valid_from)
);

CREATE TABLE sap_price_conditions (
  id            INTEGER PRIMARY KEY,
  vendor_code   TEXT,
  material      TEXT,
  price         TEXT,
  currency      TEXT,
  per           INTEGER,
  valid_from    TEXT,
  valid_to      TEXT,
  source_row    INTEGER
);
CREATE INDEX sap_pc_pair ON sap_price_conditions (vendor_code, material);

-- The item manager's price history from the Excel price lists, with the remark for each change.
CREATE TABLE legacy_quotes (
  id            INTEGER PRIMARY KEY,
  supplier_id   INTEGER REFERENCES suppliers(id),
  supplier_text TEXT NOT NULL,
  material      TEXT NOT NULL,
  price         TEXT,
  old_price     TEXT,
  currency      TEXT,
  per           INTEGER,
  valid_from    TEXT,
  remark        TEXT NOT NULL DEFAULT '',
  pending       INTEGER NOT NULL DEFAULT 0, -- yellow row / no price: no reply yet
  after_costing INTEGER NOT NULL DEFAULT 0, -- dated after SAP's costing date (next year's offer)
  source_file   TEXT NOT NULL,
  source_sheet  TEXT NOT NULL,
  source_row    INTEGER NOT NULL,
  UNIQUE (source_file, source_sheet, source_row)
);
CREATE INDEX legacy_quotes_item ON legacy_quotes (material, valid_from);

CREATE TABLE import_flags (
  id            INTEGER PRIMARY KEY,
  run_id        INTEGER NOT NULL REFERENCES import_runs(id),
  kind          TEXT NOT NULL,
  material      TEXT,
  message       TEXT NOT NULL,
  source        TEXT
);

-- ---------- the new system ----------
CREATE TABLE users (
  id                    INTEGER PRIMARY KEY,
  email                 TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name                  TEXT NOT NULL,
  role                  TEXT NOT NULL CHECK (role IN ('supplier', 'item_manager', 'procurement', 'admin')),
  supplier_id           INTEGER REFERENCES suppliers(id),
  password_hash         TEXT NOT NULL,
  must_change_password  INTEGER NOT NULL DEFAULT 1,
  disabled              INTEGER NOT NULL DEFAULT 0,
  failed_logins         INTEGER NOT NULL DEFAULT 0,
  locked_until          TEXT,
  is_demo               INTEGER NOT NULL DEFAULT 0,
  created_at            TEXT NOT NULL,
  created_by            INTEGER,
  last_login_at         TEXT,
  CHECK ((role = 'supplier') = (supplier_id IS NOT NULL))
);

CREATE TABLE sessions (
  token_hash    TEXT PRIMARY KEY,         -- sha256 of the cookie value; the raw token is never stored
  user_id       INTEGER NOT NULL REFERENCES users(id),
  created_at    TEXT NOT NULL,
  expires_at    TEXT NOT NULL,
  last_seen_at  TEXT NOT NULL
);

CREATE TABLE submissions (
  id              INTEGER PRIMARY KEY,
  supplier_id     INTEGER NOT NULL REFERENCES suppliers(id),
  material        TEXT NOT NULL REFERENCES items(material),
  price           TEXT NOT NULL CHECK (typeof(price) = 'text'),
  currency        TEXT NOT NULL,
  per             INTEGER NOT NULL CHECK (per IN (1, 100, 1000)),
  effective_date  TEXT NOT NULL,
  reason          TEXT NOT NULL,
  reason_status   TEXT NOT NULL,          -- verdict of the reason judge at submission time
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn')),
  previous_price  TEXT,                   -- latest price for this supplier and item when submitted
  previous_currency TEXT,
  previous_per    INTEGER,
  change_pct      TEXT,                   -- per piece, in MYR at today's rate
  flagged         INTEGER NOT NULL DEFAULT 0,
  flag_reasons    TEXT NOT NULL DEFAULT '[]',
  submitted_by    INTEGER NOT NULL REFERENCES users(id),
  submitted_at    TEXT NOT NULL,
  client_key      TEXT NOT NULL UNIQUE,   -- idempotency key from the form: stops double-clicks
  reviewed_by     INTEGER REFERENCES users(id),
  reviewed_at     TEXT,
  review_reason   TEXT,
  sap_export_id   INTEGER REFERENCES sap_exports(id),
  sap_status      TEXT NOT NULL DEFAULT 'not_exported' CHECK (sap_status IN ('not_exported', 'exported', 'in_sap'))
);
CREATE INDEX submissions_supplier ON submissions (supplier_id, submitted_at);
CREATE INDEX submissions_status ON submissions (status);
-- one pending submission per supplier, item and effective date
CREATE UNIQUE INDEX submissions_one_pending ON submissions (supplier_id, material, effective_date) WHERE status = 'pending';

CREATE TABLE sap_exports (
  id            INTEGER PRIMARY KEY,
  created_at    TEXT NOT NULL,
  created_by    INTEGER NOT NULL REFERENCES users(id),
  file_name     TEXT NOT NULL,
  row_count     INTEGER NOT NULL,
  content       TEXT NOT NULL             -- the exact file the item manager downloaded
);

CREATE TABLE notifications (
  id            INTEGER PRIMARY KEY,
  user_id       INTEGER,                  -- one user, or NULL with a role
  role          TEXT,
  subject       TEXT NOT NULL,
  body          TEXT NOT NULL,
  link          TEXT,
  created_at    TEXT NOT NULL,
  read_at       TEXT
);

-- Append-only audit trail (PR-4). Each row also carries a hash of the previous row, so a
-- change made outside the application can be detected. Triggers below reject UPDATE and DELETE.
CREATE TABLE audit_log (
  id            INTEGER PRIMARY KEY,
  at            TEXT NOT NULL,
  actor_id      INTEGER,
  actor_label   TEXT NOT NULL,            -- e.g. 'user 4 (item_manager)' or 'system'
  action        TEXT NOT NULL,
  entity        TEXT NOT NULL,
  entity_id     TEXT,
  old_value     TEXT,
  new_value     TEXT,
  reason        TEXT,
  request_id    TEXT,
  ip            TEXT,
  prev_hash     TEXT NOT NULL,
  hash          TEXT NOT NULL
);
CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;

CREATE TABLE ai_calls (
  id              INTEGER PRIMARY KEY,
  at              TEXT NOT NULL,
  user_id         INTEGER,
  product         TEXT,
  prompt_version  TEXT NOT NULL,
  model           TEXT,
  input_tokens    INTEGER NOT NULL DEFAULT 0,
  output_tokens   INTEGER NOT NULL DEFAULT 0,
  cost_usd        TEXT NOT NULL DEFAULT '0',
  duration_ms     INTEGER NOT NULL DEFAULT 0,
  outcome         TEXT NOT NULL,           -- 'ok', 'fallback:<kind>', 'rate_limited', 'cost_cap'
  accepted        INTEGER NOT NULL DEFAULT 0,
  rejected        INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX ai_calls_at ON ai_calls (at);

CREATE TABLE app_settings (
  key           TEXT PRIMARY KEY,
  value         TEXT NOT NULL
);
`
