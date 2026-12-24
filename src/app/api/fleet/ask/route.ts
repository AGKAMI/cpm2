import { fail, ok, readJson } from "@/lib/route";
import { resolveFleetUser } from "@/lib/fleet-identity";
import { rateLimited } from "@/lib/auth";
import { isFleetPhotoLookupIntent } from "@/lib/fleet-image-matching";
import {
  askFleetLedgerQuestion,
  fleetLedgerAccountContext,
  fleetVehicleSearchContext,
} from "@/lib/fleet-image-analysis";

export const dynamic = "force-dynamic";

type Body = { question?: unknown; history?: unknown; excludedImageIds?: unknown; game?: unknown };

/**
 * Compatibility endpoint for the compact Fleet chat UI, which posts to
 * /api/fleet/ask. Keep its response shape while using the current, owner-scoped
 * Fleet Ledger image and account records.
 */
export async function POST(request: Request) {
  try {
    const identity = await resolveFleetUser(request);
    if (!identity) {
      return fail({
        status: 401,
        body: { error: { code: "UNAUTHORIZED", message: "Sign in to search your fleet." } },
      });
    }

    const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim()
      || request.headers.get("x-real-ip")
      || "local";
    if (rateLimited(`fleet:ask:${ip}`)) {
      return fail({
        status: 429,
        body: { error: { code: "AUTH_SLOW_DOWN", message: "Too many questions. Wait a minute and try again." } },
      });
    }

    const body = (await readJson(request)) as Body;
    const question = typeof body.question === "string" ? body.question.trim() : "";
    if ((question.length < 3 && !isFleetPhotoLookupIntent(question)) || question.length > 500) {
      return fail({
        status: 400,
        body: { error: { code: "INVALID_QUESTION", message: "Ask a question between 3 and 500 characters." } },
      });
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
    const imageById = new Map(images.map((image) => [image.imageId, image]));
    const accountId = result.accountIds[0] ?? null;
    const evidence = result.imageIds
      .map((id) => imageById.get(id))
      .find((image) => image && (accountId === null || image.accountId === accountId))
      ?? result.imageIds.map((id) => imageById.get(id)).find((image) => image !== undefined);

    return ok({
      answer: result.answer,
      accountId,
      vehicleName: evidence?.vehicleName ?? "",
      evidenceImageId: evidence?.imageId ?? null,
      matchedCount: images.length,
      hasMore: result.hasMore ?? false,
    });
  } catch (error) {
    return fail(error);
  }
}
