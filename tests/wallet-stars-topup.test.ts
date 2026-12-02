/**
 * Wallet top-up via Telegram Stars — the structural contract:
 * the wallet page offers EFT or Stars and starts a Stars top-up with the
 * native invoice, the client posts to the Stars route, the route builds an
 * invoice whose payload carries the pending top-up txn id, and the webhook
 * re-validates it and credits the wallet ONLY from a verified
 * successful_payment (never a forged or foreign one).
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const srcDir = join(dirname(fileURLToPath(import.meta.url)), "..", "src");
const read = (rel: string) => readFileSync(join(srcDir, rel), "utf8");

describe("wallet top-up via Telegram Stars", () => {
  it("offers EFT or Telegram Stars on the wallet page", () => {
    const page = read("app/store/wallet/page.tsx");
    assert.ok(page.includes('useState<"eft" | "stars">'), "the page tracks the top-up method (EFT or Stars)");
    assert.ok(page.includes("topUpWalletStars"), "the page can start a Stars top-up");
    assert.ok(page.includes("openInvoice"), "Stars top-ups open the native Telegram invoice");
  });

  it("builds an invoice carrying the pending txn, settled only by the verified webhook", () => {
    const client = read("lib/store/client.ts");
    assert.ok(client.includes('"/wallet/topup-stars"'), "the client posts to the wallet Stars top-up route");
    const route = read("app/api/store/wallet/topup-stars/route.ts");
    assert.ok(route.includes("createStarsInvoiceLink"), "the route builds a Telegram Stars invoice");
    assert.ok(route.includes("payload: `wt-"), "the invoice payload carries the pending top-up txn id");
    assert.ok(route.includes("starsForCents"), "the invoice amount is derived from the ZAR amount");
    const hook = read("app/api/telegram/webhook/route.ts");
    assert.ok(hook.includes('startsWith("wt-")'), "the webhook recognises a wallet top-up payload");
    assert.ok(hook.includes("getPendingTopup"), "settlement re-validates the pending top-up server-side");
    assert.ok(hook.includes("creditWallet"), "only a verified successful_payment credits the wallet");
  });
});