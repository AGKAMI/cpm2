import type {
  AccountSummary,
  ApiErrorBody,
  CarMatch,
  CarRecord,
  CarOwners,
  FleetEvent,
  FleetStats,
  GarageSummary,
  ImportReport,
  TradePrice,
  TradeRates,
  TrophyRecord,
  TrophySummary,
} from "./types.ts";
import type { GameType } from "./constants.ts";

export class ApiRequestError extends Error {
  status: number;
  code: string;
  fields?: Record<string, string>;

  constructor(message: string, status: number, code: string, fields?: Record<string, string>) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

/**
 * The raw initData string, when the console runs as a Telegram Mini App
 * (src/proxy.ts verifies its signature server-side). A browser outside
 * Telegram has none, and the API treats that as the trusted local context it
 * already is. Deliberately NOT imported from lib/telegram.ts — that file sits
 * behind the zod-dependant server layer and must never reach this bundle.
 */
const TELEGRAM_INIT_DATA_HEADER = "X-Telegram-Init-Data";

import { clientInitData } from "./client-initdata";

// In a desktop browser the official SDK empties window.Telegram.WebApp.initData,
// so read the initData captured from the URL hash first (see client-initdata.ts).
function telegramInitData(): string {
  return clientInitData();
}

async function request<T>(url: string, init?: RequestInit, timeoutMs = 8000): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const initData = telegramInitData();
  if (initData) headers.set(TELEGRAM_INIT_DATA_HEADER, initData);

  let controller: AbortController | null = null;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let response: Response;
  try {
    controller = new AbortController();
    // Per-call timeout — Gemini screenshot reads routinely run past 8s, so
    // identifyCar passes a wider window instead of aborting mid-read.
    timeoutId = setTimeout(() => controller?.abort(), timeoutMs);
    response = await fetch(url, { ...init, headers, signal: controller.signal });
  } catch {
    throw new ApiRequestError(
      "Cannot reach the server. Is it still running?",
      0,
      "NETWORK_ERROR",
    );
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const body = payload as ApiErrorBody | null;
    const code = body?.error?.code ?? "UNKNOWN_ERROR";
    throw new ApiRequestError(
      body?.error?.message ?? `Request failed — status ${response.status}.`,
      response.status,
      code,
      body?.error?.fields,
    );
  }

  return payload as T;
}

export const api = {
  list: (options: { archived?: boolean } = {}) =>
    request<{ accounts: AccountSummary[]; stats: FleetStats }>(
      options.archived ? "/api/accounts?archived=true" : "/api/accounts",
    ),
  listAll: () => request<{ accounts: AccountSummary[]; stats: FleetStats }>("/api/accounts?archived=include"),
  events: () => request<{ events: FleetEvent[] }>("/api/events"),
  create: (payload: unknown) =>
    request<{ account: AccountSummary }>("/api/accounts", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  update: (id: number, payload: unknown) =>
    request<{ account: AccountSummary }>(`/api/accounts/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  archive: (id: number) =>
    request<{ archived: { id: number; email: string } }>(`/api/accounts/${id}`, {
      method: "DELETE",
    }),
  /** Permanent delete — destroys the row and its data, unlike archive. */
  purge: (id: number) =>
    request<{ purged: boolean; id: number; email: string }>(`/api/accounts/${id}/purge`, {
      method: "DELETE",
    }),
  restore: (id: number) =>
    request<{ account: AccountSummary }>(`/api/accounts/${id}/restore`, { method: "POST" }),
  importAccounts: (payload: unknown, format: "json" | "csv" = "json") =>
    request<{ import: ImportReport }>(`/api/accounts/import?format=${format}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  importCsv: (csv: string) =>
    request<{ import: ImportReport }>("/api/accounts/import?format=csv", {
      method: "POST",
      body: JSON.stringify({ csv }),
    }),
  buySlots: (id: number, count: number) =>
    request<{ account: AccountSummary }>(`/api/accounts/${id}/slots`, {
      method: "POST",
      body: JSON.stringify({ count }),
    }),
  reveal: (id: number) =>
    request<{ id: number; email: string; password: string }>(`/api/accounts/${id}/password`),
  trophies: (id: number) =>
    request<{ trophies: TrophyRecord[]; summary: TrophySummary }>(`/api/accounts/${id}/trophies`),
  setTrophies: (id: number, payload: { class: string; gold: number; silver: number; bronze: number }) =>
    request<{ trophy: TrophyRecord; summary: TrophySummary }>(`/api/accounts/${id}/trophies`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  fleetTrophies: () =>
    request<{
      accounts: TrophySummary[];
      totals: { gold: number; silver: number; bronze: number; total: number };
    }>("/api/trophies"),
  garage: (id: number) =>
    request<{ garage: GarageSummary }>(`/api/accounts/${id}/garage`),
  addCar: (id: number, payload: { carCode: number; notes?: string }) =>
    request<{ car: CarRecord; garage: GarageSummary }>(`/api/accounts/${id}/garage`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  removeCar: (id: number, carId: number) =>
    request<{ removed: number; carName: string; garage: GarageSummary }>(
      `/api/accounts/${id}/garage?carId=${carId}`,
      { method: "DELETE" },
    ),
  garages: () => request<{ garages: GarageSummary[] }>("/api/garages"),
  carOwners: (game: GameType, carCode: number) =>
    request<{ owners: CarOwners }>(`/api/cars/${game}/${carCode}/owners`),
  tradeRates: () => request<{ rates: TradeRates }>("/api/trade/rates"),
  setTradeRates: (payload: unknown) =>
    request<{ rates: TradeRates }>("/api/trade/rates", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  tradePrices: (game: GameType) => request<{ prices: TradePrice[] }>(`/api/trade/prices?game=${game}`),
  setTradePrice: (payload: unknown) =>
    request<{ price: TradePrice }>("/api/trade/prices", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deleteTradePrice: (game: GameType, code: number) =>
    request<{ deleted: boolean }>(`/api/trade/prices?game=${game}&code=${code}`, {
      method: "DELETE",
    }),
  identifyCar: (payload: { imageBase64: string; mimeType: string; game: GameType }) =>
    request<{ carName: string; matches: CarMatch[] }>(
      "/api/trade/identify",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
      35_000,
    ),

  /** Fleet Ledger: batch-analysis of unlogged account images. */
  fleetAnalyze: (payload?: { maxBatches?: number }) =>
    request<{
      analyzed: number;
      failed: number;
      errors: string[];
    }>("/api/fleet/analyze", { method: "POST", body: JSON.stringify(payload ?? {}) }),

  /** Fleet Ledger: ask "which account has <vehicle>?" from the vehicle log.
     * Optional category filters (brands / bodyTypes / colours / stances /
     * hdBadge) pre-filter the SQL before Gemini phrases the shortlist. */
    fleetAsk: (
      question: string,
      filters?: {
        brands?: string[];
        bodyTypes?: string[];
        colours?: string[];
        hdBadge?: string | null;
        stances?: string[];
      },
    ) =>
      request<{
        answer: string;
        vehicleName: string;
        matches: Array<{
          accountId: number;
          email: string;
          notes: string;
          game: string;
          vehicleName: string;
          description: string;
          brand: string;
          bodyType: string;
          colour: string;
          livery: string;
          hdBadge: string;
          stance: string;
          catalogId: number | null;
          evidenceImageId: number | null;
          evidenceImageUrl: string | null;
        }>;
        evidenceImageId: number | null;
        evidenceImageUrl: string | null;
        matchedCount: number;
      }>("/api/fleet/ask", {
        method: "POST",
        body: JSON.stringify({ question, filters }),
      }),

    /** Fleet Ledger: confirm or correct one image's Gemini judgement (inline review). */
    fleetReview: (
      imageId: number,
      patch?: {
        vehicleName?: string;
        brand?: string;
        bodyType?: string;
        colour?: string;
        livery?: string;
        hdBadge?: string;
        stance?: string;
        catalogId?: number | null;
      },
    ) =>
      request<{
        imageId: number;
        reviewed: boolean;
        catalogId: number | null;
        canonicalName: string | null;
        row: {
          vehicleName: string;
          brand: string;
          bodyType: string;
          colour: string;
          livery: string;
          hdBadge: string;
          stance: string;
          catalogId: number | null;
          reviewed: boolean;
          reviewedAt: string;
        };
      }>("/api/fleet/review", {
        method: "POST",
        body: JSON.stringify({ imageId, patch }),
      }),
  };
