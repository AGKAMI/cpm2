/**
 * Structural regressions that must never come back:
 * - loading.tsx only guards routes whose server awaits data (client-fetched
 *   pages skeleton themselves after mount — a route twin in front of them is
 *   a second fake wait before the real one),
 * - account photos never open in a new browser tab (in-app viewer only),
 * - exactly one <header> per shell (the global header rule).
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const appDir = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "app");

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

describe("api route auth gates", () => {
  // The console API (accounts/auth/trade) is gated by src/proxy.ts instead.
  // This locks the class of bug where POST /api/store/media/[productId]
  // shipped documented "admin only" with no check at all.
  const GATE_TOKENS = [
    "requireStoreAdmin",
    "requireStoreCustomer",
    "getStoreCustomer",
    "canAccessOrder",
    "assertTelegramAuth",
    "verifyTelegramInitData",
    "verifySessionToken",
    "currentStoreUserId",
    "canActAsCustomer",
    "resolveAdminStatus",
    "checkDurableRateLimit",
    "payfastSignature",
    "CRON_SECRET",
    "BOT_TOKEN",
    "WEBHOOK_SECRET",
    "timingSafeEqual",
  ];
  // Intentionally public, each with its own mitigation noted:
  const PUBLIC_WRITES = new Map<string, string>([
    ["store/auth/login/route.ts", "credential check + durable rate limit inside the service"],
    ["store/auth/register/route.ts", "account creation, validated + rate limited"],
    ["store/auth/logout/route.ts", "clears the caller's own session cookie only"],
    ["store/telegram/webhook/route.ts", "Telegram secret-token header verified in the handler"],
    ["store/customers/link-telegram/route.ts", "verification-code flow; the code is the credential"],
    ["store/customers/link-whatsapp/route.ts", "verification-code flow; the code is the credential"],
  ]);

  it("every mutating /api/store route references an auth gate", () => {
    const apiDir = join(appDir, "api");
    const routes = walk(apiDir).filter((f) => f.endsWith("route.ts"));
    const offenders: string[] = [];
    for (const file of routes) {
      const rel = file.slice(apiDir.length + 1).replace(/\\/g, "/");
      if (!rel.startsWith("store/")) continue; // console API: proxy-gated
      const src = readFileSync(file, "utf8");
      if (!/export async function (POST|PUT|PATCH|DELETE)/.test(src)) continue;
      if (PUBLIC_WRITES.has(rel)) continue;
      if (!GATE_TOKENS.some((token) => src.includes(token))) offenders.push(rel);
    }
    assert.deepEqual(offenders, [], `mutating store routes with no auth gate: ${offenders.join(", ")}`);
  });
});

describe("store page/API contract", () => {
  it("the appointments page's GET endpoint exists", () => {
    // The page fetches GET /api/store/appointments; the route only ever
    // had POST, so the page silently showed "No upcoming deliveries".
    const route = readFileSync(
      join(appDir, "api", "store", "appointments", "route.ts"),
      "utf8",
    );
    assert.match(route, /export async function GET/);
    assert.match(route, /export async function POST/);
  });
});

describe("store page/API contract", () => {
  it("the profile credentials endpoint exists", () => {
    // ProfileClient has always PATCHed /api/store/auth/credentials; the
    // route never existed, so credential changes 404'd silently.
    const route = readFileSync(
      join(appDir, "api", "store", "auth", "credentials", "route.ts"),
      "utf8",
    );
    assert.match(route, /export async function PATCH/);
    assert.match(route, /getStoreCustomer/);
  });
});

describe("store page/API contract", () => {
  it("the admin deliveries verify endpoint exists", () => {
    // The deliveries page verifies by APPOINTMENT id; it used to POST it
    // at the order delivery-evidence route (order id + evidence body),
    // so verifying a delivery could only ever 400/404.
    const route = readFileSync(
      join(appDir, "api", "store", "admin", "appointments", "[id]", "verify", "route.ts"),
      "utf8",
    );
    assert.match(route, /export async function POST/);
    assert.match(route, /requireStoreAdmin/);
    const page = readFileSync(
      join(appDir, "store", "admin", "deliveries", "page.tsx"),
      "utf8",
    );
    assert.ok(page.includes("/api/store/admin/appointments/${appointmentId}/verify"));
  });

  it("admin dashboard alert links target real pages", () => {
    // payment_rejected alerts carry an order id; there is no
    // /store/admin/orders/[id] page — the order page is /store/orders/[id].
    const page = readFileSync(
      join(appDir, "store", "admin", "dashboard", "page.tsx"),
      "utf8",
    );
    assert.ok(!page.includes("/store/admin/orders/"));
    assert.ok(page.includes("/store/orders/${selectedAlert.entityId}"));
  });
});

describe("store profile · CPM 2 username", () => {
  const read = (rel: string) => readFileSync(join(appDir, "..", rel), "utf8");

  it("renders the exact label and saves the edited username", () => {
    const profile = read("components/ProfileClient.tsx");
    assert.ok(profile.includes("CPM 2 USERNAMES"), "the profile field must use the requested label");
    assert.ok(profile.includes("customer.inGameName || \"—\""), "the saved username must be displayed from the customer profile");
    assert.ok(profile.includes("inGameName: username"), "saving must persist the edited username");
    assert.ok(profile.includes('window.localStorage.setItem("vanta_ingame_name", data.inGameName)'), "checkout autofill must receive the newly saved username");
  });

  it("restricts profile updates to the signed-in customer's own record", () => {
    const route = read("app/api/store/customers/[id]/route.ts");
    assert.ok(route.includes("getStoreCustomer(request)"), "the patch route must resolve the signed store identity");
    assert.ok(route.includes("linked.customer.id !== customerId"), "a customer must not patch another customer's profile");
    assert.ok(route.includes('sets.push("in_game_name = ?")'), "the username must be stored in the existing customer column");
  });

  it("prefills checkout from the saved CPM 2 username", () => {
    const checkout = read("components/CheckoutClient.tsx");
    const cart = read("components/CartPanel.tsx");
    assert.ok(checkout.includes("customer.inGameName"), "single-item checkout must use the saved username");
    assert.ok(cart.includes("customer.inGameName"), "cart checkout must use the saved username");
    assert.ok(checkout.includes('label="CPM 2 USERNAMES"'), "checkout must label the field consistently");
    assert.ok(cart.includes('label="CPM 2 USERNAMES"'), "cart checkout must label the field consistently");
  });
});

describe("app bootstrap scripts", () => {
  it("routes inline bootstrap code through Next Script, not raw React script elements", () => {
    const rootLayout = readFileSync(join(appDir, "layout.tsx"), "utf8");
    const storeLayout = readFileSync(join(appDir, "store", "layout.tsx"), "utf8");
    assert.doesNotMatch(rootLayout, /<script\b/, "root layout must not render raw script elements");
    assert.doesNotMatch(storeLayout, /<script\b/, "nested store layout must not render raw script elements");
    for (const id of ["telegram-webapp-ready", "cpm2-theme-bootstrap", "telegram-initdata-capture"]) {
      assert.ok(rootLayout.includes(`id=\"${id}\"`), `${id} must be a managed Next Script`);
    }
    assert.ok(rootLayout.includes('strategy="beforeInteractive"'), "bootstrap scripts must run before hydration");
  });
});

describe("legal documents", () => {
  it("both legal routes render one shared source of truth", () => {
    // Each route used to carry a full copy of every policy; the copies
    // had already drifted (the /legal payment policy omitted Telegram
    // Stars, the profile copy said "We will receive a confirmation").
    for (const rel of [
      join("legal", "[doc]", "page.tsx"),
      join("store", "profile", "legal", "[doc]", "page.tsx"),
    ]) {
      const src = readFileSync(join(appDir, rel), "utf8");
      assert.ok(src.includes("@/lib/legal-docs"), `${rel} must import the shared legal docs`);
      assert.ok(!src.includes("const LEGAL_DOCS"), `${rel} must not carry its own copy of the policies`);
    }
    const shared = readFileSync(join(appDir, "..", "lib", "legal-docs.tsx"), "utf8");
    for (const slug of ["terms", "privacy", "refund", "delivery", "payment", "cancellation", "appointment", "dispute"]) {
      assert.ok(shared.includes(`${slug}: {`), `shared legal docs missing ${slug}`);
    }
  });
});

describe("app structure", () => {
  it("loading.tsx only guards routes whose server awaits data", () => {
    // A route-level skeleton earns its place only when the server awaits
    // data before any UI can render — those navigations would otherwise
    // sit frozen on the previous page. Client-fetched pages render their
    // own skeleton after mount, so a loading.tsx twin in front of them
    // flashes a second, fake wait before the real one.
    const serverDataRoutes = [
      join("store", "cpm1", "loading.tsx"),
      join("store", "cpm2", "loading.tsx"),
      join("store", "cpm1", "[section]", "loading.tsx"),
      join("store", "cpm2", "[section]", "loading.tsx"),
      join("store", "checkout", "[productId]", "loading.tsx"),
      join("store", "products", "[id]", "loading.tsx"),
    ];
    const expected = serverDataRoutes.map((rel) => join(appDir, rel)).sort();
    const actual = walk(appDir)
      .filter((f) => f.endsWith("loading.tsx"))
      .sort();
    assert.deepEqual(
      actual,
      expected,
      "loading.tsx must exist exactly on the server-data routes and nowhere else",
    );
    // The kept guards still await real catalogue data on the server.
    for (const rel of [join("store", "cpm1", "page.tsx"), join("store", "cpm2", "page.tsx")]) {
      assert.ok(
        readFileSync(join(appDir, rel), "utf8").includes("await listProducts"),
        `${rel} must fetch its catalogue on the server (that is why it keeps its loading guard)`,
      );
    }
  });

  it("account images open in-app, never a new tab", () => {
    const page = readFileSync(join(appDir, "accounts", "[id]", "page.tsx"), "utf8");
    assert.ok(!page.includes("window.open"), "account page must not window.open images");
    assert.ok(page.includes("ImageLightbox"), "account page must use the in-app viewer");
  });

  it("one global header per shell, none in page components", () => {
    const storeShell = readFileSync(join(appDir, "..", "components", "StoreShell.tsx"), "utf8");
    assert.equal((storeShell.match(/<header/g) ?? []).length, 1);
    for (const name of ["GameHubShell.tsx", "GameSectionList.tsx", "StoreHub.tsx"]) {
      const raw = readFileSync(join(appDir, "..", "components", name), "utf8");
      // Strip comments first — an explanatory "NOT a <header>" note is not JSX.
      const src = raw.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
      assert.ok(!/<header[\s>]/.test(src), `${name} must not render its own <header>`);
    }
  });

  it("skeletons are page twins, not detached generic compositions", () => {
    const skel = (name: string) =>
      readFileSync(join(appDir, "..", "components", "skeleton", name), "utf8");

    // Profile: left identity header, equal-share tabs and the Account-tab
    // cards — never the old centred avatar over three bars.
    const profile = skel("ProfileSkeleton.tsx");
    assert.ok(profile.includes('width="80px" height="80px"'), "profile skeleton must keep the 80px identity avatar");
    assert.ok(profile.includes("flex flex-1 justify-center px-2 py-2"), "profile skeleton tabs must share the row like the page");
    assert.ok(profile.includes("Personal information"), "profile skeleton must mirror the personal-information card");
    assert.ok(profile.includes("Account menu"), "profile skeleton must mirror the account menu");
    assert.ok(!profile.includes("max-w-lg"), "profile skeleton must not invent a narrower page width");
    assert.ok(!profile.includes("mx-auto mb-3"), "profile skeleton must not centre the identity header");

    // Store pages keep the frames their pages render.
    assert.ok(skel("StoreHomeSkeleton.tsx").includes("max-w-3xl"), "home skeleton must use the hub frame");
    assert.ok(skel("StoreHomeSkeleton.tsx").includes("aspect-[16/9]"), "home skeleton must mirror the image game cards");
    assert.ok(skel("ProductSkeleton.tsx").includes("aspect-[2096/1168]"), "product skeleton must use the CPM2 product frame");
    assert.ok(skel("DashboardSkeleton.tsx").includes("Active Orders") || skel("DashboardSkeleton.tsx").includes("OrderCardSkeleton"), "dashboard skeleton must mirror the order sections");
    assert.ok(!skel("DashboardSkeleton.tsx").includes('className="p-4 space-y-6"'), "dashboard skeleton must not add its own page padding");

    // Route skeletons take their game/layout variant from the route.
    const routes = skel("RouteSkeletons.tsx");
    assert.ok(routes.includes("productImageFrameClass(game)"), "section skeleton must use the route game's image frame");
    assert.ok(routes.includes("FleetRegisterSkeleton"), "fleet registers need their own skeleton");
    assert.ok(routes.includes("AccountDetailSkeleton"), "fleet account detail needs its own skeleton");
    assert.ok(routes.includes("LoginSkeleton"), "the console lock needs its own skeleton");
    assert.ok(routes.includes("WalletSkeleton"), "the store wallet needs its own skeleton");
    assert.ok(routes.includes('className="mx-auto w-full max-w-2xl p-8"'), "legal skeleton must mirror LegalDocView");

    // Detached inventions with no page twin stay deleted.
    for (const stale of ["CategoriesSkeleton", "AdminCatalogueSkeleton", "PageSkeleton"]) {
      assert.ok(!routes.includes(`export function ${stale}`), `${stale} must not return as a generic skeleton`);
      assert.ok(!skel("index.ts").includes(stale), `${stale} must not be exported`);
    }

    // The surviving loading files (server-data routes only) choose the
    // skeleton for their exact route and game frame.
    const loading = (rel: string) => readFileSync(join(appDir, rel), "utf8");
    assert.ok(loading(join("store", "cpm1", "[section]", "loading.tsx")).includes('game="cpm1"'), "CPM1 sections must use the CPM1 frame");
    assert.ok(loading(join("store", "cpm2", "[section]", "loading.tsx")).includes('game="cpm2"'), "CPM2 sections must use the CPM2 frame");
  });

  it("no hard-coded light-slate skeleton fills remain", () => {
    const globals = readFileSync(join(appDir, "globals.css"), "utf8");
    assert.ok(globals.includes(".skel-block"), "theme-aware skeleton fill must exist");
    const skelDir = join(appDir, "..", "components", "skeleton");
    for (const file of readdirSync(skelDir)) {
      const src = readFileSync(join(skelDir, file), "utf8");
      assert.ok(!src.includes("#e2e8f0") && !src.includes("#f1f5f9"), `${file} hard-codes a light fill`);
    }
  });
});

describe("fleet account image downloads", () => {
  it("every account image offers a download (grid tile + lightbox)", () => {
    const accountPage = readFileSync(join(appDir, "accounts", "[id]", "page.tsx"), "utf8");
    assert.ok(accountPage.includes("DownloadIcon"), "account gallery must render the download icon");
    // Downloads go through the blob-save helper (a bare a[download] is ignored
    // cross-origin / in the WebView) and confirm with a toast.
    assert.match(accountPage, /downloadImage\(img\.imageUrl, name\)/, "grid tiles save via the download helper");
    assert.ok(accountPage.includes("`account-${id}-image-"), "grid tiles download with a friendly filename");
    assert.ok(accountPage.includes("toast.success"), "grid tile downloads confirm with a toast");
    const lightbox = readFileSync(join(appDir, "..", "components", "ImageLightbox.tsx"), "utf8");
    assert.ok(lightbox.includes("DownloadIcon"), "lightbox must render the download icon");
    assert.match(lightbox, /downloadImage\(image\.src, name\)/, "lightbox downloads the viewed image");
    assert.ok(lightbox.includes("toast.success"), "lightbox downloads confirm with a toast");
    const icon = readFileSync(join(appDir, "..", "components", "DownloadIcon.tsx"), "utf8");
    assert.ok(icon.includes("M12 13V4"), "download glyph path must stay the Flowbite outline download");
  });
});

describe("fleet navigation and register search", () => {
  it("account page goes back to where the user was, never the game picker", () => {
    const page = readFileSync(join(appDir, "accounts", "[id]", "page.tsx"), "utf8");
    assert.ok(page.includes("router.back()"), "back must prefer the real history entry");
    assert.match(page, /router\.push\(`\/fleet\/\$\{account\.game\}`\)/, "fresh landings fall back to the account's game register");
    assert.ok(!page.includes('<BackLink href="/fleet" label="Fleet" />'), "the /fleet game picker must not be the back target");
  });

  it("add-account preselects the game of the register page in view", () => {
    const modal = readFileSync(join(appDir, "..", "components", "AccountFormModal.tsx"), "utf8");
    assert.ok(modal.includes("defaultGame"), "the form must accept a preselected game");
    assert.match(modal, /account\?\.game \?\? defaultGame \?\? "cpm2"/, "editing wins, then the page's game, then the default");
    const shell = readFileSync(join(appDir, "..", "components", "AppShell.tsx"), "utf8");
    assert.match(shell, /pathname === "\/fleet\/cpm1" \? "cpm1"/, "CPM1 register must preselect CPM1");
    assert.ok(shell.includes("defaultGame={routeGame}"), "the shell must pass the route game into the form");
  });

  it("register search is the themed Uiverse pill, credit intact", () => {
    const search = readFileSync(join(appDir, "..", "components", "SearchInput.tsx"), "utf8");
    assert.ok(search.includes("From Uiverse.io by ahmedyasserdev"), "Uiverse credit must stay at the top of the component");
    assert.ok(search.includes("focus:border-primary"), "focus border must resolve through the theme, not a hard-coded blue");
    const globalsCss = readFileSync(join(appDir, "globals.css"), "utf8");
    assert.ok(
      globalsCss.includes(".focus\\:border-primary:focus"),
      "globals.css must enforce the focus variant — Tailwind cannot generate variants of the manual .border-primary utility",
    );
    assert.ok(search.includes("bg-paper-raised"), "surface must resolve through the theme");
    const toolbar = readFileSync(join(appDir, "..", "components", "Toolbar.tsx"), "utf8");
    assert.ok(toolbar.includes("SearchInput"), "the register toolbar must use the shared search pill");
  });
});

describe("staged progress narration", () => {
  const read = (rel: string) => readFileSync(join(appDir, "..", rel), "utf8");

  it("shared component narrates steps and resolves colours through theme tokens", () => {
    const progress = read("components/ui/StagedProgress.tsx");
    assert.ok(progress.includes("bg-primary"), "active/done accents must follow the active theme");
    assert.ok(progress.includes("animate-spin"), "the running step must show a spinner");
    assert.ok(progress.includes('role="progressbar"'), "the overall bar must be a real progressbar");
    assert.ok(progress.includes('variant?: "fleet" | "vanta"'), "both apps must be supported");
  });

  it("fleet account uploads narrate optimize -> upload -> link with a measured percent", () => {
    const page = readFileSync(join(appDir, "accounts", "[id]", "page.tsx"), "utf8");
    assert.ok(page.includes('"Optimizing images"'), "the compress phase must be narrated");
    assert.ok(page.includes('"Uploading images"'), "the upload phase must be narrated");
    assert.ok(page.includes('"Linking to account"'), "the gallery-link phase must be narrated");
    assert.ok(page.includes("totalUnits"), "overall percent must be measured from real pipeline units");
    assert.ok(page.includes("StagedProgress"), "the account page must render the staged panel");
  });

  it("vanta admin image pickers narrate their pipelines", () => {
    const admin = read("app/store/admin/page.tsx");
    assert.ok(admin.includes("PRODUCT_IMAGE_STEPS"), "product image stages must exist");
    assert.ok(admin.includes("PICK_IMAGE_STEPS"), "category/promotion pick stages must exist");
    assert.ok(admin.includes("setProductImageProgress({ step: 1 })"), "upload stage must advance after compress");
    assert.ok(admin.includes("setCategoryImageProgress"), "category picker must narrate");
    assert.ok(admin.includes("setPromotionImageProgress"), "promotion picker must narrate");
  });

  it("checkout, bulk import and fleet CSV import narrate their phases", () => {
    const checkout = read("components/CheckoutClient.tsx");
    assert.ok(checkout.includes("Placing your order"), "checkout must narrate order placement");
    assert.ok(checkout.includes("Uploading proof of payment"), "EFT checkout must narrate the proof upload");
    const bulk = read("app/store/admin/bulk/page.tsx");
    assert.ok(bulk.includes("Importing products"), "bulk CSV import must narrate the server phase");
    const modal = read("components/ImportModal.tsx");
    assert.ok(modal.includes("Creating accounts"), "fleet CSV import must narrate account creation");
  });

  it("vanta admin form saves narrate save -> notify -> refresh", () => {
    const admin = read("app/store/admin/page.tsx");
    for (const setter of ["setProductSaveProgress", "setCategorySaveProgress", "setPromotionSaveProgress"]) {
      assert.ok(admin.includes(setter), `${setter} must drive a staged save panel`);
    }
    assert.ok(admin.includes("Notifying customers"), "create flows must narrate the customer notification phase");
    assert.ok(admin.includes("Refreshing catalogue"), "saves must narrate the catalogue refresh phase");
  });
});

describe("mobile layout, eyebrow retirement and store gating", () => {
  const read = (rel: string) => readFileSync(join(appDir, "..", rel), "utf8");
  const globals = read("app/globals.css");

  it("eyebrow treatment is retired: labels are plain, titles are fluid", () => {
    const labelBlock = globals.slice(globals.indexOf(".label-caps {"), globals.indexOf(".label-caps {") + 300);
    assert.ok(labelBlock.includes("text-transform: none"), "label-caps must not render as uppercase eyebrows");
    assert.ok(!labelBlock.includes("letter-spacing: 0.14em"), "wide eyebrow tracking must be gone");
    assert.ok(globals.includes("clamp(1.65rem, 6vw, 2.6rem)"), "display titles must scale down on phones instead of squeezing");
    const toolbar = read("components/Toolbar.tsx");
    assert.ok(!toolbar.includes("Search register</span>"), "toolbar controls carry no eyebrow labels");
  });

  it("product page shows the price once per panel, never in the heading", () => {
    const page = read("components/ProductPageClient.tsx");
    assert.ok(!page.includes("meta={`${formatPrice"), "the heading must not duplicate the price above the image");
    assert.ok(!page.includes(">Price</span>"), "the purchase panel must not list Price and Total as duplicates");
  });

  it("profile login form resolves colours through theme tokens", () => {
    const start = globals.indexOf("VANTA auth form");
    const block = globals.slice(start, globals.indexOf("Hide native number-input spinners", start));
    assert.ok(block.includes("var(--primary)"), "auth accents must follow the active theme");
    assert.ok(block.includes("var(--foreground)"), "auth text must follow the active theme");
    assert.ok(!block.includes("#ffe0a6"), "hardcoded gold must be gone from the auth form");
    assert.ok(!block.includes("#000"), "hardcoded black card must be gone from the auth form");
    const profile = read("components/ProfileClient.tsx");
    assert.ok(!profile.includes("vanta-auth-grad"), "auth icons must not use the black/white gradient strokes");
  });

  it("role tag can actually sit on the avatar (no position override)", () => {
    const shared = globals.slice(globals.indexOf(".role-owner,\n.role-admin,"), globals.indexOf("@keyframes roleShineSweep"));
    assert.ok(!shared.includes("position: relative"), "the shared role rule must not knock the badge out of absolute placement");
  });

  it("telegram stars is only offered inside telegram", () => {
    const init = read("lib/client-initdata.ts");
    assert.ok(init.includes("export function isTelegramPlatform"), "a shared platform detector must exist");
    const checkout = read("components/CheckoutClient.tsx");
    assert.ok(checkout.includes("isTelegramPlatform()"), "checkout must detect the platform");
    assert.ok(checkout.includes("onTelegram &&"), "the stars option must be gated on telegram");
  });

  it("product checkout offers payfast for zar items and refuses it when unconfigured", () => {
    const checkout = read("components/CheckoutClient.tsx");
    assert.ok(checkout.includes('value="payfast"'), "checkout must offer a PayFast radio");
    assert.ok(checkout.includes("payfastAvailable &&"), "the PayFast option must be gated on ZAR products");
    assert.ok(checkout.includes('paymentMethod === "payfast") {'), "a PayFast order with no URL must not fall through to the order page");
    // The checks live in the shared start (used by the web route and the bot).
    const route = read("app/api/store/checkout/route.ts") + read("lib/store/checkout-start.ts");
    assert.ok(route.includes("isPayFastConfigured()"), "checkout must check PayFast configuration before creating the order");
    assert.ok(route.includes("payfast_unconfigured"), "an unconfigured PayFast checkout must return a clear error");
  });

  it("eft review previews the proof in-app", () => {
    const review = read("components/EftReviewClient.tsx");
    assert.ok(review.includes("View proof"), "admins need an explicit view action for proofs");
    assert.ok(review.includes("ImageLightbox"), "the proof preview must be the in-app viewer, not a new tab");
    assert.ok(!review.includes("View proof of payment ↗"), "the old new-tab proof link must be gone");
  });

  it("buying is members-only: guests are gated at every buy surface", () => {
    const gate = read("components/StoreAuthGate.tsx");
    assert.ok(gate.includes("useStoreAuth"), "a shared store auth hook must exist");
    assert.ok(gate.includes("SignInGate"), "a shared sign-in gate must exist");
    for (const rel of [
      "components/CheckoutClient.tsx",
      "components/ProductPageClient.tsx",
      "components/CategoryProductsClient.tsx",
      "components/CartPanel.tsx",
      "app/store/cart/checkout/page.tsx",
    ]) {
      assert.ok(read(rel).includes("useStoreAuth"), `${rel} must check sign-in before buying`);
    }
  });

  it("home page carries the identity + wallet header again", () => {
    const hub = read("components/StoreHub.tsx");
    assert.ok(hub.includes("<WalletHeader />"), "the hub must mount the identity/wallet header");
    const header = read("components/WalletHeader.tsx");
    assert.ok(header.includes("Logged in on"), "the platform line must be back");
    assert.ok(header.includes("detectPlatform"), "the platform must come from the shared detector");
    assert.ok(header.includes("Available balance"), "the wallet card must be back");
    assert.ok(header.includes("StarIcon"), "stars must use the app SVG, never an emoji");
  });

  it("home promotions are one shelf, with one price treatment and a guest prompt", () => {
    const hub = read("components/StoreHub.tsx");
    // One promotions shelf: no second, text-row "Promotions" strip that repeats
    // the same products in a different style.
    assert.ok(!hub.includes('title="Promotions"'), "the duplicate Promotions text shelf must be gone");
    assert.ok(!hub.includes("Manage"), "customers must not see the admin 'Manage' link on the home page");
    // Promoted includes sale items too, and a card never assumes a promotion
    // exists (no non-null assertion on p.promo).
    assert.ok(hub.includes("(p.promo || p.isSale)"), "the promotions shelf must include sale items");
    assert.ok(!hub.includes("p.promo!"), "promo must be optional on shelf cards");
    // Every shelf prices through the shared formatter, never a hardcoded "R".
    assert.ok(!hub.includes("R ${"), "shelf prices must not hardcode the currency prefix");
    assert.ok(!hub.includes("R {(promoPrice"), "shelf prices must not hardcode the currency prefix");
    assert.ok(hub.includes("function ShelfPrice"), "shelf cards must share one price component");
    assert.ok(hub.includes("SOLD OUT"), "new additions must show sold-out state like the promoted cards");
    // New additions only keep products with a cover, so the shelf never shows a blank card.
    assert.ok(hub.includes("p.isNew && p.coverUrl"), "new additions must filter on cover before slicing");
    // Guests get a single slim prompt rather than an empty wallet card.
    const header = read("components/WalletHeader.tsx");
    assert.ok(header.includes("Browsing as a guest"), "guests need the one-line sign-in prompt");
    assert.ok(header.includes("Available balance"), "the signed-in balance label must stay");
  });

  it("home header: no redundant game count, full-width identity, avatar fallback", () => {
    const hub = read("components/StoreHub.tsx");
    assert.ok(!hub.includes("2 games"), "the game-count badge repeats the two game tiles; it must go");
    assert.ok(!hub.includes("in the shop"), "game subtitles must stay short so they never truncate");
    const header = read("components/WalletHeader.tsx");
    assert.ok(header.includes("whitespace-nowrap"), "the Add funds action must not wrap or push past the card");
    assert.ok(header.includes("onError={() => setPhotoFailed(true)}"), "a broken photo must fall back to the letter");
    assert.ok(header.includes("identity?.photoUrl && !photoFailed"), "the letter fallback must replace the broken photo");
  });

  it("new additions sit directly under the game picker; username and ID edits are mobile-sized", () => {
    const hub = read("components/StoreHub.tsx");
    const games = hub.indexOf('aria-label="Browse"');
    const arrivals = hub.indexOf('title="New additions"');
    const categories = hub.indexOf("admin-created category shelves");
    assert.ok(games > 0 && arrivals > games, "New additions must come after the game tiles");
    assert.ok(arrivals < categories, "New additions must come before the category shelves");
    // Mobile first: the Telegram mini app is a phone. Inputs are 44px tall and
    // 16px text (no iOS focus zoom), and the edit buttons go full width.
    const field = read("components/ui/Field.tsx");
    assert.ok(field.includes("h-11 w-full"), "text inputs must be 44px tall on phones");
    assert.ok(field.includes("text-base sm:h-10 sm:text-sm"), "inputs need 16px text on phones so iOS does not zoom");
    const profile = read("components/ProfileClient.tsx");
    assert.ok(profile.includes("min-h-11 w-full"), "profile edit inputs must be full width and 44px tall");
    assert.ok(profile.includes("grid grid-cols-2 gap-2"), "profile save/cancel must be full-width on phones");
    assert.ok(profile.includes('placeholder="Your Car Parking Multiplayer 2 name"'), "the username field must say what to type");
  });

  it("card tags form one ordered row and sold out dominates", () => {
    const tags = read("components/CardTags.tsx");
    assert.ok(tags.includes("card-tag-new"), "the NEW tag must be brushed blue metal");
    assert.ok(tags.includes("NEW"), "the tag must say NEW");
    assert.ok(tags.includes("orderedCardTags"), "the row must follow the shared hierarchy");
    assert.ok(tags.includes("flex-nowrap"), "tags must sit on ONE line, never stack or overlap");
    assert.ok(tags.includes("soldout"), "sold out must have its dominating pill");
    assert.equal((tags.match(/product-tag-pill/g) ?? []).length, 5, "all five product tags must use shared sizing");
    for (const rel of ["components/GameSectionList.tsx", "components/CategoryProductsClient.tsx", "components/StoreHub.tsx", "components/ProductPageClient.tsx"]) {
      assert.ok(read(rel).includes("<CardTags"), `${rel} must render the shared tag row`);
    }
    // No card may paint the promotion's colours as a flat background
    // wash any more — promoted cards are brushed metal in the chosen
    // colour, and the tag row replaces the old centred pill strip.
    for (const rel of ["components/GameSectionList.tsx", "components/CategoryProductsClient.tsx", "components/StoreHub.tsx", "components/ProductPageClient.tsx"]) {
      const src = read(rel);
      assert.ok(!src.includes("accentColor}22"), `${rel} must not flat-wash the promo colours`);
      assert.ok(!src.includes("flex justify-center pt-1.5"), `${rel} must not centre a lone promo pill`);
    }
    const globals = read("app/globals.css");
    const sharedPillSizing = globals.slice(
      globals.indexOf(".product-tag-pill {"),
      globals.indexOf(".promo-pill::after,"),
    );
    assert.ok(sharedPillSizing.includes("height: 18px"), "all product pills must share one height");
    assert.ok(sharedPillSizing.includes("font-size: 8px"), "all product pills must share one type size");
    assert.ok(!globals.includes(".metallic-pill.soldout {"), "sold out must not override the shared pill size");
    assert.ok(globals.includes(".promo-metal-card"), "promoted cards need the metallic treatment");
    assert.ok(globals.includes("--promo-metal"), "the metal must come from the promotion's chosen colour");
    assert.ok(globals.includes("animation: promotionShine 3s infinite linear;"), "the metal must run the shine sweep");
    // Every tag is real metal: brushed gradient + the locked shine sweep.
    assert.ok(globals.includes(".card-tag-new"), "the NEW tag needs its brushed-blue class");
    assert.ok(globals.includes(".metallic-pill::after"), "sale/featured/sold-out pills must run the shine sweep");
    assert.ok(globals.includes(".promo-pill::after"), "the promoted pill must run the shine sweep");
    for (const kind of ["sale", "featured", "soldout"]) {
      assert.ok(tags.includes(`metallic-pill--${kind}`), `${kind} must have its own hue variant`);
    }
    const fixedTagHues = [...globals.matchAll(/\.metallic-pill--(?:sale|featured|soldout)\s*\{\s*--pill-hue:\s*(#[0-9a-f]{6});\s*\}/gi)]
      .map((match) => match[1].toLowerCase());
    assert.equal(fixedTagHues.length, 3, "sale, featured, and sold out need explicit hue assignments");
    assert.equal(new Set(fixedTagHues).size, 3, "sale, featured, and sold out must all use different hues");
    // Same metal strength, same shape: the pills brush with the NEW
    // tag's bright/mid/deep 105deg bands (not the old smooth vertical
    // fade), and NEW wears the promoted pill's exact geometry.
    assert.ok(globals.includes("linear-gradient(105deg, color-mix(in srgb, var(--pill-hue) 45%, white) 0%"), "the pills must brush in bands like the NEW tag");
    assert.ok(!globals.includes("var(--pill-hue) 88%, white"), "the pills' smooth vertical fade must be gone");
    const newTagBlock = globals.slice(globals.indexOf(".card-tag-new {"), globals.indexOf(".promo-pill {"));
    const newTagHue = newTagBlock.match(/--pill-hue:\s*(#[0-9a-f]{6})/i)?.[1]?.toLowerCase() ?? "";
    assert.equal(newTagHue, "#2563eb", "NEW must use the chosen blue hue");
    assert.ok(!fixedTagHues.includes(newTagHue), "NEW blue must differ from sale, featured, and sold-out hues");
    assert.ok(newTagBlock.includes("background: linear-gradient(105deg, color-mix(in srgb, var(--pill-hue) 45%, white) 0%"), "NEW must use the same brushed-band recipe as the other tags");
    assert.ok(newTagBlock.includes("border-radius: 999px"), "the NEW tag must have the promoted pill's rounded shape");
    assert.ok(newTagBlock.includes("padding: 2px 8px"), "the NEW tag must have the promoted pill's padding");
    const promoFontSize = globals.slice(globals.indexOf(".promo-pill {")).match(/font-size:\s*(\d+(?:\.\d+)?px)/)?.[1] ?? "";
    assert.ok(Boolean(promoFontSize) && newTagBlock.includes("font-size: " + promoFontSize), "the NEW tag must have the promoted pill's type size");
    assert.ok(!tags.includes("card-tag-new rounded-md"), "NEW must not sit as a rounded rectangle beside the pills");
    assert.ok(!globals.includes("linear-gradient(105deg, #a8a292 0%, #7a7466 20%, #4a4436 38%"), "the promotion card's hardcoded bronze must be gone");
  });

  it("notification broadcasts honour the opt-out and price drops fan out", () => {
    const route = read("app/api/store/admin/notifications/route.ts");
    assert.ok(route.includes("WHERE c.notifications_enabled = 1"), "broadcasts must only target opted-in customers");
    const admin = read("app/store/admin/page.tsx");
    assert.ok(admin.includes('kind: "price_drop"'), "putting a product on sale must notify like a new product");
  });

  it("profile security policies open in a modal, not a new page", () => {
    const profile = read("components/ProfileClient.tsx");
    assert.ok(profile.includes("LEGAL_DOCS"), "the modal must render the shared legal content");
    assert.ok(profile.includes("setOpenPolicy(p.slug)"), "policy rows must open the modal");
    assert.ok(profile.includes("<Modal"), "policies must open in the shared modal");
    assert.ok(profile.includes("activePolicy.body"), "the modal must render the selected document");
    assert.ok(!profile.includes("href={`/store/profile/legal/${p.slug}`}"), "security-tab policies must not navigate away");
  });

  it("quick login is gated on a server-verified role, not Telegram presence", () => {
    const profile = read("components/ProfileClient.tsx");
    // Quick Login appears for a signed-out visitor only when the server
    // verified an admin/owner role. Telegram presence is no longer required,
    // and the click re-verifies server-side.
    assert.ok(profile.includes("!customer && adminRole && ("), "quick login must be gated on the verified role");
    assert.ok(!profile.includes("(initialTelegramUser || telegramUser) && adminRole"), "quick login must not require Telegram presence");
    assert.ok(!profile.includes("(adminRole || adminSessionFlag)"), "the role/session gate must stay gone");
    assert.ok(!profile.includes("Telegram-only: outside the app"), "no stale Telegram-only marker string");
    // Detection must not wait out the Telegram initData poll on the web:
    // it checks the signed session immediately and re-runs on login/logout.
    assert.ok(profile.includes("const first = await check(firstData)"), "detection must check the existing identity immediately");
    assert.ok(profile.includes("}, [customerId]);"), "detection must re-run when the customer logs in or out");
    // Role detection alone must never mark an admin session active; only the
    // explicit Quick Login click does.
    const detectStart = profile.indexOf("const detectAdmin = async");
    const detectBlock = profile.slice(detectStart, profile.indexOf("detectAdmin();", detectStart));
    assert.ok(!detectBlock.includes("setAdminSessionActive"), "role detection must not set the sign-in marker");
    assert.ok(profile.includes("setAdminSessionActive(true);"), "quick login must set the sign-in marker on click");
    assert.ok(!profile.includes('localStorage.setItem("vanta_admin_session"'), "the legacy localStorage marker must not be written");
    // The click still re-verifies server-side; display is never authority.
    const service = read("lib/store/admin-service.ts");
    assert.ok(service.includes("assertTelegramAuth"), "admin status must come from signed Telegram initData");
    assert.ok(service.includes("isSignedOwnerSession"), "web owner status must come from the signed session only");

    // The button must follow the active theme like everything else. Its
    // old metallic fill was flattened by the Button outline variant's
    // !important bg-background, and its label was hardcoded black/white
    // per role — palette switches never reached it.
    assert.ok(profile.includes("quick-login-btn"), "the button must wear the themed quick-login class");
    assert.ok(!profile.includes("metallic-gold text-black"), "owner must not hardcode gold/black");
    assert.ok(!profile.includes("metallic-indigo text-white"), "admin must not hardcode indigo/white");
    const globals = read("app/globals.css");
    const qlStart = globals.indexOf(".quick-login-btn {");
    const qlBlock = globals.slice(qlStart, globals.indexOf(".quick-login-btn:hover", qlStart));
    assert.ok(qlBlock.includes("var(--brand-gold-light)"), "the fill must start from the palette's light accent");
    assert.ok(qlBlock.includes("var(--brand-gold)"), "the fill must ride the palette accent");
    assert.ok(qlBlock.includes("var(--brand-gold-deep)"), "the fill must end at the palette's deep accent");
    assert.ok(qlBlock.includes("var(--primary-foreground)"), "the label must use the mode-aware on-accent colour");
    assert.ok(qlBlock.includes("!important"), "the fill must beat the outline variant's !important background");
  });

  it("hot paths fire independent reads together, and private data is never cached", () => {
    // Profile used to chain profile → orders/wishlist → wallet: three
    // stacked round trips before the stats filled in. The reads share
    // auth headers and depend on nothing from each other, so they must
    // be launched concurrently, and the loading state must end with the
    // profile read, not the slowest stat.
    const profile = read("components/ProfileClient.tsx");
    assert.ok(profile.includes("void loadOrders();"), "orders must launch without awaiting the profile");
    assert.ok(profile.includes("void loadWishlist();"), "wishlist must launch without awaiting the profile");
    assert.ok(profile.includes("void loadWallet();"), "wallet must launch without awaiting the profile");

    // The shell status check runs on every mount/focus: admin status and
    // profile must be one parallel pair, not two sequential trips.
    const shell = read("components/StoreShell.tsx");
    assert.ok(
      shell.includes("await Promise.all([checkAdmin(), checkProfile()]);"),
      "shell status reads must run in parallel",
    );

    // The client cache (public catalogue, 30s) must never hold a private
    // response — a shared browser would leak it to the next user.
    const client = read("lib/store/client.ts");
    for (const prefix of ['"/profile"', '"/orders"', '"/wallet"', '"/owner"', '"/admin"']) {
      assert.ok(client.includes(prefix), `${prefix} must be on the never-cache list`);
    }
  });

  it("destructive actions confirm in-app, never via window.confirm", () => {
    // window.confirm() is not implemented inside the Telegram WebView —
    // it silently answers "no", so every confirm-gated admin action
    // (product delete/hide, promotion delete, admin removal...) appeared
    // to do nothing in the app. Confirmations must go through the
    // in-app dialog, hosted once by the shell every store page renders.
    const appPages = walk(appDir).filter((f) => f.endsWith(".tsx"));
    for (const file of appPages) {
      assert.ok(
        !readFileSync(file, "utf8").includes("window.confirm"),
        `${file} must use confirmAction, not window.confirm`,
      );
    }
    const shell = read("components/StoreShell.tsx");
    assert.ok(shell.includes("<ConfirmHost />"), "the shell must host the confirm dialog");
    const dialog = read("components/ui/ConfirmDialog.tsx");
    assert.ok(dialog.includes("export function confirmAction"), "a promise-based confirm must exist");
    assert.ok(dialog.includes("export function ConfirmHost"), "the dialog host must exist");
    const admin = read("app/store/admin/page.tsx");
    assert.ok(admin.includes('confirmAction(`Permanently delete') || admin.includes('Permanently delete "${p.name}"?'), "permanent delete must confirm in-app");
    assert.ok(admin.includes('confirmLabel: "Delete", danger: true'), "permanent delete must confirm as a destructive action");
  });

  it("the dock shows ADMIN for a verified admin and OWNER for the verified owner; neither is seeded from cache", () => {
    const shell = read("components/StoreShell.tsx");
    // Seeding isAdmin/isOwner from a client cache leaked ADMIN/OWNER to
    // signed-out visitors on a shared / prior-used browser, so the dock now
    // starts hidden (null) and reveals them only after a server is-admin
    // check confirms the role. The lastDockStatus cache + shellHasMounted
    // gate stay (hydration-safe) but are no longer read as the initial value.
    assert.ok(shell.includes("let lastDockStatus"), "the shell keeps the verified-status cache (hydration-safe)");
    assert.ok(!shell.includes("cachedDockStatus()?.isAdmin"), "admin must NOT seed from the client cache, hidden until server-verified");
    assert.ok(!shell.includes("cachedDockStatus()?.isOwner"), "owner must NOT seed from the client cache");
    assert.ok(shell.includes("lastDockStatus = {"), "a verified check still refreshes the cache");
    // Current rule (master, 10d372a): Admin for a server-verified admin, Owner
    // for the verified owner. A session flag alone must still not reveal ADMIN.
    assert.ok(shell.includes('t.key === "admin"\n        ? isAdmin === true'), "ADMIN shows for a server-verified admin");
    assert.ok(shell.includes('t.key === "owner"\n          ? isOwner === true'), "OWNER shows for the server-verified owner");
    assert.ok(!shell.includes("isAdmin === true || adminSessionFlag"), "a session flag alone must not reveal ADMIN");
    assert.ok(!shell.includes('localStorage.setItem("vanta_admin_session"'), "role detection must not write the admin marker");
    // …but never during the hydration render or on the server: reading
    // browser state there caused the React #418 black page before.
    assert.ok(shell.includes("shellHasMounted"), "cache reads must be gated on a completed first mount");
    assert.ok(shell.includes("shellHasMounted = true"), "the first mount must open the cache gate");

    // The cache only survives if page switches stay in-app: the dock must
    // navigate client-side, never with a full document load.
    const dock = read("components/ui/dock.tsx");
    assert.ok(dock.includes("router.push(href)"), "dock taps must navigate client-side");
    assert.ok(!dock.includes("window.location.href"), "the dock must not force a full page load");
  });

  it("activity, cart and notifications open as modals, not pages", () => {
    const hub = read("components/StoreHub.tsx");
    assert.ok(!hub.includes("<ActivityCarousel"), "the activity strip must not sit mid-page in the hub");
    const homePage = read("app/store/page.tsx");
    assert.ok(homePage.includes("headerStrip={<ActivityCarousel />}"), "home must attach the live activity strip to the header");
    const shellForStrip = read("components/StoreShell.tsx");
    assert.ok(shellForStrip.includes("headerStrip?: ReactNode"), "the shell must accept a header strip");
    assert.ok(shellForStrip.includes("{headerStrip}"), "the shell must render the strip inside the header");
    const carousel = read("components/ActivityCarousel.tsx");
    assert.ok(carousel.includes("/api/store/activity"), "the strip must read the live activity feed");
    assert.ok(carousel.includes("<ActivityModal"), "tapping activity must open the modal viewer");
    assert.ok(carousel.includes("Live activity"), "the strip must be labelled as live activity");
    // The strip is a thin marquee ticker, not a card carousel: one
    // nowrap line sliding seamlessly under the header, pausing on
    // hover/touch, on the fixed dark ticker surface.
    assert.ok(carousel.includes("activity-ticker-track"), "the strip must scroll as a marquee track");
    assert.ok(carousel.includes("whitespace-nowrap"), "ticker entries must never wrap or stack");
    assert.ok(carousel.includes("w-max"), "the track must size to its content for the -50% loop");
    assert.ok(carousel.includes("aria-hidden={copy === 1"), "the duplicated loop copy must be hidden from AT");
    assert.ok(carousel.includes("bg-secondary") && carousel.includes("bg-ok"), "the strip must theme via tokens (secondary surface + ok live dot), not a fixed dark band");
    assert.ok(carousel.includes("bought") && carousel.includes("for"), "entries read buyer bought PRODUCT for PRICE");
    assert.ok(!carousel.includes("snap-x") && !carousel.includes("View all"), "the card carousel chrome must be gone");
    const globals = read("app/globals.css");
    assert.ok(globals.includes("@keyframes activity-ticker-scroll"), "the marquee keyframes must exist");
    assert.ok(globals.includes("translateX(-50%)"), "the loop must slide exactly one list copy");
    // The scroll must never wedge: touch pause releases on
    // pointercancel (a scroll starting on the strip cancels the
    // pointer), and no focus-within / reduced-motion rule may freeze
    // the loop permanently.
    assert.ok(carousel.includes("onPointerCancel"), "touch pause must release on pointercancel");
    assert.ok(globals.includes(".activity-ticker:hover"), "mouse hover must pause the ticker");
    assert.ok(!globals.includes(".activity-ticker:focus-within"), "focus must not wedge the ticker paused");
    assert.ok(!globals.includes(".activity-ticker-track { animation: none; }"), "nothing may freeze the ticker outright");
    assert.ok(shellForStrip.includes("px-4 pb-3 pt-3 sm:px-6"), "header padding must live on the brand row so the strip bleeds full-width");
    const activityModal = read("components/ActivityModal.tsx");
    assert.ok(activityModal.includes("<Modal"), "activity viewing must be a modal");
    assert.ok(activityModal.includes("Today's activity"), "the activity modal must be titled");
    const activityRoute = read("app/api/store/activity/route.ts");
    assert.ok(activityRoute.includes("productId: Number(r.product_id"), "activity rows must carry their product for deep links");

    const shell = read("components/StoreShell.tsx");
    assert.ok(shell.includes("<CartModal"), "the header cart must open the cart modal");
    assert.ok(shell.includes("setCartOpen(true)"), "the cart button must open the modal");
    assert.ok(!shell.includes('href="/store/cart"'), "the header cart must not navigate to a cart page");
    const cartModal = read("components/CartModal.tsx");
    assert.ok(cartModal.includes('variant="modal"'), "the cart modal must render the modal cart panel");
    const cartPanel = read("components/CartPanel.tsx");
    assert.ok(cartPanel.includes("useStoreAuth"), "the cart panel must keep the members-only checkout guard");

    const bell = read("components/NotificationBell.tsx");
    assert.ok(bell.includes("<Modal"), "notifications must open in a modal");
    assert.ok(!bell.includes("/store/notifications"), "the bell must not link to a notifications page");
    assert.ok(!bell.includes("View all"), "the bell modal replaces the view-all page link");
  });

  it("order tracking is the Uiverse vertical stepper on theme tokens", () => {
    const progress = read("components/OrderProgress.tsx");
    // Attribution for the adapted design must stay at the top of the file.
    assert.ok(progress.includes("From Uiverse.io by PriyanshuGupta28"), "the Uiverse credit must be kept");
    assert.ok(progress.includes("orange-newt-23"), "the credit must link the source element");
    // The stepper's anatomy: numbered/check circles on a joining line,
    // with the source's Completed / In Progress / Pending status pills.
    assert.ok(progress.includes("M12.736 3.97"), "completed steps must carry the check mark");
    assert.ok(progress.includes('"Completed"'), "completed steps must show the Completed pill");
    assert.ok(progress.includes('"In Progress"'), "the active step must show the In Progress pill");
    assert.ok(progress.includes('"Pending"'), "pending steps must show the Pending pill");
    assert.ok(progress.includes("left-[19px]"), "steps must be joined by the vertical line");
    // Restyled on theme tokens, never the source's fixed white/slate.
    assert.ok(!progress.includes("#0f172a") && !progress.includes("#e2e8f0"), "the stepper must not hard-paint the source colours");
    assert.ok(progress.includes("bg-foreground text-background"), "completed circles must resolve through theme tokens");
    // Real state only: no wizard controls pretending to move an order.
    assert.ok(!progress.includes("stepper-button") && !progress.includes(">Previous<"), "tracking must not fake Previous/Next controls");
    const page = read("components/OrderPageClient.tsx");
    assert.ok(page.includes("createdAt={order.createdAt}"), "the page must hand the stepper the order's real timestamps");
    assert.ok(page.includes("updatedAt={order.updatedAt}"), "the current step's time must come from the order record");
  });

  it("profile uses one padding source and its tabs always fit", () => {
    const profile = read("components/ProfileClient.tsx");
    // StoreShell's <main> already pads the page; sections padding again
    // doubled the inset and left cards narrower than the frame.
    assert.ok(!profile.includes('className="mb-8 px-4"'), "sections must not double-pad (mb-8)");
    assert.ok(!profile.includes('className="mb-5 px-4"'), "sections must not double-pad (mb-5)");
    // Equal-share tabs: three wide-tracked labels in a nowrap row overflow
    // phones and let the WebView pan, shifting every card sideways.
    assert.ok(profile.includes("flex-1 px-2 py-2 text-center"), "profile tabs must share the row equally");
    assert.ok(!profile.includes("shrink-0 px-4 py-2"), "the old overflowing tab sizing must be gone");
    assert.ok(profile.includes('className="switch shrink-0"'), "the notifications switch must never be pushed out");
  });

  it("game selection is image-led and the profile gains an account menu", () => {
    const hub = read("components/StoreHub.tsx");
    assert.ok(hub.includes("Your games"), "the game picker needs its section title");
    assert.ok(hub.includes("coverPanels={GAME_COVER_PANELS.cpm2}"), "CPM 2 tile must wear the collage of its options' covers");
    assert.ok(hub.includes("coverPanels={GAME_COVER_PANELS.cpm1}"), "CPM 1 tile must wear the collage of its options' covers");
    // Support sits in the same picker as a leaf tile — one cover of its own,
    // not the leftover icon tile.
    assert.ok(hub.includes("coverPanels={SUPPORT_COVER_PANELS}"), "the Support tile must wear its own cover image");
    const coversCfg = read("lib/store/covers.ts");
    assert.ok(coversCfg.includes('["/covers/support.jpg"]'), "the Support cover asset must be wired in covers.ts");
    assert.ok(hub.includes("aspect-[16/9]"), "game tiles must be image cards, not icon buttons");
    assert.ok(!hub.includes("Locked"), "our games are not locked — no borrowed locked state");

    const profile = read("components/ProfileClient.tsx");
    assert.ok(profile.includes("Personal information"), "the edit card must read as personal information");
    assert.ok(profile.includes("Digital wallet"), "the account menu must link the wallet");
    assert.ok(profile.includes('href: "/store/wallet"'), "wallet row must target the wallet page");
    assert.ok(profile.includes('href: "/store/orders"'), "orders row must target the orders page");
    assert.ok(profile.includes('href: "/store/wishlist"'), "wishlist row must target the wishlist page");
    assert.ok(profile.includes('href: "/store/support"'), "support row must target support");
    assert.ok(profile.includes("Legal policies"), "the legal shortcut row must exist");
    assert.ok(profile.includes('setOpenPolicy("terms")'), "legal shortcuts must open the policy modal");
    assert.ok(!profile.includes("Delete account"), "no delete-account action without a backend");
  });

  it("product cards price stars with the Telegram star icon, never bracketed text", () => {
    // The product page and checkout render StarIcon + number; the card
    // surfaces drifted to a plain "(N stars)" text suffix with no icon.
    // All card price lines must use the icon like the rest of the app.
    for (const rel of ["components/GameSectionList.tsx", "components/CategoryProductsClient.tsx", "components/StoreHub.tsx"]) {
      const src = read(rel);
      assert.ok(src.includes("<StarIcon"), `${rel} must render the Telegram star icon next to star prices`);
      assert.ok(!src.includes("stars)`") && !src.includes("stars)"), `${rel} must not render bracketed star text`);
    }
    const productPage = read("components/ProductPageClient.tsx");
    assert.ok(productPage.includes("<StarIcon"), "the product page keeps its star icon (the reference treatment)");
  });

  it("promotion create/edit previews the posted card from the live form", () => {
    // The form preview used to render only while a transient upload state
    // survived; attaching an image cleared it and the preview vanished.
    // The preview must come from the form itself, via the one component
    // the posted promotion also renders with.
    const preview = read("components/PromotionPreview.tsx");
    assert.ok(preview.includes("promotion-card"), "the preview must be the real promotion card");
    const admin = read("app/store/admin/page.tsx");
    assert.ok(admin.includes("<PromotionPreview"), "the catalogue promotion form must preview live");
    assert.ok(!admin.includes("{promotionConverterResult &&"), "the preview must not be gated on the transient upload result");
    const promotionsPage = read("app/store/admin/promotions/page.tsx");
    assert.ok(promotionsPage.includes("<PromotionPreview"), "the promotions page must preview live");
  });

  it("promotions carry a start/end window in both admin surfaces", () => {
    const admin = read("app/store/admin/page.tsx");
    assert.ok(admin.includes('label="Ends (optional)"'), "catalogue promotion form must collect an end time");
    assert.ok(admin.includes("fromLocalInputValue(v.startDate)"), "catalogue promotion form must save the window as ISO");
    const promotionsPage = read("app/store/admin/promotions/page.tsx");
    assert.ok(promotionsPage.includes('type="datetime-local"'), "promotions page must collect start/end times");
    assert.ok(promotionsPage.includes("fromLocalInputValue(values.startDate)"), "promotions page must save the window as ISO");
    const route = read("app/api/store/admin/promotions/route.ts");
    assert.ok(route.includes("bad_schedule"), "the API must reject a window that ends before it starts");
  });

  it("product discounts can be time-boxed and expire everywhere", () => {
    const schema = read("lib/store-schema.ts");
    assert.ok(schema.includes("discount_expires_at"), "products need a discount expiry column");
    const db = read("lib/store-db.ts");
    assert.ok(db.includes("ADD COLUMN discount_expires_at"), "existing databases need the migration");
    const products = read("lib/store/products.ts");
    assert.ok(products.includes('set("discount_percent", input.discountPercent)'), "discount edits must persist (they were silently dropped)");
    assert.ok(products.includes('set("discount_expires_at", input.discountExpiresAt)'), "discount expiry edits must persist");
    assert.ok(products.includes("discountLive"), "product reads must normalise an expired discount away");
    const cart = read("lib/store/cart.ts");
    assert.ok(cart.includes("discount_expires_at"), "the cart must honour the same expiry");
    const pricing = read("lib/store/pricing.ts");
    assert.ok(pricing.includes("liveDiscountPercent"), "price math must read the live (unexpired) percent");
    const admin = read("app/store/admin/page.tsx");
    assert.ok(admin.includes('label="Discount ends (optional)"'), "the product form must collect the discount end time");
  });

  it("game and section covers are collages of their options' own images", () => {
    const covers = read("lib/store/covers.ts");
    // CPM1 has 3 options inside it, CPM2 has 2 — the home tiles carry
    // exactly that many panels, each panel being an option's own cover.
    assert.ok(covers.includes("GAME_COVER_PANELS"), "home game tiles must compose their covers from the options inside");
    for (const asset of ["cpm1-accounts-hd-logo", "cpm1-accounts-anime", "cpm1-accounts-full-50m-30k", "cpm1-accounts-full-50m-500k"]) {
      assert.ok(covers.includes(`/covers/${asset}.jpg`), `${asset} cover must be wired`);
    }
    for (const asset of ["cpm1-cars", "cpm1-services", "cpm2-cars", "cpm2-accounts-full-50m-20-24k"]) {
      assert.ok(covers.includes(`/covers/${asset}.jpg`), `${asset} cover must be wired`);
    }
    // CPM2 accounts sell one spec: full account, 50M + 20-24K coins.
    assert.ok(covers.includes('slug: "full-50m-20-24k"'), "the CPM2 account spec tile must exist");
    assert.ok(covers.includes("50M + 20–24K Coins"), "the CPM2 account spec must be labelled");
    // The four CPM1 account types, as named by the owner.
    for (const slug of ["hd-logo", "anime", "full-50m-30k", "full-50m-500k"]) {
      assert.ok(covers.includes(`slug: "${slug}"`), `account type ${slug} must exist`);
    }
    assert.ok(covers.includes("50M + 500K Coins"), "the 500K full account must be labelled");

    const hubShell = read("components/GameHubShell.tsx");
    assert.ok(hubShell.includes("SECTION_COVERS[game][s.slug]"), "hub section tiles must wear their covers");
    assert.ok(hubShell.includes("<CoverArt"), "hub tiles must compose collages, not bake them");

    const sectionList = read("components/GameSectionList.tsx");
    assert.ok(sectionList.includes("ACCOUNT_OPTIONS_BY_GAME[game]"), "accounts sections must offer their game's account-type tiles");
    assert.ok(sectionList.includes("productMatchesAccountType"), "account-type tiles must filter the listing");
    assert.ok(sectionList.includes("?type="), "account-type tiles must link through the type filter");

    // Every cutout on a tile is the same size: collages flatten to their
    // leaf images in one uniform grid. The old composition nested a 2x2
    // mini-grid inside one flex panel — quarter-size cutouts beside
    // full-size ones, and a one-image panel rendered mostly blank.
    const coverArt = read("components/CoverArt.tsx");
    assert.ok(coverArt.includes("panels.flatMap"), "collages must flatten panels to leaf images");
    assert.ok(coverArt.includes("gridTemplateColumns"), "cutouts must lay out in one even grid");
    assert.ok(coverArt.includes("gridTemplateRows"), "cutout rows must be even too");
    assert.ok(!coverArt.includes("grid-cols-2 grid-rows-2"), "no nested mini-grid inside a panel");
  });

  it("orders page adopts the grouped purchase-history shape in our style", () => {
    const orders = read("components/OrdersClient.tsx");
    assert.ok(orders.includes("Your purchases."), "orders need the summary panel title");
    assert.ok(orders.includes("color-mix(in srgb, var(--primary)"), "the panel tint must come from the active theme, not a fixed navy");
    assert.ok(orders.includes("Purchase history"), "the history section title must stay");
    assert.ok(orders.includes("divide-y divide-border"), "history rows must live in one grouped card, not separate cards");
    assert.ok(orders.includes("paymentLabel(order.paymentMethod)"), "rows must name the payment method in the meta line");
    assert.ok(orders.includes("{orders.length} shown"), "the count pill must stay");
    assert.ok(!orders.includes("uppercase tracking-[0.16em]"), "no eyebrow headings on the orders page");
    assert.ok(orders.includes("/store/profile/legal/terms"), "footer must link the terms");
    assert.ok(orders.includes("/store/support"), "footer must link support");
  });
});
