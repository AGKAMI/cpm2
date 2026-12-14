/** FLEET LEDGER — quick chat over the Gemini vehicle log.
 * POST /api/fleet/vehicle-chat — answer "which account has X" from the log.
 *
 * Before answering, any still-unanalyzed images are pushed through the same
 * analysis the analyze route runs (capped), so the first question after images
 * land never answers from a stale log. The log itself is the only source for
 * the answer — no live catalogue lookup, no guessing.
 */

import { fail, ok, readJson } from "@/lib/route";
import { resolveFleetUser } from "@/lib/fleet-identity";
import { z } from "zod";
import { getFleetUpload, fleetContentTypeForFilename } from "@/lib/fleet-uploads";
import { listAllVehicleLogs, listUnanalyzedImages, upsertVehicleAnalysis } from "@/lib/service-turso";
import { analyzeVehicleImage, answerVehicleQuestion, geminiConfigured } from "@/lib/fleet-gemini";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  question: z.string().trim().min(2).max(500),
  /** Skip the catch-up analysis (the client already ran it). */
  skipCatchUp: z.boolean().optional(),
});

function filenameFromUrl(imageUrl: string): string {
  return imageUrl.split("/").filter(Boolean).pop() ?? "";
}

async function catchUpAnalysis(userId: number): Promise<number> {
  const pending = await listUnanalyzedImages(userId, 10);
  let done = 0;
  for (const item of pending) {
    try {
      const filename = filenameFromUrl(item.imageUrl);
      const stored = await getFleetUpload(filename);
      if (!stored) continue;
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
      done += 1;
    } catch {
      // One bad image must not sink the question — the log answers without it.
    }
  }
  return done;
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
            message: "Vehicle chat is not configured on this deployment yet.",
          },
        },
      });
    }

    const body = bodySchema.parse(await readJson(request));

    // Catch up so the answer never comes from a stale log (capped, best effort).
    let catchUp = 0;
    if (!body.skipCatchUp) catchUp = await catchUpAnalysis(userId);

    const log = await listAllVehicleLogs(userId);
    if (log.length === 0) {
      return ok({
        answer:
          "No vehicles logged yet. Add images to your accounts, then run Analyze — Gemini logs every vehicle it sees and this chat answers from that log.",
        accountIds: [],
        logSize: 0,
        catchUp,
      });
    }

    const result = await answerVehicleQuestion(body.question, log);
    return ok({ ...result, logSize: log.length, catchUp });
  } catch (err) {
    return fail(err);
  }
}