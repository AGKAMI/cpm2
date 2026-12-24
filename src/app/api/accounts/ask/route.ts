import { after } from "next/server";
import { fail, ok, readJson } from "@/lib/route";
import { resolveFleetUser } from "@/lib/fleet-identity";
import { getTursoDb } from "@/lib/db-turso";
import {
  analyzeFleetImageBatch,
  askFleetLedgerQuestion,
  fleetLedgerAccountContext,
  fleetVehicleSearchContext,
  importLegacyFleetImageAnalyses,
  FLEET_IMAGE_ANALYSIS_VERSION,
} from "@/lib/fleet-image-analysis";
import { rateLimited } from "@/lib/auth";
import { isFleetPhotoLookupIntent } from "@/lib/fleet-image-matching";

type Body = {
  question?: unknown;
  history?: unknown;
  excludedImageIds?: unknown;
  game?: unknown;
};

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const identity = await resolveFleetUser(request);
    if (!identity) return fail({ status: 401, body: { error: { code: "UNAUTHORIZED", message: "Sign in to search your fleet." } } });
    const db = await getTursoDb();
    await importLegacyFleetImageAnalyses(identity.userId);
    const result = await db.execute({
      sql: `SELECT
              SUM(CASE WHEN t.status = 'analyzed' THEN 1 ELSE 0 END) AS analyzed,
              SUM(CASE WHEN i.id IS NOT NULL AND (t.status IS NULL OR t.status IN ('pending', 'processing')) THEN 1 ELSE 0 END) AS pending,
              SUM(CASE WHEN t.status = 'analyzed' AND t.analysis_version < ${FLEET_IMAGE_ANALYSIS_VERSION} THEN 1 ELSE 0 END) AS refreshing,
              SUM(CASE WHEN t.status = 'failed' THEN 1 ELSE 0 END) AS failed,
              COUNT(i.id) AS total
            FROM accounts a
            LEFT JOIN fleet_account_images i ON i.account_id = a.id
            LEFT JOIN fleet_image_analysis t ON t.image_id = i.id
           WHERE a.user_id = ?`,
      args: [identity.userId],
    });
    const row = result.rows[0] ?? {};
    const status = { analyzed: Number(row.analyzed ?? 0), pending: Number(row.pending ?? 0), refreshing: Number(row.refreshing ?? 0), failed: Number(row.failed ?? 0), total: Number(row.total ?? 0) };
    // Opening the finder starts (or advances) the legacy-gallery backfill after
    // the status response. Claims in the worker prevent overlapping requests
    // from analysing the same photo twice.
    if (status.pending + status.refreshing > 0 && process.env.GEMINI_API_KEY?.trim()) {
      after(async () => {
        try {
          await analyzeFleetImageBatch(2);
        } catch (error) {
          console.error("[fleet-image-analysis] backfill pass failed", error);
        }
      });
    }
    return ok({ ...status, geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()) });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: Request) {
  try {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
    if (rateLimited(`fleet:vehicle-ask:${ip}`)) {
      return fail({ status: 429, body: { error: { code: "AUTH_SLOW_DOWN", message: "Too many questions. Wait a minute and try again." } } });
    }
    const identity = await resolveFleetUser(request);
    if (!identity) return fail({ status: 401, body: { error: { code: "UNAUTHORIZED", message: "Sign in to search your fleet." } } });
    const db = await getTursoDb();
    const body = (await readJson(request)) as Body;
    const question = typeof body.question === "string" ? body.question.trim() : "";
    if ((question.length < 3 && !isFleetPhotoLookupIntent(question)) || question.length > 500) {
      return fail({ status: 400, body: { error: { code: "INVALID_QUESTION", message: "Ask a question between 3 and 500 characters." } } });
    }
    const history = Array.isArray(body.history)
      ? body.history.slice(-8).flatMap((entry) => {
          if (!entry || typeof entry !== "object") return [];
          const item = entry as { role?: unknown; text?: unknown };
          if ((item.role !== "user" && item.role !== "assistant") || typeof item.text !== "string") return [];
          return [{ role: item.role as "user" | "assistant", text: item.text.slice(0, 500) }];
        })
      : [];
    const excludedImageIds = Array.isArray(body.excludedImageIds)
      ? body.excludedImageIds.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0).slice(0, 300)
      : [];
    const gameFilter = body.game === "cpm1" || body.game === "cpm2" ? body.game : "all";
    const [images, accounts] = await Promise.all([
      fleetVehicleSearchContext(identity.userId),
      fleetLedgerAccountContext(identity.userId),
    ]);
    const result = await askFleetLedgerQuestion(question, images, accounts, history, excludedImageIds, gameFilter);
    const byId = new Map(images.map((match) => [match.imageId, match]));
    const partialImageIds = new Set(result.partialImageIds ?? []);
    const matches = result.imageIds.flatMap((id) => {
      const match = byId.get(id);
      return match ? [{
        imageId: match.imageId,
        accountId: match.accountId,
        accountLabel: match.accountLabel,
        game: match.game,
        vehicleName: match.vehicleName,
        brandName: match.brandName ?? "",
        modelName: match.modelName ?? "",
        modelConfidence: match.modelConfidence ?? null,
        modelEvidence: match.modelEvidence ?? "",
        subjectType: match.subjectType ?? "",
        selectedVehicle: match.selectedVehicle ?? null,
        analysisVersion: match.analysisVersion ?? 0,
        displayDescription: (match.displayDescription || match.description).slice(0, 900),
        // Return the version-gated, safe display description instead of raw
        // analysis text; the search context applies the same safety filter.
        description: "",
        designNotes: "",
        confidence: match.confidence,
        imageUrl: match.imageUrl,
        partialMatch: partialImageIds.has(id),
      }] : [];
    });
    const accountsById = new Map(accounts.map((account) => [account.accountId, account]));
    const matchedAccounts = result.accountIds
      .map((id) => accountsById.get(id))
      .filter((account) => account !== undefined)
      .map(({ accountId, accountLabel, game, archived }) => ({ accountId, accountLabel, game, archived }));
    const coverageResult = await db.execute({
      sql: `SELECT COUNT(i.id) AS total,
              SUM(CASE WHEN t.status = 'analyzed' THEN 1 ELSE 0 END) AS analyzed,
              SUM(CASE WHEN i.id IS NOT NULL AND (t.status IS NULL OR t.status IN ('pending', 'processing')) THEN 1 ELSE 0 END) AS pending,
              SUM(CASE WHEN t.status = 'analyzed' AND t.analysis_version < ${FLEET_IMAGE_ANALYSIS_VERSION} THEN 1 ELSE 0 END) AS refreshing,
              SUM(CASE WHEN t.status = 'failed' THEN 1 ELSE 0 END) AS failed
            FROM accounts a
            LEFT JOIN fleet_account_images i ON i.account_id = a.id
            LEFT JOIN fleet_image_analysis t ON t.image_id = i.id
           WHERE a.user_id = ?`,
      args: [identity.userId],
    });
    const coverage = coverageResult.rows[0] ?? {};
    return ok({ answer: result.answer, matches, accounts: matchedAccounts, hasMore: result.hasMore ?? false, coverage: {
      analyzed: Number(coverage.analyzed ?? 0), pending: Number(coverage.pending ?? 0),
      refreshing: Number(coverage.refreshing ?? 0), failed: Number(coverage.failed ?? 0), total: Number(coverage.total ?? 0),
    } });
  } catch (error) {
    return fail(error);
  }
}
