/**
 * Notification toggle authorization: a customer may change only their own
 * record, through either the web session cookie or their verified Telegram login.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cpm2-custauth-"));
process.env.CPM2_KEY_PATH = path.join(tmp, ".secret-key");
process.env.APP_PASSWORD = "test-passphrase-1234";
delete process.env.TELEGRAM_BOT_TOKEN;

const { SESSION_COOKIE, createSessionToken } = await import("../src/lib/auth.ts");
const { resetKeyCache } = await import("../src/lib/crypto.ts");
resetKeyCache?.();
const { canActAsCustomer } = await import("../src/lib/store/customer-auth.ts");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

function req(headers: Record<string, string> = {}): Request {
  return new Request("https://shop.example/api/store/customers/7/notifications", { headers });
}

describe("canActAsCustomer", () => {
  it("accepts the web session of the same customer", async () => {
    const token = createSessionToken(7, "store");
    assert.equal(await canActAsCustomer(req({ cookie: `${SESSION_COOKIE}=${token}` }), 7), true);
  });

  it("refuses another customer's web session", async () => {
    const token = createSessionToken(8, "store");
    assert.equal(await canActAsCustomer(req({ cookie: `${SESSION_COOKIE}=${token}` }), 7), false);
  });

  it("refuses a console session (wrong scope) for a store customer", async () => {
    const token = createSessionToken(7, "console");
    assert.equal(await canActAsCustomer(req({ cookie: `${SESSION_COOKIE}=${token}` }), 7), false);
  });

  it("refuses a request with no credentials", async () => {
    assert.equal(await canActAsCustomer(req(), 7), false);
  });

  it("refuses a forged Telegram login instead of throwing", async () => {
    const forged = "user=%7B%22id%22%3A7036681178%7D&auth_date=1&hash=deadbeef";
    assert.equal(await canActAsCustomer(req({ "X-Telegram-Init-Data": forged }), 7), false);
  });

  it("refuses an invalid customer id", async () => {
    assert.equal(await canActAsCustomer(req(), 0), false);
    assert.equal(await canActAsCustomer(req(), Number.NaN), false);
  });
});

describe("notification toggle wiring", () => {
  it("both GET and POST use the shared authorization", () => {
    const route = read("src/app/api/store/customers/[id]/notifications/route.ts");
    assert.equal((route.match(/canActAsCustomer\(request, customerId\)/g) ?? []).length, 2);
    assert.ok(!route.includes("sessionUserId !== customerId"), "the cookie-only check must be gone");
  });

  it("the profile toggle sends the Telegram login header and shows the server reason", () => {
    const profile = read("src/components/ProfileClient.tsx");
    const start = profile.indexOf("const toggleNotifications");
    const block = profile.slice(start, start + 1500);
    assert.ok(block.includes('headers["X-Telegram-Init-Data"] = initData'), "the toggle must send the Telegram login");
    assert.ok(block.includes("data.error?.message"), "the toggle must show the server's reason");
  });
});

describe("quick login", () => {
  it("a verified owner or admin is taken into the admin area", () => {
    const profile = read("src/components/ProfileClient.tsx");
    const start = profile.indexOf("const quickLogin = async");
    const end = profile.indexOf("// --- Link Telegram to the logged-in account ---");
    const block = profile.slice(start, end);
    assert.ok(block.includes('router.push(data.isOwner ? "/store/owner" : "/store/admin")'), "quick login must navigate to the admin area");
    assert.ok(block.includes("data?.isAdmin && !data?.isOwner"), "quick login must still refuse non-admins");
    assert.ok(profile.includes('import { useRouter } from "next/navigation"'), "the profile needs the router");
  });
});
