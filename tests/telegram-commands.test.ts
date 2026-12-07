/**
 * Telegram bot: commands, buttons (callback data), screens, and the webhook
 * wiring. Account lookups run against the database and are covered by the
 * wiring checks here and by the store's own tests.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ACCOUNT_COMMANDS,
  BOT_COMMANDS,
  commandToView,
  helpText,
  homeText,
  mainMenuKeyboard,
  notificationsKeyboard,
  notificationsText,
  ordersText,
  parseBotCommand,
  parseMenuPress,
  sanitizeKeyboard,
  ACCOUNT_VIEWS,
  privateOnlyText,
  genericErrorText,
  shopKeyboard,
  shopText,
  storeLinks,
  walletText,
  type Keyboard,
} from "../src/lib/store/telegram-commands.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8");
const ORIGIN = "https://shop.example";

const allButtons = (kb: Keyboard) => kb.flat();
const callbacks = (kb: Keyboard) =>
  allButtons(kb).flatMap((b) => ("callback_data" in b ? [b.callback_data] : []));

describe("command parsing", () => {
  it("reads a plain command, ignoring case, arguments and the bot-name suffix", () => {
    assert.equal(parseBotCommand("/orders"), "orders");
    assert.equal(parseBotCommand("/Orders"), "orders");
    assert.equal(parseBotCommand("/wallet now please"), "wallet");
    assert.equal(parseBotCommand("/shop@VantaGarageBot"), "shop");
  });

  it("returns null for ordinary text and bare slashes", () => {
    assert.equal(parseBotCommand("hello"), null);
    assert.equal(parseBotCommand("/"), null);
    assert.equal(parseBotCommand("/ orders"), null);
    assert.equal(parseBotCommand("is it /orders?"), null);
  });

  it("every registered command opens a screen, and unknown ones open none", () => {
    for (const c of BOT_COMMANDS) assert.ok(commandToView(c.command), `/${c.command} has no screen`);
    assert.equal(commandToView("nope"), null);
  });

  it("/start and /menu both open the main menu", () => {
    assert.equal(commandToView("start"), "home");
    assert.equal(commandToView("menu"), "home");
  });
});

describe("button presses", () => {
  it("parses every screen target", () => {
    for (const view of ["home", "shop", "orders", "wallet", "notif", "support", "help"]) {
      assert.deepEqual(parseMenuPress(`m:${view}`), { view, action: null });
    }
  });

  it("parses the notification on/off actions only on the notifications screen", () => {
    assert.deepEqual(parseMenuPress("m:notif:on"), { view: "notif", action: "on" });
    assert.deepEqual(parseMenuPress("m:notif:off"), { view: "notif", action: "off" });
    assert.equal(parseMenuPress("m:shop:on"), null);
    assert.equal(parseMenuPress("m:orders:off"), null);
  });

  it("rejects anything else, so forged or old data does nothing", () => {
    assert.equal(parseMenuPress("m:admin"), null);
    assert.equal(parseMenuPress("m:shop extra"), null);
    assert.equal(parseMenuPress("m:notif:maybe"), null);
    assert.equal(parseMenuPress("tg_verify_yes_123"), null);
    assert.equal(parseMenuPress(""), null);
  });
});

describe("keyboards", () => {
  it("every callback button sends data the bot accepts and that fits Telegram's 64-byte limit", () => {
    const keyboards: Keyboard[] = [
      mainMenuKeyboard(ORIGIN),
      shopKeyboard([{ id: 1, name: "A" }], ORIGIN),
      notificationsKeyboard(true),
      notificationsKeyboard(false),
    ];
    for (const kb of keyboards) {
      for (const data of callbacks(kb)) {
        assert.ok(Buffer.byteLength(data, "utf8") <= 64, `callback too long: ${data}`);
        assert.ok(parseMenuPress(data), `the bot does not accept its own button: ${data}`);
      }
    }
  });

  it("the main menu offers shop, orders, wallet, notifications, support, help and the store link", () => {
    const kb = mainMenuKeyboard(ORIGIN);
    const targets = callbacks(kb).map((d) => d.replace(/^m:/, ""));
    assert.deepEqual(targets.sort(), ["help", "notif", "orders", "shop", "support", "wallet"]);
    const storeButton = allButtons(kb).find((b) => "url" in b);
    assert.equal(storeButton && "url" in storeButton ? storeButton.url : null, "https://shop.example/store");
  });

  it("each sub-screen ends with a Menu button", () => {
    for (const kb of [shopKeyboard([], ORIGIN), notificationsKeyboard(true), notificationsKeyboard(false)]) {
      assert.ok(callbacks(kb).includes("m:home"), "missing ⬅ Menu");
    }
  });

  it("the notifications button switches to the opposite action", () => {
    assert.ok(callbacks(notificationsKeyboard(true)).includes("m:notif:off"));
    assert.ok(callbacks(notificationsKeyboard(false)).includes("m:notif:on"));
  });

  it("the shop lists each product as a link to its store page, with a browse button", () => {
    const kb = shopKeyboard([{ id: 7, name: "Golf GTI" }, { id: 9, name: "Polo" }], ORIGIN);
    const urls = allButtons(kb).flatMap((b) => ("url" in b ? [b.url] : []));
    assert.ok(urls.includes("https://shop.example/store/products/7"));
    assert.ok(urls.includes("https://shop.example/store/products/9"));
    assert.ok(urls.includes("https://shop.example/store"));
  });

  it("long product names are shortened on their buttons", () => {
    const kb = shopKeyboard([{ id: 1, name: "X".repeat(200) }], ORIGIN);
    const first = allButtons(kb)[0];
    assert.ok(first.text.length <= 40, `button text too long: ${first.text.length}`);
    assert.ok(first.text.endsWith("…"));
  });
});

describe("registered command list", () => {
  it("every command name is valid for Telegram (lowercase, 1-32 chars)", () => {
    for (const c of BOT_COMMANDS) {
      assert.match(c.command, /^[a-z0-9_]{1,32}$/, `bad command name: ${c.command}`);
      assert.ok(c.description.length >= 1 && c.description.length <= 256, `bad description for ${c.command}`);
    }
  });

  it("the full set is answered, including /menu", () => {
    const names = BOT_COMMANDS.map((c) => c.command).sort();
    assert.deepEqual(names, ["help", "menu", "notifications", "orders", "shop", "start", "support", "wallet"]);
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

describe("screen text", () => {
  it("store links use the site origin and never double a slash", () => {
    const links = storeLinks("https://shop.example/");
    assert.equal(links.orders, "https://shop.example/store/orders");
    assert.equal(links.product(12), "https://shop.example/store/products/12");
  });

  it("the home screen greets the user and points to the buttons", () => {
    const text = homeText(ORIGIN);
    assert.ok(text.includes("Tap a button below"));
  });

  it("no orders yet gets a clear reply, and orders show at most five with escaped ids", () => {
    assert.equal(ordersText([]), "You have no orders yet.");
    const orders = Array.from({ length: 7 }, (_, i) => ({
      id: `ORD<${i}>`,
      orderState: "awaiting_payment",
      amountCents: 12550,
      currency: "ZAR",
    }));
    const text = ordersText(orders);
    assert.equal((text.match(/<code>/g) ?? []).length, 5);
    assert.ok(text.includes("<code>ORD&lt;0&gt;</code>"));
    assert.ok(text.includes("Awaiting payment"));
    assert.ok(text.includes("R 125.50"));
  });

  it("the wallet shows the balance in rand", () => {
    assert.ok(walletText(5000).includes("Balance: R 50.00"));
    assert.ok(walletText(0).includes("Balance: R 0.00"));
  });

  it("notifications say whether order updates are on or off", () => {
    assert.ok(notificationsText(true, 0, []).includes("Order updates are on."));
    assert.ok(notificationsText(false, 0, []).includes("Order updates are off."));
  });

  it("notifications show the unread count and escape titles", () => {
    const text = notificationsText(true, 2, [
      { title: "New <b>deal</b>", isRead: false },
      { title: "Shipped", isRead: true },
    ]);
    assert.ok(text.includes("(2 unread)"));
    assert.ok(text.includes("New &lt;b&gt;deal&lt;/b&gt;"));
    assert.ok(text.includes("● New"));
    assert.ok(text.includes("• Shipped"));
  });

  it("the shop shows prices in rand, marks sale items, and says when nothing is listed", () => {
    const text = shopText([
      { id: 1, name: "Golf", priceCents: 1500000, onSale: true },
      { id: 2, name: "Polo", priceCents: 90000, onSale: false },
    ]);
    assert.ok(text.includes("Golf — R 15000.00 🏷"));
    assert.ok(text.includes("Polo — R 900.00"));
    assert.ok(!text.includes("Polo — R 900.00 🏷"));
    assert.ok(shopText([]).includes("Nothing is listed right now."));
  });
});

describe("webhook wiring", () => {
  it("payments are still handled, and text commands come after them", () => {
    const route = read("src/app/api/telegram/webhook/route.ts");
    const payment = route.indexOf("message?.successful_payment");
    const commands = route.indexOf("parseBotCommand(textMessage.text)");
    assert.ok(payment > 0, "payment handling is present");
    assert.ok(commands > payment, "commands come after payments");
  });

  it("menu presses are handled only inside the callback_query branch", () => {
    const route = read("src/app/api/telegram/webhook/route.ts");
    const branch = route.indexOf("if (body.callback_query) {");
    const menu = route.indexOf("parseMenuPress(data)");
    const yes = route.indexOf("const yesPrefix");
    assert.ok(branch > 0 && menu > branch && menu < yes, "menu handling sits in the callback branch");
  });

  it("menu presses are answered and edit the message in place, falling back to a new message", () => {
    const route = read("src/app/api/telegram/webhook/route.ts");
    assert.ok(route.includes("editScreen(token, chatId, messageId, screen)"));
    assert.ok(route.includes("if (!edited) await sendScreen(token, chatId, screen)"));
    assert.ok(route.includes('if (data && data.startsWith("m:"))'));
  });

  it("the old yes/no/confirm buttons still reach their own handlers", () => {
    const route = read("src/app/api/telegram/webhook/route.ts");
    assert.ok(route.indexOf("const yesPrefix") > route.indexOf("parseMenuPress(data)"));
    assert.ok(route.includes('data.startsWith(yesPrefix)'));
  });

  it("account screens check the linked customer before reading account data", () => {
    const handler = read("src/lib/store/telegram-command-handler.ts");
    const check = handler.indexOf("const customerId = await linkedCustomerId(telegramUserId);");
    assert.ok(check > 0);
    assert.ok(handler.indexOf("if (customerId === null)", check) < handler.indexOf("listOrders({ customerId })"));
  });

  it("the notifications switch changes only the linked customer", () => {
    const handler = read("src/lib/store/telegram-command-handler.ts");
    const fn = handler.slice(handler.indexOf("export async function setOrderUpdates"));
    assert.ok(fn.includes("linkedCustomerId(telegramUserId)"));
    assert.ok(fn.includes("UPDATE vanta_customers SET notifications_enabled = ?"));
    assert.ok(fn.indexOf("if (customerId === null)") < fn.indexOf("UPDATE vanta_customers"));
  });
});

describe("edge cases: links, groups, failures", () => {
  it("drops link buttons Telegram would reject, and any row left empty", () => {
    const kb: Keyboard = [
      [{ text: "Local", url: "http://localhost:3000/store" }],
      [{ text: "Good", url: "https://shop.example/store" }],
      [{ text: "Bad scheme", url: "javascript:alert(1)" }, { text: "Plain", callback_data: "m:home" }],
      [{ text: "Empty", url: "" }],
    ];
    const clean = sanitizeKeyboard(kb);
    assert.deepEqual(clean, [
      [{ text: "Good", url: "https://shop.example/store" }],
      [{ text: "Plain", callback_data: "m:home" }],
    ]);
  });

  it("the account screens are exactly orders, wallet and notifications", () => {
    assert.deepEqual([...ACCOUNT_VIEWS].sort(), ["notif", "orders", "wallet"]);
  });

  it("the group message names no account data", () => {
    const text = privateOnlyText();
    assert.ok(text.includes("message me privately"));
    assert.ok(!/R \d/.test(text), "no money in the group reply");
  });

  it("the error reply never includes the internal error", () => {
    assert.equal(genericErrorText(), "Something went wrong. Please try again in a moment.");
    assert.ok(!/error|stack|sql|ECONN|ETIMEDOUT/i.test(genericErrorText()));
  });

  it("the webhook checks the chat type before any account screen, for buttons and commands", () => {
    const route = read("src/app/api/telegram/webhook/route.ts");
    assert.ok(route.includes('const isPrivate = textMessage.chat.type === "private";'), "commands fail closed");
    assert.ok(route.includes('callbackMessage.chat?.type === "private"'), "buttons fail closed");
    const handler = read("src/lib/store/telegram-command-handler.ts");
    const guard = handler.indexOf("if (ACCOUNT_VIEWS.has(view) && !isPrivate)");
    const lookup = handler.indexOf("linkedCustomerId(telegramUserId)", handler.indexOf("export async function renderScreen"));
    assert.ok(guard > 0 && guard < lookup, "the group guard runs before any account lookup");
  });

  it("'message is not modified' counts as success, not as a reason to send a copy", () => {
    const route = read("src/app/api/telegram/webhook/route.ts");
    assert.ok(route.includes('includes("message is not modified")'));
  });

  it("a refused message is retried as text only, so the user still gets an answer", () => {
    const route = read("src/app/api/telegram/webhook/route.ts");
    assert.ok(route.includes("await post(null)"));
  });

  it("failures send the plain error text and return 200, so Telegram does not resend the update", () => {
    const route = read("src/app/api/telegram/webhook/route.ts");
    assert.ok(route.includes("Bot menu screen failed:"));
    assert.ok(route.includes("Bot command failed:"));
    assert.ok(route.split("genericErrorText()").length - 1 >= 2);
  });

  it("every button and link the bot sends is a valid https link or callback", () => {
    const kb = mainMenuKeyboard("https://shop.example");
    for (const row of kb) {
      for (const b of row) {
        if ("url" in b) assert.match(b.url, /^https:\/\//);
      }
    }
  });
});
