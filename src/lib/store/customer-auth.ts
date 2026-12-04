/**
 * VANTA GARAGE — who may act on a customer's own record.
 *
 * A customer is either signed in on the web (session cookie) or is inside the
 * Telegram Mini App (verified X-Telegram-Init-Data). Both count, but only for
 * the customer they belong to: a verified Telegram user may change their own
 * record and nobody else's.
 */

import { readRequestCookie, SESSION_COOKIE, verifySessionToken } from "../auth.ts";
import { assertTelegramAuth } from "../telegram.ts";
import { getCustomerByPlatformIdentity } from "./customers.ts";

export async function canActAsCustomer(request: Request, customerId: number): Promise<boolean> {
  if (!Number.isInteger(customerId) || customerId <= 0) return false;

  const sessionUserId = verifySessionToken(readRequestCookie(request, SESSION_COOKIE), "store");
  if (sessionUserId === customerId) return true;

  // A forged or expired initData throws; treat that as "not this customer".
  let telegramUserId: number | null = null;
  try {
    telegramUserId = await assertTelegramAuth(request);
  } catch {
    return false;
  }
  if (telegramUserId === null) return false;

  const linked = await getCustomerByPlatformIdentity("telegram", String(telegramUserId));
  return linked !== null && Number(linked.customer.id) === customerId;
}
