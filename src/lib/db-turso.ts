import { LIMITS, MAX_CARS, type GameType } from "./constants.ts";
import { Agent, fetch as undiciFetch } from "undici";
import { splitSqlStatements } from "./sql.ts";

/**
 * Long-lived keep-alive agent for Turso. Node's default pool closes idle
 * connections after ~4s; from this network a fresh TCP+TLS handshake to the
 * DB region costs ~1s+, so every page visit that follows a >4s gap paid it
 * again. 60s idle timeout keeps the pool hot between page loads.
 */
let _tursoAgent: Agent | null = null;
function tursoDispatcher(): Agent {
  if (!_tursoAgent) {
    _tursoAgent = new Agent({
      keepAliveTimeout: 60_000,
      keepAliveMaxTimeout: 120_000,
      connections: 16,
    });
  }
  return _tursoAgent;
}

export type UserRow = {
  id: number;
  email: string;
  password_hash: string;
  telegram_user_id: number | null;
  created_at: string;
  updated_at: string;
};

export type AccountRow = {
  id: number;
  user_id: number | null;
  email: string;
  password_enc: string;
  cash: number;
  coins: number;
  cars: number;
  base_slots: number;
  slots: number;
  notes: string;
  archived: number;
  coins_spent_on_cars: number;
  /** Which Car Parking Multiplayer title this account belongs to. */
  game: GameType;
  /** CPM2 only: the account owns the purchasable second garage (R299.99). */
  new_garage: number;
  created_at: string;
  updated_at: string;
};

export type EventRow = {
  id: number;
  account_id: number | null;
  account_email: string;
  type: string;
  summary: string;
  changes: string;
  created_at: string;
};

const ACCOUNT_COLUMNS = `
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER REFERENCES users(id) ON DELETE CASCADE,
  email        TEXT    NOT NULL,
  password_enc TEXT    NOT NULL,
  cash         INTEGER NOT NULL DEFAULT 0,
  coins        INTEGER NOT NULL DEFAULT 0,
  cars         INTEGER NOT NULL DEFAULT 0,
  base_slots   INTEGER NOT NULL DEFAULT 20,
  slots        INTEGER NOT NULL DEFAULT 0,
  notes        TEXT    NOT NULL DEFAULT '',
  archived     INTEGER NOT NULL DEFAULT 0,
  coins_spent_on_cars INTEGER NOT NULL DEFAULT 0,
  game         TEXT    NOT NULL DEFAULT 'cpm2',
  new_garage   INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT    NOT NULL,
  updated_at   TEXT    NOT NULL,
  CHECK (length(email) > 2 AND length(email) <= 254),
  CHECK (cash >= 0 AND cash <= 50000000),
  CHECK (coins >= 0 AND coins <= 500000),
  CHECK (base_slots >= 0 AND base_slots <= 999),
  CHECK (cars >= 0 AND cars <= CASE WHEN game = 'cpm1'
      THEN ${MAX_CARS}
      ELSE base_slots + slots + new_garage * ${LIMITS.NEW_GARAGE_SLOTS} END),
  CHECK (slots >= 0 AND slots <= ${LIMITS.MAX_COIN_SLOTS}),
  CHECK (new_garage IN (0, 1)),
  CHECK (coins_spent_on_cars >= 0),
  CHECK (game IN ('cpm1', 'cpm2')),
  CHECK (game <> 'cpm1' OR (base_slots = 0 AND slots = 0 AND new_garage = 0))
`;

const CAR_TABLE_COLUMNS = `
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL,
  car_code   INTEGER NOT NULL,
  game       TEXT    NOT NULL DEFAULT 'cpm2',
  notes      TEXT    NOT NULL DEFAULT '',
  created_at TEXT    NOT NULL,
  CHECK (car_code >= 0 AND car_code <= 9999),
  CHECK (game IN ('cpm1', 'cpm2')),
  FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
`;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  email        TEXT    NOT NULL,
  password_hash TEXT   NOT NULL,
  telegram_user_id INTEGER,
  created_at   TEXT    NOT NULL,
  updated_at   TEXT    NOT NULL,
  CHECK (length(email) > 2 AND length(email) <= 254)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email
  ON users (email COLLATE NOCASE);

-- A Telegram id identifies at most one console user. Without this index the
-- same Telegram id could be bound to several accounts and
-- getUserByTelegramId() returned whichever duplicate came back first. The
-- partial index ignores the NULL column of unbound users.
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_telegram
  ON users (telegram_user_id) WHERE telegram_user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS accounts (${ACCOUNT_COLUMNS});

CREATE INDEX IF NOT EXISTS idx_accounts_user_id
  ON accounts (user_id);

CREATE INDEX IF NOT EXISTS idx_accounts_email_user
  ON accounts (user_id, email COLLATE NOCASE);

CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_email_user_unique
  ON accounts (user_id, email COLLATE NOCASE) WHERE user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS account_events (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id    INTEGER,
  account_email TEXT    NOT NULL,
  type          TEXT    NOT NULL,
  summary       TEXT    NOT NULL DEFAULT '',
  changes       TEXT    NOT NULL DEFAULT '{}',
  created_at    TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_account_events_created
  ON account_events (created_at DESC);

CREATE TABLE IF NOT EXISTS account_trophies (
  account_id INTEGER NOT NULL,
  class      TEXT    NOT NULL,
  gold       INTEGER NOT NULL DEFAULT 0,
  silver     INTEGER NOT NULL DEFAULT 0,
  bronze     INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT    NOT NULL,
  PRIMARY KEY (account_id, class),
  CHECK (gold >= 0 AND gold <= 999),
  CHECK (silver >= 0 AND silver <= 999),
  CHECK (bronze >= 0 AND bronze <= 999)
);

CREATE INDEX IF NOT EXISTS idx_account_trophies_class
  ON account_trophies (class);

CREATE TABLE IF NOT EXISTS account_cars (${CAR_TABLE_COLUMNS});

CREATE INDEX IF NOT EXISTS idx_account_cars_account
  ON account_cars (account_id);

CREATE TABLE IF NOT EXISTS trade_prices (
  game       TEXT    NOT NULL,
  code       INTEGER NOT NULL,
  kind       TEXT    NOT NULL,
  price      REAL    NOT NULL,
  updated_at TEXT    NOT NULL,
  PRIMARY KEY (game, code),
  CHECK (game IN ('cpm1', 'cpm2')),
  CHECK (kind IN ('paid', 'coin', 'cash')),
  CHECK (price >= 0)
);

CREATE TABLE IF NOT EXISTS trade_rates (
  key   TEXT PRIMARY KEY,
  value REAL NOT NULL,
  CHECK (value >= 0)
);

CREATE TABLE IF NOT EXISTS fleet_account_images (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL,
  image_url  TEXT    NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_cover   INTEGER NOT NULL DEFAULT 0,
  uploaded_at TEXT   NOT NULL,
  FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_fleet_account_images_account ON fleet_account_images (account_id);

CREATE TABLE IF NOT EXISTS fleet_image_analysis (
  image_id     INTEGER PRIMARY KEY,
  account_id   INTEGER NOT NULL,
  status       TEXT    NOT NULL DEFAULT 'pending',
  vehicle_name TEXT    NOT NULL DEFAULT '',
  brand_name   TEXT    NOT NULL DEFAULT '',
  model_name   TEXT    NOT NULL DEFAULT '',
  model_confidence REAL,
  model_evidence TEXT   NOT NULL DEFAULT '',
  subject_type TEXT    NOT NULL DEFAULT '',
  selected_vehicle_code INTEGER,
  selected_vehicle_game TEXT,
  description  TEXT    NOT NULL DEFAULT '',
  design_notes TEXT    NOT NULL DEFAULT '',
  confidence   REAL,
  analysis_version INTEGER NOT NULL DEFAULT 0,
  analyzed_at  TEXT,
  error        TEXT    NOT NULL DEFAULT '',
  FOREIGN KEY (image_id) REFERENCES fleet_account_images(id) ON DELETE CASCADE,
  FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,
  CHECK (status IN ('pending', 'processing', 'analyzed', 'failed'))
);

CREATE INDEX IF NOT EXISTS idx_fleet_image_analysis_status ON fleet_image_analysis (status, analyzed_at);
CREATE INDEX IF NOT EXISTS idx_fleet_image_analysis_account ON fleet_image_analysis (account_id);

CREATE TABLE IF NOT EXISTS fleet_uploads (
  filename     TEXT    PRIMARY KEY,
  data_base64  TEXT    NOT NULL,
  content_type TEXT    NOT NULL DEFAULT 'image/jpeg',
  size_bytes   INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_account_cars_game
  ON account_cars (account_id, game);

CREATE INDEX IF NOT EXISTS idx_accounts_game
  ON accounts (game);
`;

/**
 * Lightweight libSQL client wrapper that speaks the Turso /v2/pipeline
 * endpoint via fetch. This avoids the @libsql/client Hrana stream quirk that
 * returns HTTP 400 on this host.
 */
export class TursoHttpClient {
  private url: string;
  private token: string;

  constructor(url: string, token: string) {
    this.url = url;
    this.token = token;
  }

  // Convert JS values to Hrana format expected by Turso /v2/pipeline
  private toHranaValue(v: unknown): { type: string; value: string | null } {
    if (typeof v === "bigint") return { type: "integer", value: v.toString() };
    if (typeof v === "number") {
      if (Number.isInteger(v)) return { type: "integer", value: v.toString() };
      return { type: "float", value: v.toString() };
    }
    if (typeof v === "string") return { type: "text", value: v };
    if (typeof v === "boolean") return { type: "integer", value: v ? "1" : "0" };
    if (v === null || v === undefined) return { type: "null", value: null };
        // Pre-typed Hrana args ({ type: "text", value: "x" }) pass through with
        // their type intact. Without this branch every typed arg stringifies to
        // "[object Object]" and every LIKE '%...%' matches nothing - silently.
        if (typeof v === "object" && typeof (v as { type?: unknown }).type === "string") {
          const typed = v as { type: string; value?: unknown };
          return {
            type: typed.type,
            value: typed.value === null || typed.value === undefined ? null : String(typed.value),
          };
        }
        return { type: "text", value: String(v) };
  }

  async execute(
      sqlOrStmt: string | { sql: string; args: unknown[] },
      args?: unknown[],
    ): Promise<{
      cols: string[];
      rows: Record<string, unknown>[];
      affectedRowCount: number;
      lastInsertRowid: number | null;
    }> {
      let sql: string;
      let stmtArgs: unknown[];
      if (typeof sqlOrStmt === "string") {
        sql = sqlOrStmt;
        stmtArgs = args || [];
      } else {
        sql = sqlOrStmt.sql;
        stmtArgs = sqlOrStmt.args || [];
      }
      const hranaArgs = stmtArgs.map((v) => this.toHranaValue(v));
      const resp = await undiciFetch(`${this.url}/v2/pipeline`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          requests: [{ type: "execute", stmt: { sql, args: hranaArgs } }],
        }),
        dispatcher: tursoDispatcher(),
      } as Parameters<typeof undiciFetch>[1]);
      if (!resp.ok) {
        throw new Error(`Turso HTTP ${resp.status}: ${await resp.text()}`);
      }
      // undici's Response.json() is typed `unknown` (DOM's is `any`) — narrow it once.
      const data = (await resp.json()) as {
        results?: {
          type: string;
          response: {
            result: {
              cols: { name: string }[];
              rows: { value: unknown }[][];
              affected_row_count?: number;
              last_insert_rowid?: number | null;
            };
          };
        }[];
      };
      const result = data.results?.[0];
      if (!result || result.type !== "ok") {
        throw new Error(`Turso error: ${JSON.stringify(data)}`);
      }
      const res = result.response.result;
      return {
        cols: res.cols.map((c: { name: string }) => c.name),
        rows: res.rows.map((r: { value: unknown }[]) =>
          Object.fromEntries(
            r.map((v: { value: unknown }, i: number) => [res.cols[i].name, v.value]),
          ),
        ),
        affectedRowCount: res.affected_row_count ?? 0,
        lastInsertRowid: res.last_insert_rowid ?? null,
      };
  }

  /**
   * Execute multiple raw SQL statements in one batch.
   * INTERNAL USE ONLY — applies the schema on first client creation.
   * Do not pass user-supplied SQL; all data mutations must use parameterized execute() calls.
   */
  async batch(sqls: string[]): Promise<void> {
      const resp = await undiciFetch(`${this.url}/v2/pipeline`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          requests: sqls.map((s) => ({ type: "execute", stmt: { sql: s, args: [] } })),
        }),
        dispatcher: tursoDispatcher(),
      } as Parameters<typeof undiciFetch>[1]);
    if (!resp.ok) {
      throw new Error(`Turso batch HTTP ${resp.status}: ${await resp.text()}`);
    }
    // A pipeline can answer 200 even when individual statements fail. The
    // schema batch used to ignore those errors, leaving a half-created
    // database while every later query appeared to boot "successfully".
    const data = (await resp.json()) as {
      results?: { type: string; error?: { message?: string } }[];
    };
    const failed = data.results?.find((result) => result.type !== "ok");
    if (failed) {
      throw new Error(`Turso batch failed: ${failed.error?.message ?? JSON.stringify(failed)}`);
    }
  }
}

function getTursoUrl(): string {
  const url = process.env.TURSO_DATABASE_URL;
  if (!url) throw new Error("TURSO_DATABASE_URL not set");
  // Normalize libsql:// to https:// for the HTTP endpoint
  return url.replace(/^libsql:\/\//, "https://");
}

function getTursoToken(): string {
  const token = process.env.TURSO_AUTH_TOKEN;
  if (!token) throw new Error("TURSO_AUTH_TOKEN not set");
  return token;
}

export async function createTursoClient(): Promise<TursoHttpClient> {
  // Cache the boot PROMISE on globalThis — module-level singletons are
  // per-route-bundle in the Next server, and a plain result cache lets two
  // concurrent first-queries race the schema batch. A shared promise means
  // every caller awaits the same single boot.
  const g = globalThis as typeof globalThis & { __cpm2TursoHttp?: Promise<TursoHttpClient> };
  if (g.__cpm2TursoHttp) return g.__cpm2TursoHttp;
  g.__cpm2TursoHttp = (async () => {
    const client = new TursoHttpClient(getTursoUrl(), getTursoToken());
    // Apply schema (idempotent — IF NOT EXISTS everywhere)
    await client.batch(
      splitSqlStatements(SCHEMA),
    );

    // Migration: existing databases created before the multi-user change have no
    // `user_id` column on accounts. Add it if missing (SQLite ALTER TABLE is
    // additive only — we add nullable, then service layer backfills on first use).
    try {
      const probe = await client.execute({
        sql: `PRAGMA table_info(accounts)`,
        args: [],
      });
      const columns = probe.rows.map((r) => r.name);
      if (!columns.includes("user_id")) {
        await client.execute({
          sql: `ALTER TABLE accounts ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE CASCADE`,
          args: [],
        });
      }
    } catch {
      // Probe failure means the table didn't exist yet — SCHEMA above created it
      // with user_id included, so nothing to migrate.
    }

    // Add structured make/model evidence and user-selected catalog mappings to
    // existing galleries. Older model labels remain unconfirmed until refreshed.
    try {
      const analysisColumns = await client.execute({ sql: `PRAGMA table_info(fleet_image_analysis)`, args: [] });
      const existing = new Set(analysisColumns.rows.map((row) => String(row.name)));
      const migrations: Array<[string, string]> = [
        ["analysis_version", "INTEGER NOT NULL DEFAULT 0"],
        ["brand_name", "TEXT NOT NULL DEFAULT ''"],
        ["model_name", "TEXT NOT NULL DEFAULT ''"],
        ["model_confidence", "REAL"],
        ["model_evidence", "TEXT NOT NULL DEFAULT ''"],
        ["subject_type", "TEXT NOT NULL DEFAULT ''"],
        ["selected_vehicle_code", "INTEGER"],
        ["selected_vehicle_game", "TEXT"],
      ];
      for (const [name, definition] of migrations) {
        if (!existing.has(name)) {
          await client.execute({ sql: `ALTER TABLE fleet_image_analysis ADD COLUMN ${name} ${definition}`, args: [] });
        }
      }
    } catch {
      // The idempotent schema above creates this table for new databases.
    }

    return client;
  })();
  g.__cpm2TursoHttp.catch(() => {
    // A failed boot (transient network, config not yet injected) must not
    // poison the process: drop the rejected promise so the next caller
    // retries instead of re-throwing the same error forever.
    g.__cpm2TursoHttp = undefined;
  });
  return g.__cpm2TursoHttp;
}

let _client: TursoHttpClient | null = null;

export async function getTursoDb(): Promise<TursoHttpClient> {
  if (_client) return _client;
  _client = await createTursoClient();
  return _client;
}

/** Alias used by the fleet image-analysis module. */
export const getFleetDb = getTursoDb;
