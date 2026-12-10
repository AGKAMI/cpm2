/**
 * VANTA GARAGE — Audit logging.
 * Logs all state-changing operations for audit trail and compliance.
 */

import { getStoreDb } from "../store-db.ts";

export type AuditLogEntry = {
  id: number;
  actorPlatform: string | null;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  details: string;
  createdAt: string;
};

function rowToAuditLog(row: Record<string, unknown>): AuditLogEntry {
  return {
    id: Number(row.id),
    actorPlatform: String(row.actor_platform ?? ""),
    actorUserId: String(row.actor_user_id ?? ""),
    action: String(row.action),
    entityType: String(row.entity_type),
    entityId: String(row.entity_id ?? ""),
    details: String(row.details ?? "{}"),
    createdAt: String(row.created_at),
  };
}

/**
 * Writes one audit row. Column names must match vanta_audit_logs in
 * store-schema.ts (actor_platform, not actor_theme); a mismatch makes the
 * insert throw, which surfaces as a 500 on the route that logs.
 */
export async function logAction(
  actorPlatform: string | null,
  actorUserId: string | null,
  action: string,
  entityType: string,
  entityId: string | null,
  details: Record<string, unknown>,
): Promise<void> {
  const db = await getStoreDb();
  const now = new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO vanta_audit_logs (actor_platform, actor_user_id, action, entity_type, entity_id, details, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [actorPlatform, actorUserId, action, entityType, entityId ?? null, JSON.stringify(details), now],
  });
}