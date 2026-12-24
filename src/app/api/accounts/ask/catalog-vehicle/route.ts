import { fail, ok, readJson } from "@/lib/route";
import { resolveFleetUser } from "@/lib/fleet-identity";
import { getTursoDb } from "@/lib/db-turso";
import { carByCode } from "@/lib/car-catalog";
import { isGameType } from "@/lib/constants";

export const dynamic = "force-dynamic";

type Body = { imageIds?: unknown; vehicleCode?: unknown; game?: unknown };

/** Save one catalog vehicle choice to every selected photo owned by this user. */
export async function POST(request: Request) {
  try {
    const identity = await resolveFleetUser(request);
    if (!identity) return fail({ status: 401, body: { error: { code: "UNAUTHORIZED", message: "Sign in to update your photos." } } });
    const body = await readJson(request) as Body;
    const game = typeof body.game === "string" ? body.game : "";
    const vehicleCode = Number(body.vehicleCode);
    if (!isGameType(game)) return fail({ status: 400, body: { error: { code: "game_invalid", message: "Choose CPM1 or CPM2." } } });
    const vehicle = Number.isSafeInteger(vehicleCode) && vehicleCode > 0 ? carByCode(vehicleCode, game) : undefined;
    if (!vehicle) return fail({ status: 400, body: { error: { code: "catalog_vehicle_invalid", message: `Choose a vehicle from the ${game.toUpperCase()} catalog.` } } });
    if (!Array.isArray(body.imageIds)) return fail({ status: 400, body: { error: { code: "images_required", message: "Choose at least one photo." } } });
    const imageIds = [...new Set(body.imageIds.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))];
    if (!imageIds.length || imageIds.length !== body.imageIds.length) {
      return fail({ status: 400, body: { error: { code: "images_invalid", message: "Photo IDs must be unique positive integers." } } });
    }

    const db = await getTursoDb();
    const chunkSize = 300;
    // Validate the entire request before writing any selections.
    for (let offset = 0; offset < imageIds.length; offset += chunkSize) {
      const chunk = imageIds.slice(offset, offset + chunkSize);
      const placeholders = chunk.map(() => "?").join(",");
      const owned = await db.execute({
        sql: `SELECT i.id FROM fleet_account_images i JOIN accounts a ON a.id = i.account_id
               WHERE a.user_id = ? AND a.game = ? AND i.id IN (${placeholders})`,
        args: [identity.userId, game, ...chunk],
      });
      if (owned.rows.length !== chunk.length) {
        return fail({ status: 404, body: { error: { code: "photo_not_found", message: "One or more photos are not on your accounts in that game's catalog." } } });
      }
    }

    for (let offset = 0; offset < imageIds.length; offset += chunkSize) {
      const chunk = imageIds.slice(offset, offset + chunkSize);
      const placeholders = chunk.map(() => "?").join(",");
      // Preserve the saved model even when analysis has not yet created a row.
      await db.execute({
        sql: `INSERT OR IGNORE INTO fleet_image_analysis (image_id, account_id, status)
              SELECT i.id, i.account_id, 'pending'
                FROM fleet_account_images i JOIN accounts a ON a.id = i.account_id
               WHERE a.user_id = ? AND a.game = ? AND i.id IN (${placeholders})`,
        args: [identity.userId, game, ...chunk],
      });
      await db.execute({
        sql: `UPDATE fleet_image_analysis
                 SET selected_vehicle_code = ?, selected_vehicle_game = ?
               WHERE image_id IN (${placeholders}) AND EXISTS (
                 SELECT 1 FROM fleet_account_images i JOIN accounts a ON a.id = i.account_id
                  WHERE i.id = fleet_image_analysis.image_id AND a.user_id = ? AND a.game = ?
               )`,
        args: [vehicleCode, game, ...chunk, identity.userId, game],
      });
    }
    return ok({ ok: true, updated: imageIds.length, vehicle });
  } catch (error) {
    return fail(error);
  }
}
