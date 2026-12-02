/**
 * Tab-scoped UI state for an explicitly started admin session.
 *
 * Keep this separate from localStorage: the old localStorage flag was also
 * written just because a server role check succeeded, which let a recognized
 * but signed-out owner see privileged dock links before choosing Quick Login.
 * This marker only controls navigation UI; admin APIs still verify identity
 * independently on every request.
 */
const ADMIN_SESSION_KEY = "vanta_admin_session";

export const ADMIN_SESSION_EVENT = "vanta-admin-session";
export const CUSTOMER_SESSION_EVENT = "vanta-customer-session";

export function isAdminSessionActive(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(ADMIN_SESSION_KEY) === "true";
  } catch {
    return false;
  }
}

export function setAdminSessionActive(active: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (active) {
      window.sessionStorage.setItem(ADMIN_SESSION_KEY, "true");
    } else {
      window.sessionStorage.removeItem(ADMIN_SESSION_KEY);
    }
  } catch {
    // Storage can be disabled; the in-memory UI state is still updated by
    // the caller, and server-side admin checks remain authoritative.
  }
  window.dispatchEvent(new Event(ADMIN_SESSION_EVENT));
}

export function notifyCustomerSessionChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(CUSTOMER_SESSION_EVENT));
  }
}
