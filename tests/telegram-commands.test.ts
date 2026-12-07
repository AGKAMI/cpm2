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
  parseProductPress,
  productCardKeyboard,
  productCardText,
  notLinkedText,
  accountKeyboard,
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
        assert.ok(parseMenuPress(data) || parseProductPress(data), `the bot does not accept its own button: ${data}`);
      }
    }
  });

  it("the main menu offers shop, orders, wallet, notifications, support, help and the store link", () => {
    const kb = mainMenuKeyboard(ORIGIN);
    const targets = callbacks(kb).map((d) => d.replace(/^m:/, ""));
    assert.deepEqual(targets.sort(), ["help", "notif", "orders", "shop", "support", "wallet"]);
    const storeButton = allButtons(kb).find((b) => "web_app" in b);
    assert.equal(storeButton && "web_app" in storeButton ? storeButton.web_app.url : null, "https://shop.example/store");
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

  it("the shop opens each product as a card in the chat, with a browse button", () => {
    const kb = shopKeyboard([{ id: 7, name: "Golf GTI" }, { id: 9, name: "Polo" }], ORIGIN);
    assert.deepEqual(callbacks(kb).filter((d) => d.startsWith("p:")), ["p:7:1", "p:9:1"]);
    const miniApps = allButtons(kb).flatMap((b) => ("web_app" in b ? [b.web_app.url] : []));
    assert.ok(miniApps.includes("https://shop.example/store"));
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
    assert.ok(route.includes("await showScreen(token, chatId, callbackMessage, screen, isPrivate)"));
    assert.ok(route.includes("if (messageId !== undefined && sameKind && (await editScreen(token, chatId, messageId, screen, privateChat))) return;"));
    assert.ok(route.includes('if (data && (data.startsWith("m:") || data.startsWith("p:")))'));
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
  it("keeps web_app buttons only when their link is https", () => {
    const kb: Keyboard = [
      [{ text: "Buy", web_app: { url: "http://localhost:3000/store/checkout/1?qty=2" } }],
      [{ text: "Buy", web_app: { url: "https://shop.example/store/checkout/1?qty=2" } }],
    ];
    assert.deepEqual(sanitizeKeyboard(kb), [[{ text: "Buy", web_app: { url: "https://shop.example/store/checkout/1?qty=2" } }]]);
  });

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
    assert.ok(route.includes("await postText(false)"));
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

describe("product card", () => {
  it("parses only well-formed product presses", () => {
    assert.deepEqual(parseProductPress("p:42:3"), { productId: 42, quantity: 3 });
    assert.equal(parseProductPress("p:0:1"), null);
    assert.equal(parseProductPress("p:42:0"), null);
    assert.equal(parseProductPress("p:42:100"), null);
    assert.equal(parseProductPress("p:abc:1"), null);
    assert.equal(parseProductPress("p:42"), null);
    assert.equal(parseProductPress("m:shop"), null);
  });

  it("the − and + buttons stay within 1 and the cap", () => {
    const kb = productCardKeyboard(5, 1, 10, ORIGIN, true);
    const stepper = kb[0];
    assert.deepEqual(stepper.map((b) => ("callback_data" in b ? b.callback_data : "")), ["p:5:1", "p:5:1", "p:5:2"]);
    const top = productCardKeyboard(5, 10, 10, ORIGIN, true)[0];
    assert.deepEqual(top.map((b) => ("callback_data" in b ? b.callback_data : "")), ["p:5:9", "p:5:10", "p:5:10"]);
  });

  it("Buy opens checkout in the Mini App with the chosen quantity", () => {
    const kb = productCardKeyboard(5, 3, 10, ORIGIN, true);
    const buy = allButtons(kb).find((b) => "web_app" in b);
    assert.ok(buy && "web_app" in buy);
    assert.equal(buy.web_app.url, "https://shop.example/store/checkout/5?qty=3");
    assert.ok(buy.text.includes("3"), "the button names the quantity");
  });

  it("an out-of-stock card has no stepper and no buy button", () => {
    const kb = productCardKeyboard(5, 1, 10, ORIGIN, false);
    assert.ok(!allButtons(kb).some((b) => b.text.startsWith("🛒")), "no buy button");
    assert.ok(!callbacks(kb).some((d) => d.startsWith("p:5:")), "no stepper");
    assert.ok(callbacks(kb).includes("m:shop"), "still a way back to the shop");
  });

  it("the card always links to the store page and offers the way back", () => {
    const kb = productCardKeyboard(5, 1, 10, ORIGIN, true);
    assert.ok(allButtons(kb).some((b) => "web_app" in b && b.web_app.url === "https://shop.example/store/products/5"));
    assert.ok(callbacks(kb).includes("m:shop") && callbacks(kb).includes("m:home"));
  });

  it("the caption shows the unit price, stock, quantity and total, and escapes the name", () => {
    const text = productCardText({
      name: "Golf <GTI>",
      description: "Fast & fun",
      unitCents: 9000,
      baseCents: 10000,
      onSale: true,
      stock: 362,
      quantity: 3,
    });
    assert.ok(text.includes("<b>Golf &lt;GTI&gt;</b>"));
    assert.ok(text.includes("Fast &amp; fun"));
    assert.ok(text.includes("R 90.00 <s>R 100.00</s>"));
    assert.ok(text.includes("In stock: 362"));
    assert.ok(text.includes("Quantity: 3"));
    assert.ok(text.includes("Total: <b>R 270.00</b>"));
  });

  it("a long caption stays under Telegram's 1024-character photo caption limit", () => {
    const text = productCardText({
      name: "N".repeat(300),
      description: "D".repeat(5000),
      unitCents: 100,
      baseCents: 100,
      onSale: false,
      stock: 5,
      quantity: 1,
    });
    assert.ok(text.length <= 1024, `caption is ${text.length} characters`);
  });

  it("an out-of-stock caption says so and shows no total", () => {
    const text = productCardText({
      name: "Polo",
      description: "",
      unitCents: 9000,
      baseCents: 9000,
      onSale: false,
      stock: 0,
      quantity: 1,
    });
    assert.ok(text.includes("Out of stock"));
    assert.ok(!text.includes("Total"));
  });
});

describe("quantity rules (storefront and bot)", () => {
  // The rule is in src/lib/store/quantity.ts; import it directly.
  it("caps at 10 and at the stock on hand", async () => {
    const { clampQuantity, maxQuantity, MAX_CHECKOUT_QUANTITY } = await import("../src/lib/store/quantity.ts");
    assert.equal(MAX_CHECKOUT_QUANTITY, 10);
    assert.equal(maxQuantity(362), 10);
    assert.equal(maxQuantity(3), 3);
    assert.equal(maxQuantity(0), 1);
    assert.equal(clampQuantity(50, 362), 10);
    assert.equal(clampQuantity(5, 2), 2);
    assert.equal(clampQuantity("3", 10), 3);
  });

  it("anything that is not a whole number from 1 becomes 1", async () => {
    const { clampQuantity } = await import("../src/lib/store/quantity.ts");
    assert.equal(clampQuantity(undefined, 10), 1);
    assert.equal(clampQuantity("abc", 10), 1);
    assert.equal(clampQuantity(-4, 10), 1);
    assert.equal(clampQuantity(0, 10), 1);
    assert.equal(clampQuantity(2.9, 10), 2);
    assert.equal(clampQuantity(NaN, 10), 1);
  });
});

describe("checkout buys the chosen quantity", () => {
  it("the checkout page reads ?qty=, clamps it, and sends the quantity to the API", () => {
    const page = read("src/components/CheckoutClient.tsx");
    assert.ok(page.includes('get("qty")'), "reads ?qty=");
    assert.ok(page.includes("clampQuantity(raw ?? 1, product.stockQuantity)"), "clamps to stock");
    assert.ok(/productId: product\.id,\s*quantity,/.test(page), "sends the quantity, not a fixed 1");
    assert.ok(!/quantity: 1,/.test(page), "no hard-coded quantity of 1 remains");
  });

  it("the page reads ?qty= only once, so a buyer's own choice is not overwritten", () => {
    const page = read("src/components/CheckoutClient.tsx");
    assert.ok(page.includes("qtyFromUrlApplied.current"));
  });

  it("the totals multiply the unit price by the quantity", () => {
    const page = read("src/components/CheckoutClient.tsx");
    assert.ok(page.includes("effectiveUnitPriceCents(product, product.promo) * quantity"));
    assert.ok(page.includes("(product.basePriceCents ?? 0) * quantity") || page.includes("(product?.basePriceCents ?? 0) * quantity"));
  });

  it("the server prices and reserves stock by the quantity it receives", () => {
    const route = read("src/app/api/store/checkout/route.ts");
    assert.ok(route.includes("const amountCents = unitCents * body.quantity;"));
    const lib = read("src/lib/store/checkout.ts");
    assert.ok(lib.includes("reserveStock(input.productId, input.quantity)"));
    assert.ok(lib.includes("amountCents = row.priceCents * input.quantity;"));
  });
});

describe("product card wiring in the webhook", () => {
  it("a product press is handled in the callback branch, before the old yes/no buttons", () => {
    const route = read("src/app/api/telegram/webhook/route.ts");
    const press = route.indexOf("parseProductPress(data)");
    const yes = route.indexOf("const yesPrefix");
    assert.ok(press > route.indexOf("if (body.callback_query) {") && press < yes);
  });

  it("switching between a photo card and a text screen replaces the message", () => {
    const route = read("src/app/api/telegram/webhook/route.ts");
    assert.ok(route.includes("const sameKind = Boolean(current?.photo) === Boolean(screen.photoUrl);"));
    assert.ok(route.includes("await deleteMessage(token, chatId, messageId)"));
  });

  it("quantity changes edit the card's caption in place", () => {
    const route = read("src/app/api/telegram/webhook/route.ts");
    assert.ok(route.includes('screen.photoUrl ? "editMessageCaption" : "editMessageText"'));
  });

  it("a photo that Telegram refuses falls back to the card as text", () => {
    const route = read("src/app/api/telegram/webhook/route.ts");
    assert.ok(route.includes("Product photo refused; sending the card as text."));
  });

  it("a product that is hidden or from another game is not shown", () => {
    const handler = read("src/lib/store/telegram-command-handler.ts");
    assert.ok(handler.includes("!product.isPublished || product.game !== \"cpm2\""));
  });
});

describe("store buttons open the Mini App, not the website", () => {
  const ALL_STORE_SCREENS = [
    mainMenuKeyboard(ORIGIN),
    shopKeyboard([{ id: 3, name: "Golf" }], ORIGIN),
    accountKeyboard("📦 All orders", "https://shop.example/store/orders"),
    productCardKeyboard(3, 2, 10, ORIGIN, true),
    productCardKeyboard(3, 2, 10, ORIGIN, false),
  ];

  it("in a private chat, every store link is a Mini App button", () => {
    for (const kb of ALL_STORE_SCREENS) {
      const clean = sanitizeKeyboard(kb, true);
      const plainStoreLinks = allButtons(clean).filter((b) => "url" in b && b.url.startsWith(ORIGIN));
      assert.deepEqual(plainStoreLinks, [], "no button sends the customer to the website in a private chat");
    }
  });

  it("the main menu's store button is a Mini App button", () => {
    const store = allButtons(mainMenuKeyboard(ORIGIN)).find((b) => b.text.includes("Open the store"));
    assert.ok(store && "web_app" in store, "Open the store is a Mini App button");
    assert.equal(store && "web_app" in store ? store.web_app.url : "", "https://shop.example/store");
  });

  it("the product card's buy and store buttons open the Mini App", () => {
    const kb = productCardKeyboard(3, 2, 10, ORIGIN, true);
    const miniApps = allButtons(kb).flatMap((b) => ("web_app" in b ? [b.web_app.url] : []));
    assert.ok(miniApps.includes("https://shop.example/store/checkout/3?qty=2"));
    assert.ok(miniApps.includes("https://shop.example/store/products/3"));
  });

  it("in a group, Mini App buttons become plain links (Telegram does not allow Mini App buttons there)", () => {
    const kb: Keyboard = [[{ text: "Buy", web_app: { url: "https://shop.example/store/checkout/3?qty=2" } }]];
    assert.deepEqual(sanitizeKeyboard(kb, false), [[{ text: "Buy", url: "https://shop.example/store/checkout/3?qty=2" }]]);
    assert.deepEqual(sanitizeKeyboard(kb, true), kb);
  });

  it("the screen text has no links to the website; the buttons do the opening", () => {
    assert.ok(!homeText(ORIGIN).includes("<a href"));
    assert.ok(!notLinkedText(ORIGIN).includes("<a href"));
    assert.ok(notLinkedText(ORIGIN).includes("Tap the button below"));
  });

  it("the webhook passes the chat type to every screen it sends", () => {
    const route = read("src/app/api/telegram/webhook/route.ts");
    assert.ok(route.includes("await sendScreen(token, textMessage.chat.id, screen, isPrivate);"));
    assert.ok(route.includes("await showScreen(token, chatId, callbackMessage, screen, isPrivate);"));
    assert.ok(route.includes("sanitizeKeyboard(screen.keyboard, privateChat)"));
  });
});
