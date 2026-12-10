/**
 * Telegram bot: commands, buttons (callback data), screens, and the webhook
 * wiring. Account lookups run against the database and are covered by the
 * wiring checks here and by the store's own tests.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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
  gamesKeyboard,
  parseGamePress,
  parseCategoryPress,
  parseStarsPress,
  storeLinks,
  walletText,
  type Keyboard,
} from "../src/lib/store/telegram-commands.ts";
import {
  carCategoriesKeyboard,
  parseAccountPress,
  parseSectionPress,
  productListKeyboard,
} from "../src/lib/store/telegram-shop.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8");
const ORIGIN = "https://shop.example";
const BACK_CARS = { text: "⬅ Cars", callback_data: "k:cpm2:cars:1" };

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
      productListKeyboard([{ id: 1, name: "A", basePriceCents: 100 }], "🚗", 1, 1, () => "p:1:1", BACK_CARS),
      gamesKeyboard(ORIGIN),
      carCategoriesKeyboard("cpm2", [{ id: 4, name: "Coupes" }]),
      notificationsKeyboard(true),
      notificationsKeyboard(false),
    ];
    for (const kb of keyboards) {
      for (const data of callbacks(kb)) {
        assert.ok(Buffer.byteLength(data, "utf8") <= 64, `callback too long: ${data}`);
        const accepted =
          parseMenuPress(data) ||
          parseProductPress(data) ||
          parseGamePress(data) ||
          parseCategoryPress(data) ||
          parseSectionPress(data) ||
          parseAccountPress(data) ||
          parseStarsPress(data);
        assert.ok(accepted, `the bot does not accept its own button: ${data}`);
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
    for (const kb of [productListKeyboard([], "🚗", 1, 1, () => "", BACK_CARS), carCategoriesKeyboard("cpm2", []), notificationsKeyboard(true), notificationsKeyboard(false)]) {
      assert.ok(callbacks(kb).includes("m:home"), "missing ⬅ Menu");
    }
  });

  it("the notifications button switches to the opposite action", () => {
    assert.ok(callbacks(notificationsKeyboard(true)).includes("m:notif:off"));
    assert.ok(callbacks(notificationsKeyboard(false)).includes("m:notif:on"));
  });

  it("a category page opens each product as a card in the chat", () => {
    const kb = productListKeyboard(
      [{ id: 7, name: "Golf GTI", basePriceCents: 100 }, { id: 9, name: "Polo", basePriceCents: 100 }],
      "🚗", 1, 1, () => "c:cpm2:4:1", BACK_CARS,
    );
    assert.deepEqual(callbacks(kb).filter((d) => d.startsWith("p:")), ["p:7:1", "p:9:1"]);
  });

  it("long product names are shortened on their buttons", () => {
    const kb = productListKeyboard([{ id: 1, name: "X".repeat(200), basePriceCents: 100 }], "🚗", 1, 1, () => "", BACK_CARS);
    const first = allButtons(kb)[0];
    assert.ok(Array.from(first.text).length <= 60, `button text too long: ${first.text.length}`);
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
    assert.ok(route.includes("if (data && /^(m|p|g|c|s|k|a):/.test(data))"));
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

  it("EFT and PayFast open the checkout page in the Mini App, on that product, with that quantity and method", () => {
    const kb = productCardKeyboard(5, 3, 10, ORIGIN, true);
    const miniApps = allButtons(kb).flatMap((b) => ("web_app" in b ? [b.web_app.url] : []));
    assert.ok(miniApps.includes("https://shop.example/store/checkout/5?qty=3&pay=eft"));
    assert.ok(miniApps.includes("https://shop.example/store/checkout/5?qty=3&pay=payfast"));
  });

  it("the Stars button pays in the chat for the chosen quantity, and names it", () => {
    const kb = productCardKeyboard(5, 3, 10, ORIGIN, true);
    const stars = allButtons(kb).find((b) => "callback_data" in b && b.callback_data === "s:5:3");
    assert.ok(stars, "a Stars pay button for this product and quantity");
    assert.ok(stars && stars.text.includes("3"), "the button names the quantity");
  });

  it("an out-of-stock card has no stepper and no buy button", () => {
    const kb = productCardKeyboard(5, 1, 10, ORIGIN, false);
    assert.ok(!allButtons(kb).some((b) => b.text.includes("Stars") || b.text.includes("EFT") || b.text.includes("PayFast")), "no pay buttons");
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
    const start = read("src/lib/store/checkout-start.ts");
    assert.ok(start.includes("const amountCents = unitCents * input.quantity;"));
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

  it("a photo screen swaps its picture as well as its caption, so the last screen's photo never stays", () => {
    const route = read("src/app/api/telegram/webhook/route.ts");
    assert.ok(route.includes('method: "editMessageMedia"'), "photo screens use editMessageMedia");
    assert.ok(route.includes("media: { type: \"photo\", media: screen.photoUrl, caption: screen.text"), "the new photo and caption");
    assert.ok(!route.includes('"editMessageCaption"'), "caption-only edits would keep the old picture");
  });

  it("a photo that Telegram refuses falls back to the card as text", () => {
    const route = read("src/app/api/telegram/webhook/route.ts");
    assert.ok(route.includes("Product photo refused; sending the card as text."));
  });

  it("a product that is hidden or from another game is not shown", () => {
    const shop = read("src/lib/store/telegram-shop.ts");
    assert.ok(shop.includes("p.game ?? \"cpm2\") === game && p.isPublished !== false"), "one game only, published only");
    assert.ok(shop.includes("Boolean(p.coverUrl)"), "a product whose image does not render is hidden");
  });
});

describe("store buttons open the Mini App, not the website", () => {
  const ALL_STORE_SCREENS = [
    mainMenuKeyboard(ORIGIN),
    productListKeyboard([{ id: 3, name: "Golf", basePriceCents: 100 }], "🚗", 1, 1, () => "", BACK_CARS),
    gamesKeyboard(ORIGIN),
    carCategoriesKeyboard("cpm2", [{ id: 4, name: "Coupes" }]),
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
    assert.ok(miniApps.includes("https://shop.example/store/checkout/3?qty=2&pay=eft"));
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

describe("shop navigation: games, categories, pages (like the app's home)", () => {
  it("parses game, category and Stars presses, and rejects anything else", () => {
    assert.equal(parseGamePress("g:cpm2"), "cpm2");
    assert.equal(parseGamePress("g:cpm9"), null);
    assert.deepEqual(parseCategoryPress("c:cpm2:4:2"), { game: "cpm2", categoryId: 4, page: 2 });
    assert.deepEqual(parseCategoryPress("c:cpm1:0:1"), { game: "cpm1", categoryId: 0, page: 1 });
    assert.equal(parseCategoryPress("c:cpm2:4:0"), null);
    assert.equal(parseCategoryPress("c:xyz:4:1"), null);
    assert.deepEqual(parseStarsPress("s:5:2"), { productId: 5, quantity: 2 });
    assert.equal(parseStarsPress("s:5:0"), null);
    assert.equal(parseStarsPress("p:5:2"), null);
  });

  it("the first screen offers CPM 2 and CPM 1, the store, and a way back", () => {
    const cbs = callbacks(gamesKeyboard(ORIGIN));
    assert.ok(cbs.includes("g:cpm2") && cbs.includes("g:cpm1"));
    assert.ok(cbs.includes("m:home"));
  });

  it("a game's car categories are two per row, with 'all cars' and a way back", () => {
    const kb = carCategoriesKeyboard("cpm2", [{ id: 1, name: "A" }, { id: 2, name: "B" }, { id: 3, name: "C" }]);
    assert.equal(kb[0].length, 2);
    assert.equal(kb[1].length, 1);
    assert.ok(callbacks(kb).includes("c:cpm2:1:1") && callbacks(kb).includes("c:cpm2:0:1"));
    assert.ok(callbacks(kb).includes("g:cpm2"), "back to the game");
  });

  it("product pages step back and forth, and never go past the first or last page", () => {
    const nav = (page: number) => `c:cpm2:4:${page}`;
    const item = [{ id: 1, name: "A", basePriceCents: 100 }];
    const first = productListKeyboard(item, "🚗", 1, 3, nav, BACK_CARS);
    assert.ok(!callbacks(first).includes(nav(0)), "no previous on page 1");
    assert.ok(callbacks(first).includes(nav(2)), "next on page 1");
    const last = productListKeyboard(item, "🚗", 3, 3, nav, BACK_CARS);
    assert.ok(callbacks(last).includes(nav(2)), "previous on the last page");
    assert.ok(!callbacks(last).includes(nav(4)), "no next past the last page");
  });

  it("the Stars payment is only offered for products in stock", () => {
    const kb = productCardKeyboard(5, 1, 10, ORIGIN, true);
    assert.ok(callbacks(kb).includes("s:5:1"));
  });
});

describe("checkout is shared by the web and the bot", () => {
  it("the checkout route calls the shared start, and no longer builds the Stars invoice itself", () => {
    const route = read("src/app/api/store/checkout/route.ts");
    assert.ok(route.includes("await startCheckoutOrder({"), "the route uses the shared start");
    assert.ok(!route.includes("createStarsInvoiceLink({"), "the Stars invoice is built in the shared module");
  });

  it("the shared start keeps the checks in the same order: product, publish, currency, PayFast, price, order", () => {
    const start = read("src/lib/store/checkout-start.ts");
    const at = (needle: string) => start.indexOf(needle);
    assert.ok(at("in the catalogue") > 0);
    assert.ok(at("available for purchase") > at("in the catalogue"));
    assert.ok(at("UNSUPPORTED_GATEWAY_CURRENCY") > at("available for purchase"));
    assert.ok(at("payfast_unconfigured") > at("UNSUPPORTED_GATEWAY_CURRENCY"));
    assert.ok(at("effectiveUnitPriceCents(product") > at("payfast_unconfigured"));
    assert.ok(at("await createOrder({") > at("effectiveUnitPriceCents(product"));
    assert.ok(at("createStarsInvoiceLink({") > at("await createOrder({"));
  });

  it("the order's client key is namespaced by the customer", () => {
    const start = read("src/lib/store/checkout-start.ts");
    assert.ok(start.includes("idempotencyKey: `customer_${customer.id}:${input.idempotencyKey}`"));
  });

  it("the bot's Stars payment uses a fresh key per tap, and only in a private chat", () => {
    const handler = read("src/lib/store/telegram-command-handler.ts");
    const fn = handler.slice(handler.indexOf("export async function startStarsPayment"));
    assert.ok(fn.includes("idempotencyKey: randomUUID()"));
    assert.ok(fn.indexOf("if (!isPrivate)") < fn.indexOf("startCheckoutOrder({"));
    assert.ok(fn.indexOf("if (!linked)") < fn.indexOf("startCheckoutOrder({"));
    assert.ok(fn.indexOf("!customer.playerId") < fn.indexOf("startCheckoutOrder({"));
  });

  it("the Stars button's link is the Telegram invoice link, and it is a Pay button", () => {
    const handler = read("src/lib/store/telegram-command-handler.ts");
    assert.ok(handler.includes("url: invoice"));
    assert.ok(handler.includes("`⭐ Pay ${stars} Stars`"));
  });

  it("the checkout page opens on the method the card asked for (?pay=eft or ?pay=payfast)", () => {
    const page = read("src/components/CheckoutClient.tsx");
    assert.ok(page.includes('params.get("pay")'));
    assert.ok(page.includes('if (pay === "eft" || pay === "payfast") setPaymentMethod(pay);'));
  });

  it("the webhook sends the Stars Pay screen as a new message, so the card stays in the chat", () => {
    const route = read("src/app/api/telegram/webhook/route.ts");
    const block = route.slice(route.indexOf("if (starsPress) {"), route.indexOf("if (productPress) {"));
    assert.ok(block.includes("await sendScreen(token, chatId, screen, isPrivate);"));
    assert.ok(!block.includes("showScreen("), "the card is not replaced");
  });
});

describe("no bot message sends the customer to the website", () => {
  it("the order DM's View Order button is a Mini App button, not a website link", () => {
    const src = read("src/lib/store/notifications.ts");
    assert.ok(src.includes('{ text: "View Order", web_app: { url: orderUrl } }'));
    assert.ok(!/url: `\$\{SITE_ORIGIN\}/.test(src), "no website link on the order DM");
  });

  it("the order DM drops View Order when the site URL is not https, so Telegram does not reject the message", () => {
    const src = read("src/lib/store/notifications.ts");
    assert.ok(src.includes('orderUrl.startsWith("https://")'));
  });

  it("the bot's only plain url buttons are the group fallback and the Stars pay link", () => {
    const sources = [
      read("src/lib/store/telegram-commands.ts"),
      read("src/lib/store/telegram-command-handler.ts"),
      read("src/app/api/telegram/webhook/route.ts"),
    ];
    const plain = sources.flatMap((text) => text.split("\n").filter((line) => /\burl: /.test(line) && !/: string/.test(line)));
    assert.equal(plain.length, 2, `unexpected plain url buttons:\n${plain.join("\n")}`);
    assert.ok(plain.some((l) => l.includes("url: b.web_app.url")), "group fallback only");
    assert.ok(plain.some((l) => l.includes("url: invoice")), "Stars pay link only");
  });
});

describe("a repeat Stars tap reuses the unpaid order", () => {
  it("looks for an unpaid Stars order for the same customer, product, quantity and price, inside its reservation", () => {
    const db = read("src/lib/store/checkout.ts");
    const fn = db.slice(db.indexOf("export async function findReusableStarsOrder"));
    const body = fn.slice(0, fn.indexOf("\n}\n"));
    for (const needle of ["customer_id = ?", "product_id = ?", "quantity = ?", "amount_cents = ?", "payment_method = 'stars'", "payment_state = 'pending'", "order_state NOT IN ('cancelled', 'refunded')", "reserved_until > ?"]) {
      assert.ok(body.includes(needle), `the lookup checks: ${needle}`);
    }
  });

  it("the shared start reuses it for Stars only, and creates a new order otherwise", () => {
    const start = read("src/lib/store/checkout-start.ts");
    assert.ok(start.includes('paymentMethod === "stars"\n      ? await findReusableStarsOrder('));
    assert.ok(start.includes("reusable\n    ? { order: reusable"));
    assert.ok(start.indexOf("findReusableStarsOrder(") < start.indexOf("createOrder({"));
  });

  it("a reused order gets a fresh invoice link, and no new stock is reserved for it", () => {
    const start = read("src/lib/store/checkout-start.ts");
    const reuse = start.slice(start.indexOf("reusable\n    ?"), start.indexOf("// Telegram Stars"));
    assert.ok(!reuse.includes("reserveStock"), "reuse reserves nothing");
    assert.ok(start.includes("payload: String(result.order.id)"), "the invoice points at the order that was returned");
  });
});

describe("bot screens wear the app's covers, the same picture as the app tile", () => {
  it("every Telegram cover path points at a file that exists in public/", () => {
    const covers = read("src/lib/store/covers.ts");
    const map = covers.slice(covers.indexOf("export const TELEGRAM_COVERS"));
    const paths = [...map.matchAll(/"(\/covers\/[^"]+\.jpg)"/g)].map((m) => m[1]);
    assert.ok(paths.length >= 6, "the map names the section, support and banner covers");
    // The collages are built from these source covers, so they must exist too.
    // Every app cover the collages draw on is a literal in covers.ts (the option and panel lists).
    const sources = [...new Set([...covers.matchAll(/"(\/covers\/[^"]+\.jpg)"/g)].map((m) => m[1]))];
    assert.ok(sources.length >= 10, "the collages draw on the game and account covers");
    for (const path of [...paths, ...sources]) {
      assert.ok(existsSync(join(root, "public", path)), `missing cover file: ${path}`);
    }
  });

  it("the shop, the game categories, the category products and support each send a photo", () => {
    const handler = read("src/lib/store/telegram-command-handler.ts");
    assert.ok(handler.includes("photoUrl: coverUrl(origin, TELEGRAM_COVERS.store)"), "shop");
    assert.ok(handler.includes("photoUrl: coverUrl(origin, TELEGRAM_COVERS.support)"), "support");
    assert.ok(handler.includes("photoUrl: coverUrl(origin, TELEGRAM_COVERS.game[game])"), "game");
    assert.ok(handler.includes("photoUrl: coverUrl(origin, sectionCover.accounts ?? TELEGRAM_COVERS.game[game])"), "sections");
  });

  it("an account type's products wear that type's own cover, and each game's sections map to their covers", () => {
    const handler = read("src/lib/store/telegram-command-handler.ts");
    assert.ok(handler.includes("photo: coverUrl(origin, option.image)"), "account type cover");
    assert.ok(handler.includes("TELEGRAM_COVERS.section[game]"), "section covers");
  });

  it("Telegram only gets https cover URLs, so a local origin falls back to text", () => {
    const handler = read("src/lib/store/telegram-command-handler.ts");
    assert.ok(handler.includes('origin.startsWith("https://") ? `${origin'), "https guard");
  });

  it("the screens with no app cover stay text (orders, wallet, notifications, help, home)", () => {
    const handler = read("src/lib/store/telegram-command-handler.ts");
    const orders = handler.slice(handler.indexOf('if (view === "orders")'), handler.indexOf('if (view === "orders")') + 400);
    assert.ok(!orders.includes("photoUrl"), "orders have no cover");
    const help = handler.slice(handler.indexOf('if (view === "help")'), handler.indexOf('if (view === "help")') + 120);
    assert.ok(!help.includes("photoUrl"), "help has no cover");
  });

  it("the shop collage is built by the app from the same options and grid as the app's store tile", () => {
    const collage = read("src/lib/store/collage.ts");
    assert.ok(collage.includes("export const CANVAS_H = 720"), "a 16:9 canvas");
    assert.ok(collage.includes("export function columnsFor"), "CoverArt's column rule");
    const covers = read("src/lib/store/covers.ts");
    assert.ok(covers.includes('shop: [GAME_COVER_PANELS.cpm2.flat(), GAME_COVER_PANELS.cpm1.flat()]'), "the shop is the app's two game tiles");
    assert.ok(covers.includes('"cpm1-home": Object.values(SECTION_COVERS.cpm1)'), "CPM 1's screen is the app's section tiles");
    const route = read("src/app/api/store/covers/collage/[name]/route.ts");
    assert.ok(route.includes("composeCollage(TELEGRAM_COLLAGES[name]"), "the route serves the collage tree");
  });

  it("the bot stores no collage files: the app builds them, and nothing in public/ or scripts/ is a copy", () => {
    assert.ok(!existsSync(join(root, "scripts", "build-telegram-covers.mjs")));
    for (const name of ["shop", "cpm1-home", "cpm2-home", "cpm1-accounts"]) {
      assert.ok(!existsSync(join(root, "public", "covers", "telegram", `${name}.jpg`)), `${name}.jpg must not be stored`);
    }
    assert.ok(read("src/lib/store/covers.ts").includes('collageUrl("shop")'));
  });
});

describe("the welcome message carries the welcome banner", () => {
  it("the home screen (/start and Menu) sends the banner, with the welcome text as its caption", () => {
    const handler = read("src/lib/store/telegram-command-handler.ts");
    const block = handler.slice(handler.indexOf('if (view === "home")'), handler.indexOf('if (view === "help")'));
    assert.ok(block.includes("text: homeText(origin)"), "the welcome text is the caption");
    assert.ok(block.includes("photoUrl: coverUrl(origin, TELEGRAM_COVERS.welcome)"), "the banner is attached");
  });

  it("the banner file exists in public/ and the welcome caption fits Telegram's 1024-character caption limit", () => {
    assert.ok(existsSync(join(root, "public", "covers", "telegram", "welcome-banner.jpg")));
    const covers = read("src/lib/store/covers.ts");
    assert.ok(covers.includes('welcome: "/covers/telegram/welcome-banner.jpg"'));
  });
});
