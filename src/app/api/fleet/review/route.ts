/** FLEET LEDGER — inline review of one image's Gemini judgement.
 *
 * POST /api/fleet/review
 *   { imageId, patch?: { vehicleName?, brand?, bodyType?, colour?, livery?,
 *                        hdBadge?, stance?, catalogId? } }
 *
 * An empty patch = "confirm, the read was right". Any field present is
 * normalized server-side and re-linked deterministically. Ownership: the
 * image must belong to an account of the caller, else 404 (not 403 — the
 * existence of someone else's image is not leaked).
 */

import { fail, ok, readJson } from "@/lib/route";
import { resolveFleetUser } from "@/lib/fleet-identity";
import { rateLimited } from "@/lib/auth";
import { getFleetDb } from "@/lib/db-turso";
import { ensureCatalogSchema, reviewAnalysis } from "@/lib/fleet-catalog";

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

    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
      request.headers.get("x-real-ip") ||
      "local";
    if (rateLimited(`fleet:review:${ip}`)) {
      return fail({
        status: 429,
        body: { error: { code: "SLOW_DOWN", message: "Too many reviews - wait a minute." } },
      });
    }

    const body = (await readJson(request)) as {
      imageId?: number;
      patch?: Record<string, unknown>;
    };
    const imageId = Number(body?.imageId);
    if (!Number.isFinite(imageId) || imageId <= 0) {
      return fail({
        status: 400,
        body: { error: { code: "BAD_IMAGE", message: "imageId is required." } },
      });
    }

    const db = await getFleetDb();
    await ensureCatalogSchema(db);

    // Ownership join — one query, no existence oracle.
    const owned = await db.execute({
      sql: `SELECT an.image_id
            FROM fleet_image_analyses an
            JOIN accounts a ON a.id = an.account_id
            WHERE an.image_id = ?1 AND a.user_id = ?2
            LIMIT 1`,
      args: [imageId, userId],
    });
    if (owned.rows.length === 0) {
      return fail({
        status: 404,
        body: { error: { code: "IMAGE_NOT_FOUND", message: "No such image on your fleet." } },
      });
    }

    // Whitelist the patch keys — never pass arbitrary columns through.
    const raw = (body?.patch ?? {}) as Record<string, unknown>;
    const str = (k: string): string | undefined =>
      typeof raw[k] === "string" ? String(raw[k]) : undefined;
    const patch: Parameters<typeof reviewAnalysis>[2] = {};
    for (const key of ["vehicleName", "brand", "bodyType", "colour", "livery", "hdBadge", "stance"] as const) {
      const v = str(key);
      if (v !== undefined) patch[key] = v;
    }
    if (raw.catalogId !== undefined) {
      patch.catalogId = raw.catalogId === null ? null : Number(raw.catalogId);
    }

    const { link } = await reviewAnalysis(db, imageId, patch);

    const row = await db.execute({
      sql: `SELECT vehicle_name, brand, body_type, colour, livery, hd_badge, stance,
                   catalog_id, reviewed, reviewed_at
            FROM fleet_image_analyses WHERE image_id = ?1 LIMIT 1`,
      args: [imageId],
    });
    const cells = row.rows[0] ?? [];
    return ok({
      imageId,
      reviewed: true,
      catalogId: link?.catalogId ?? null,
      canonicalName: link?.canonicalName ?? null,
      row: {
        vehicleName: String(cells[0] ?? ""),
        brand: String(cells[1] ?? ""),
        bodyType: String(cells[2] ?? ""),
        colour: String(cells[3] ?? ""),
        livery: String(cells[4] ?? ""),
        hdBadge: String(cells[5] ?? ""),
        stance: String(cells[6] ?? ""),
        catalogId: cells[7] == null ? null : Number(cells[7]),
        reviewed: Number(cells[8] ?? 0) === 1,
        reviewedAt: String(cells[9] ?? ""),
      },
    });
  } catch (err) {
    return fail(err);
  }
}