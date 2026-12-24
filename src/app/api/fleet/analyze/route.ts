/** FLEET LEDGER — manual image analysis backfill.
 * POST /api/fleet/analyze — runs Gemini over the caller's unanalyzed
 * account images in batches (existing images + anything uploaded before
 * this feature landed). Idempotent: an analyzed image is never revisited.
 */

import { fail, ok, readJson } from "@/lib/route";
import { resolveFleetUser } from "@/lib/fleet-identity";
import { z } from "zod";
import { analyzeUserImages } from "@/lib/fleet-image-analysis";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  maxBatches: z.number().int().min(1).max(10).optional().default(1),
});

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

    const body = bodySchema.parse(await readJson(request).catch(() => ({})));
    const result = await analyzeUserImages(userId, body.maxBatches ?? 1);
    return ok(result);
  } catch (err) {
    return fail(err);
  }
}