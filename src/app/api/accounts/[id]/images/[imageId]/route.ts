/** FLEET LEDGER — Single account image.
 * GET    /api/accounts/[id]/images/[imageId]?serve=1 — serve image binary
 * GET    /api/accounts/[id]/images/[imageId] — image metadata
 * PATCH  /api/accounts/[id]/images/[imageId] — set cover (body: { isCover: boolean })
 * DELETE /api/accounts/[id]/images/[imageId] — delete image
 */

import { fail, ok } from "@/lib/route";
import { resolveFleetUser } from "@/lib/fleet-identity";
import { parseId } from "@/lib/http";
import { getTursoDb } from "@/lib/db-turso";
import { carByCode } from "@/lib/car-catalog";
import { isGameType } from "@/lib/constants";
import { readFile } from "fs/promises";
import { existsSync } from "fs";
import { join } from "path";
import { getFleetUpload } from "@/lib/fleet-uploads";
import {
  listAccountImages,
  removeAccountImage,
  setAccountCoverImage,
} from "@/lib/service-turso";

type RouteContext = {
  params: Promise<{ id: string; imageId: string }>;
};

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: RouteContext,
) {
  try {
    const identity = await resolveFleetUser(request);
    const userId = identity?.userId;
    const { id, imageId } = await context.params;
    const accountId = parseId(id);
    const url = new URL(request.url);
    const serve = url.searchParams.get("serve") === "1";

    // imageId comes in TWO forms: a numeric row id (the UI's delete/cover
    // calls) or the stored uuid filename (the imageUrl the gallery renders
    // directly in <img src>). parseId would 400 on a filename, which made
    // every uploaded image unviewable — match by filename when it is one.
    const isFilename = imageId.includes(".");
    // The caller's identity: listAccountImages is ownership-checked, and the
    // binary-serving path below skips a separate check — this is the gate.
    const images = await listAccountImages(accountId, userId);
    const image = isFilename
      ? images.find((img) => img.imageUrl.endsWith(`/${imageId}`))
      : images.find((img) => img.id === parseId(imageId));

    if (!image) {
      return fail({
        status: 404,
        body: { error: { code: "not_found", message: "Image not found on this account." } },
      });
    }

    if (serve || isFilename) {
      // Serve the actual image binary from public/uploads/fleet/. The file
      // name comes from the DB row (server-generated uuid), never from user
      // input, so there is no path-traversal surface here.
      const filename = image.imageUrl.split("/").pop();
      if (!filename) {
        return fail({
          status: 404,
          body: { error: { code: "not_found", message: "Image file not available." } },
        });
      }

      // DB-backed copy first — serverless deploys have a read-only FS and
      // never wrote the file to disk in the first place.
      const stored = await getFleetUpload(filename);
      if (stored) {
        return new Response(new Uint8Array(stored.buffer), {
          status: 200,
          headers: {
            "Content-Type": stored.contentType,
            "Cache-Control": "public, max-age=31536000, immutable",
          },
        });
      }

      // Fallback: files committed to git (public/uploads/fleet) and local dev writes.
      const filepath = join(process.cwd(), "public", "uploads", "fleet", filename);
      if (!existsSync(filepath)) {
        return fail({
          status: 404,
          body: { error: { code: "not_found", message: "Image file missing from disk." } },
        });
      }

      const ext = filename.split(".").pop()?.toLowerCase() ?? "";
      const contentType =
        ext === "png"
          ? "image/png"
          : ext === "jpg" || ext === "jpeg"
            ? "image/jpeg"
            : ext === "gif"
              ? "image/gif"
              : ext === "webp"
                ? "image/webp"
                : "application/octet-stream";

      const file = await readFile(filepath);
      return new Response(file, {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Cache-Control": "public, max-age=31536000, immutable",
        },
      });
    }

    return ok({ image });
  } catch (err) {
    return fail(err);
  }
}

export async function PATCH(
  request: Request,
  context: RouteContext,
) {
  try {
    const identity = await resolveFleetUser(request);
    if (!identity) return fail({ status: 401, body: { error: { code: "UNAUTHORIZED", message: "Sign in to update this photo." } } });
    const { id, imageId } = await context.params;
    const accountId = parseId(id);
    const imgId = parseId(imageId);
    const body = await request.json() as { isCover?: unknown; selectedVehicleCode?: unknown };
    const hasSelection = Object.prototype.hasOwnProperty.call(body, "selectedVehicleCode");

    if (body.isCover === undefined && !hasSelection) {
      return fail({ status: 400, body: { error: { code: "missing_field", message: "Provide isCover or selectedVehicleCode." } } });
    }
    if (body.isCover !== undefined && typeof body.isCover !== "boolean") {
      return fail({ status: 400, body: { error: { code: "invalid_field", message: "isCover must be a boolean." } } });
    }
    if (hasSelection) {
      const db = await getTursoDb();
      const owned = await db.execute({
        sql: `SELECT a.game FROM fleet_account_images i JOIN accounts a ON a.id = i.account_id
               WHERE i.id = ? AND i.account_id = ? AND a.user_id = ? LIMIT 1`,
        args: [imgId, accountId, identity.userId],
      });
      if (!owned.rows.length) {
        return fail({ status: 404, body: { error: { code: "not_found", message: "Photo not found on one of your accounts." } } });
      }
      const gameValue = String(owned.rows[0]?.game ?? "");
      if (!isGameType(gameValue)) {
        return fail({ status: 409, body: { error: { code: "catalog_unavailable", message: "This account has an unsupported vehicle catalog." } } });
      }
      const rawCode = body.selectedVehicleCode;
      const code = rawCode === null || rawCode === "" ? null : Number(rawCode);
      if (code !== null && (!Number.isSafeInteger(code) || code <= 0 || !carByCode(code, gameValue))) {
        return fail({ status: 400, body: { error: { code: "catalog_vehicle_invalid", message: `Choose a vehicle from the ${gameValue.toUpperCase()} catalog.` } } });
      }
      await db.execute({
        sql: `INSERT OR IGNORE INTO fleet_image_analysis (image_id, account_id, status) VALUES (?, ?, 'pending')`,
        args: [imgId, accountId],
      });
      await db.execute({
        sql: `UPDATE fleet_image_analysis SET selected_vehicle_code = ?, selected_vehicle_game = ? WHERE image_id = ? AND account_id = ?`,
        args: [code, code === null ? null : gameValue, imgId, accountId],
      });
    }

    if (body.isCover === true) await setAccountCoverImage(accountId, imgId, identity.userId);
    return ok({ ok: true });
  } catch (err) {
    return fail(err);
  }
}

export async function DELETE(
  request: Request,
  context: RouteContext,
) {
  try {
    const identity = await resolveFleetUser(request);
    const userId = identity?.userId;
    const { id, imageId } = await context.params;
    const accountId = parseId(id);
    const imgId = parseId(imageId);

    await removeAccountImage(accountId, imgId, userId);
    return ok({ ok: true });
  } catch (err) {
    return fail(err);
  }
}
