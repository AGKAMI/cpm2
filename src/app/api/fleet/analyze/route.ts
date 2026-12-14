/** FLEET LEDGER — Gemini analysis of account images.
 * POST /api/fleet/analyze — analyse the next batch of unlogged images.
 *
 * The chat route and the gallery call this after uploads and on demand; each
 * call walks the caller's unanalyzed images (newest-log gap, capped) through
 * Gemini and writes the vehicle log. Idempotent: an analyzed image is never
 * revisited, and a re-analysis overwrites rather than duplicates.
 */

import { fail, ok, readJson } from "@/lib/route";
import { resolveFleetUser } from "@/lib/fleet-identity";
import { z } from "zod";
import { getFleetUpload, fleetContentTypeForFilename } from "@/lib/fleet-uploads";
import {
  listUnanalyzedImages,
  upsertVehicleAnalysis,
} from "@/lib/service-turso";
import { analyzeVehicleImage, geminiConfigured } from "@/lib/fleet-gemini";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  /** Cap per call — keeps a serverless response inside its time budget. */
  limit: z.number().int().min(1).max(20).optional(),
  /** Only this account's images (the gallery's "analyze this account"). */
  accountId: z.number().int().optional(),
});

/** "/api/accounts/12/images/<uuid>.jpg" → "<uuid>.jpg" */
function filenameFromUrl(imageUrl: string): string {
  return imageUrl.split("/").filter(Boolean).pop() ?? "";
}

export async function POST(request: Request) {
  try {
    const identity = await resolveFleetUser(request);
    const userId = identity?.userId;
    if (!userId) {
      return fail({
        status: 401,
        body: { error: { code: "UNAUTHENTICATED", message: "Sign in to the fleet ledger first." } },
      });
    }
    if (!geminiConfigured()) {
      return fail({
        status: 503,
        body: {
          error: {
            code: "GEMINI_NOT_CONFIGURED",
            message: "Vehicle analysis is not configured on this deployment yet.",
          },
        },
      });
    }

    const body = bodySchema.parse(await readJson(request).catch(() => ({})));
    const pending = await listUnanalyzedImages(userId, body.limit ?? 10);
    const queue = body.accountId
      ? pending.filter((p) => p.accountId === body.accountId)
      : pending;

    const results: Array<{ accountId: number; imageUrl: string; vehicleName: string }> = [];
    const failures: Array<{ imageUrl: string; message: string }> = [];

    for (const item of queue) {
      try {
        const filename = filenameFromUrl(item.imageUrl);
        const stored = await getFleetUpload(filename);
        if (!stored) {
          failures.push({ imageUrl: item.imageUrl, message: "image bytes not found" });
          continue;
        }
        const analysis = await analyzeVehicleImage(
          stored.buffer.toString("base64"),
          stored.contentType || fleetContentTypeForFilename(filename),
        );
        await upsertVehicleAnalysis({
          accountId: item.accountId,
          imageUrl: item.imageUrl,
          vehicleName: analysis.vehicleName,
          description: analysis.description,
          model: "gemini-2.5-flash",
        });
        results.push({ accountId: item.accountId, imageUrl: item.imageUrl, vehicleName: analysis.vehicleName });
      } catch (err) {
        failures.push({
          imageUrl: item.imageUrl,
          message: err instanceof Error ? err.message : "analysis failed",
        });
      }
    }

    return ok({ analyzed: results.length, failed: failures.length, results, failures });
  } catch (err) {
    return fail(err);
  }
}