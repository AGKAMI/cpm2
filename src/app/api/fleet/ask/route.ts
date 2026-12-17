/** FLEET LEDGER — Quick chat ("which account has <car>?").
 *
 * POST /api/fleet/ask  { question: string }
 * Answers from the Gemini analysis rows logged for every image on the
 * caller's own accounts. No vehicle knowledge leaves the fleet inventory;
 * the key is server-side only.
 */

import { fail, ok, readJson } from "@/lib/route";
import { resolveFleetUser } from "@/lib/fleet-identity";
import { rateLimited } from "@/lib/auth";
import { askFleetQuestion, type FleetFilters } from "@/lib/fleet-image-analysis";

export const dynamic = "force-dynamic";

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

    // Same abuse guard shape as the other LLM-facing routes.
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
      request.headers.get("x-real-ip") ||
      "local";
    if (rateLimited(`fleet:ask:${ip}`)) {
      return fail({
        status: 429,
        body: { error: { code: "SLOW_DOWN", message: "Too many questions - wait a minute." } },
      });
    }

    const body = (await readJson(request)) as {
          question?: string;
          filters?: FleetFilters;
        };
        const question = String(body?.question ?? "").trim();
        const filters = body?.filters ?? {};
        const hasFilters =
          (filters.brands?.length ?? 0) > 0 ||
          (filters.bodyTypes?.length ?? 0) > 0 ||
          (filters.colours?.length ?? 0) > 0 ||
          (filters.stances?.length ?? 0) > 0 ||
          Boolean(filters.hdBadge);
        if (question.length < 2 && !hasFilters) {
          return fail({
            status: 400,
            body: { error: { code: "EMPTY_QUESTION", message: "Describe the vehicle you're looking for." } },
          });
        }

        const result = await askFleetQuestion(userId, question, filters);
        return ok(result);
  } catch (err) {
    return fail(err);
  }
}