/**
 * Telegram bot commands: parsing, the registered list, reply text, and the
 * webhook wiring. Account lookups are covered by the handler's own checks.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ACCOUNT_COMMANDS,
  BOT_COMMANDS,
  helpText,
  notLinkedText,
  notificationsText,
  ordersText,
  parseBotCommand,
  storeLinks,
  walletText,
} from "../src/lib/store/telegram-commands.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8");
const ORIGIN = "https://shop.example";

describe("command parsing", () => {
  it("reads a plain command", () => {
    assert.equal(parseBotCommand("/orders"), "orders");
  });

  it("ignores case, trailing arguments and the bot-name suffix", () => {
    assert.equal(parseBotCommand("/Orders"), "orders");
    assert.equal(parseBotCommand("/wallet now please"), "wallet");
    assert.equal(parseBotCommand("/shop@VantaGarageBot"), "shop");
    assert.equal(parseBotCommand("/help@VantaGarageBot extra"), "help");
  });

  it("returns null for ordinary text and bare slashes", () => {
    assert.equal(parseBotCommand("hello"), null);
    assert.equal(parseBotCommand("/"), null);
    assert.equal(parseBotCommand("/ orders"), null);
    assert.equal(parseBotCommand("is it /orders?"), null);
    assert.equal(parseBotCommand(""), null);
  });

  it("accepts leading spaces before the slash", () => {
    assert.equal(parseBotCommand("   /help"), "help");
  });
});

describe("registered command list", () => {
  it("every command name is valid for Telegram (lowercase, 1-32 chars)", () => {
    for (const c of BOT_COMMANDS) {
      assert.match(c.command, /^[a-z0-9_]{1,32}$/, `bad command name: ${c.command}`);
      assert.ok(c.description.length >= 1 && c.description.length <= 256, `bad description for ${c.command}`);
    }
  });

  it("the full set is answered: start, help, shop, orders, wallet, notifications, support", () => {
    const names = BOT_COMMANDS.map((c) => c.command).sort();
    assert.deepEqual(names, ["help", "notifications", "orders", "shop", "start", "support", "wallet"]);
  });

  it("account commands are a subset of the list", () => {
    for (const name of ACCOUNT_COMMANDS) {
      assert.ok(BOT_COMMANDS.some((c) => c.command === name), `${name} must be listed`);
    }
    assert.ok(!ACCOUNT_COMMANDS.has("help"));
  });

  it("the registration script sends the same list", () => {
    const script = read("scripts/telegram-commands.mjs");
    const sent = [...script.matchAll(/\{ command: "(\w+)", description: "([^"]+)" \}/g)].map((m) => ({
      command: m[1],
      description: m[2],
    }));
    assert.deepEqual(sent, BOT_COMMANDS, "scripts/telegram-commands.mjs and BOT_COMMANDS must match");
  });

  it("the help text lists every command", () => {
    const help = helpText();
    for (const c of BOT_COMMANDS) assert.ok(help.includes(`/${c.command} —`), `help misses /${c.command}`);
  });
});

describe("reply text", () => {
  it("store links use the site origin and never double a slash", () => {
    const links = storeLinks("https://shop.example/");
    assert.equal(links.orders, "https://shop.example/store/orders");
    assert.equal(links.profile, "https://shop.example/store/profile");
  });

  it("a visitor who is not linked is told how to link, with the profile link", () => {
    const text = notLinkedText(ORIGIN);
    assert.ok(text.includes("link your Telegram account first"));
    assert.ok(text.includes(`href="https://shop.example/store/profile"`));
  });

  it("no orders yet gets a clear reply", () => {
    assert.ok(ordersText([], ORIGIN).startsWith("You have no orders yet."));
  });

  it("orders show at most five, with state and amount, and escape the id", () => {
    const orders = Array.from({ length: 7 }, (_, i) => ({
      id: `ORD<${i}>`,
      orderState: "awaiting_payment",
      amountCents: 12550,
      currency: "ZAR",
    }));
    const text = ordersText(orders, ORIGIN);
    assert.equal((text.match(/<code>/g) ?? []).length, 5);
    assert.ok(text.includes("<code>ORD&lt;0&gt;</code>"));
    assert.ok(text.includes("Awaiting payment"));
    assert.ok(text.includes("R 125.50"));
  });

  it("the wallet shows the balance in rand", () => {
    assert.ok(walletText(5000, ORIGIN).includes("Balance: R 50.00"));
    assert.ok(walletText(0, ORIGIN).includes("Balance: R 0.00"));
  });

  it("notifications show the unread count and escape titles", () => {
    const text = notificationsText(2, [{ title: "New <b>deal</b>", isRead: false }, { title: "Shipped", isRead: true }], ORIGIN);
    assert.ok(text.includes("(2 unread)"));
    assert.ok(text.includes("New &lt;b&gt;deal&lt;/b&gt;"));
    assert.ok(text.includes("● New"), "unread items are marked");
    assert.ok(text.includes("• Shipped"), "read items are marked");
  });

  it("no notifications yet gets a clear reply", () => {
    assert.equal(notificationsText(0, [], ORIGIN), "You have no notifications yet.");
  });
});

describe("webhook wiring", () => {
  it("text commands are answered after the payment handling, and only for commands", () => {
    const route = read("src/app/api/telegram/webhook/route.ts");
    assert.ok(route.includes("parseBotCommand(textMessage.text)"), "the webhook parses commands");
    assert.ok(route.includes("replyToBotCommand(command"), "the webhook answers through the shared handler");
    const payment = route.indexOf("message?.successful_payment");
    const commands = route.indexOf("parseBotCommand(textMessage.text)");
    assert.ok(payment > 0 && commands > payment, "payments are handled before any command");
  });

  it("the handler checks the linked customer before reading account data", () => {
    const handler = read("src/lib/store/telegram-command-handler.ts");
    assert.ok(handler.includes('getCustomerByPlatformIdentity("telegram", telegramUserId)'));
    assert.ok(handler.indexOf("if (!linked) return notLinkedText") < handler.indexOf("listOrders({ customerId })"));
  });
});
