/**
 * VANTA GARAGE — admin product manager (Telegram Mini App).
 * /store/admin
 *
 * Owner-only: gated by STORE_ADMIN_TELEGRAM_ID env var + Telegram initData.
 * Create / edit products from the CPM2 catalog, set pricing, category,
 * stock, exclusivity, and publish state.
 */

"use client";

export const dynamic = "force-dynamic";

import { useEffect, useState, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { carByCode, type CarEntry } from "@/lib/car-catalog";
import { coinToRand } from "@/lib/pricing";
import { COIN_COSTS as COIN_COSTS_MAP } from "@/lib/coin-costs";
import { vantaApi, formatPrice, type VantaProduct, type VantaCategory, type VantaPromotion } from "@/lib/store/client";
import { promotionLive, type ProductAnnouncement, type PromotionDetails } from "@/lib/store/announcement-format";
import { clientInitData } from "@/lib/client-initdata";
import { StoreShell } from "@/components/StoreShell";
import { PageHeading } from "@/components/PageHeading";
import { Button } from "@/components/ui/Button";
import { confirmAction } from "@/components/ui/ConfirmDialog";
import { Field, TextInput } from "@/components/ui/Field";
import { Toast } from "@/components/ui/Toast";
import { HoldButton } from "@/components/ui/HoldButton";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toaster";
import { Uploader } from "@/components/ui/Uploader";
import { StagedProgress } from "@/components/ui/StagedProgress";
import { PromotionPreview } from "@/components/PromotionPreview";
import {
  toLocalInputValue,
  fromLocalInputValue,
  formatScheduleDate,
  scheduleState,
} from "@/lib/store/datetime";
import { AdminSkeleton } from "@/components/skeleton";
import { PlusCircleIcon, MinusCircleIcon } from "@/components/ui/icons";
import {
  validateProductForm,
  validateCategoryForm,
  validatePromotionForm,
  type ProductFormInput,
  type CategoryFormInput,
  type PromotionFormInput,
} from "@/lib/store/validation";
import {
  filterAndSortCatalogue,
  productImageFrameClass,
  type GameFilter,
} from "@/lib/store/catalogue.ts";

type Game = "cpm1" | "cpm2";

const GAME_OPTIONS: Array<{ value: Game; label: string }> = [
  { value: "cpm2", label: "CPM 2" },
  { value: "cpm1", label: "CPM 1" },
];

/** Only the pill's hue is configurable; material and shine are fixed in CSS. */
const PILL_HUES = [
  { label: "Gold", value: "#d4af4f" },
  { label: "Rose", value: "#b76e79" },
  { label: "Copper", value: "#b87333" },
  { label: "Silver", value: "#b8b8c0" },
  { label: "Emerald", value: "#2f9e6e" },
  { label: "Sapphire", value: "#3a6fd8" },
];

function GamePicker({
  value,
  onChange,
  id,
}: {
  value: Game;
  onChange: (game: Game) => void;
  id: string;
}) {
  return (
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value as Game)}
      className="w-full border border-input bg-background px-3 py-2 rounded-md text-sm text-foreground"
    >
      {GAME_OPTIONS.map((g) => (
        <option key={g.value} value={g.value}>
          {g.label}
        </option>
      ))}
    </select>
  );
}

type ProductForm = {
  game: Game;
  cpm2CarCode: string;
  imageUrl: string;
  name: string;
  description: string;
  basePriceCents: string;
  discountPercent: string;
  discountExpiresAt: string;
  /** Announcement-only wording for the discount. Not saved on the product. */
  discountMessage: string;
  currency: string;
  stockQuantity: string;
  airSuspension: boolean;
  unlockedBodykits: boolean;
  hdLogo: boolean;
  isFeatured: boolean;
  isNew: boolean;
  isPublished: boolean;
  categoryId: string;
};

const EMPTY_FORM: ProductForm = {
  game: "cpm2",
  cpm2CarCode: "",
  imageUrl: "",
  name: "",
  description: "",
  basePriceCents: "",
  discountPercent: "0",
  discountExpiresAt: "",
  discountMessage: "",
  currency: "ZAR",
  stockQuantity: "1",
  airSuspension: false,
  unlockedBodykits: false,
  hdLogo: false,
  isFeatured: false,
  isNew: false,
  isPublished: true,
  categoryId: "",
};

type CategoryForm = {
  game: Game;
  name: string;
  slug: string;
  description: string;
  sortOrder: string;
  imageUrl: string;
};

const EMPTY_CATEGORY_FORM: CategoryForm = {
  game: "cpm2",
  name: "",
  slug: "",
  description: "",
  sortOrder: "0",
  imageUrl: "",
};

type PromotionForm = {
  game: Game;
  productId: string;
  pillColor: string;
  title: string;
  subtitle: string;
  description: string;
  discountPercent: string;
  discountCode: string;
  ctaText: string;
  ctaLink: string;
  backgroundColor: string;
  accentColor: string;
  imageUrl: string;
  isActive: boolean;
  startDate: string;
  endDate: string;
  sortOrder: string;
};

type AnnouncementSummary = {
  sentTo: number;
  imageAttached: boolean;
  telegram: { photo: number; textFallback: number; text: number; failed: number; notReached: number };
  newsletter: boolean | null;
};

/**
 * Send a customer announcement and report what actually happened. The server
 * refuses marketing notices without an image, and reports Telegram and newsletter
 * results separately, so a failure is shown instead of dropped silently.
 */
async function sendAnnouncement(payload: {
  type: string;
  imageUrl?: string;
  /** Product announcements: the server builds each channel's text from this. */
  product?: ProductAnnouncement;
  title?: string;
  message?: string;
}): Promise<{ ok: boolean; text: string }> {
  try {
    const res = await fetch("/api/store/admin/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as Partial<AnnouncementSummary> & {
      error?: { message?: string };
    };
    if (!res.ok || !data.telegram) {
      return { ok: false, text: data.error?.message ?? "The server did not accept the announcement." };
    }
    const tg = data.telegram;
    const parts = [
      `Telegram: ${tg.photo} with image${tg.textFallback ? `, ${tg.textFallback} as image link` : ""}${tg.failed ? `, ${tg.failed} failed` : ""}${tg.notReached ? `, ${tg.notReached} NOT reached (per-request time limit)` : ""}`,
      data.newsletter === true
        ? "newsletter: posted with image"
        : data.newsletter === false
          ? "newsletter: NOT posted (check the WhatsApp bot)"
          : "",
    ].filter(Boolean);
    return {
      ok: data.newsletter !== false && tg.failed === 0 && tg.notReached === 0,
      text: parts.join(" · "),
    };
  } catch (err) {
    return { ok: false, text: err instanceof Error ? err.message : "Network error while announcing." };
  }
}

/** Feature labels for an announcement, from the ticked product options. */
function announcementOptions(flags: { airSuspension?: boolean; unlockedBodykits?: boolean; hdLogo?: boolean }): string[] {
  return [
    flags.airSuspension ? "Air suspension" : null,
    flags.unlockedBodykits ? "Unlocked bodykits" : null,
    flags.hdLogo ? "HD logo" : null,
  ].filter((o): o is string => o !== null);
}

/** Promotion details for the store's live-window rule, from a form or a saved promotion. */
function promotionDetails(src: {
  title: string;
  discountCode?: string;
  discountPercent: number;
  isActive: boolean;
  startDate?: string | null;
  endDate?: string | null;
}): PromotionDetails {
  return {
    title: src.title,
    code: src.discountCode ?? "",
    percent: src.discountPercent,
    isActive: src.isActive,
    startsAt: src.startDate ?? null,
    endsAt: src.endDate ?? null,
  };
}

/** Announcement payload for a promotion on a product. The store stacks the promotion on the product's own price. */
function promotionAnnouncement(
  promo: Parameters<typeof promotionDetails>[0],
  product: VantaProduct,
): ProductAnnouncement {
  return {
    kind: "promotion",
    id: product.id,
    name: product.name,
    currency: product.currency,
    basePriceCents: product.basePriceCents,
    discountPercent: product.discountPercent,
    discountMessage: "",
    discountEndsAt: null,
    isSale: product.isSale,
    isPublished: product.isPublished,
    options: announcementOptions(product),
    promotion: promotionDetails(promo),
  };
}

const EMPTY_PROMOTION_FORM: PromotionForm = {
  game: "cpm2",
  productId: "",
  pillColor: "#d4af4f",
  title: "",
  subtitle: "",
  description: "",
  discountPercent: "0",
  discountCode: "",
  ctaText: "Shop now",
  ctaLink: "/store",
  backgroundColor: "#1c1c1f",
  accentColor: "#d4af4f",
  imageUrl: "",
  isActive: true,
  startDate: "",
  endDate: "",
  sortOrder: "0",
};

/** Staged-progress step labels for the image pipelines below. */
const PRODUCT_IMAGE_STEPS = [{ label: "Optimizing image" }, { label: "Uploading image" }, { label: "Attaching to product" }];
const PICK_IMAGE_STEPS = [{ label: "Optimizing image" }, { label: "Preparing preview" }];

/** Buttons laid over a product picture: one equal-width row that never wraps.
 *  Plain buttons, not <Button>, because Button's size padding and text size
 *  can't be overridden (cn only joins classes). */
const OVERLAY_BUTTON =
  "min-w-0 flex-1 h-8 rounded-md border border-input bg-background/90 px-1 text-[11px] font-medium whitespace-nowrap cursor-pointer hover:bg-muted";
const OVERLAY_DELETE =
  "min-w-0 flex-1 h-8 rounded-md border border-destructive bg-destructive px-1 text-[11px] font-bold whitespace-nowrap cursor-pointer text-destructive-foreground hover:bg-destructive/90";

export default function AdminPage() {
  const router = useRouter();
  const [products, setProducts] = useState<VantaProduct[]>([]);
  const [mountedAt] = useState(() => Date.now());
  const [categories, setCategories] = useState<VantaCategory[]>([]);
  const [promotions, setPromotions] = useState<VantaPromotion[]>([]);
  // Admin works one card at a time instead of a long scroll: a section menu
  // opens a single card full-width. null = menu.
  const [adminView, setAdminView] = useState<"categories" | "promotions" | "catalogue" | null>(null);

  // Force kick: non-admin/owner users are redirected to the store home
  useEffect(() => {
    const checkAdmin = async () => {
      const initData = clientInitData();
      const headers: HeadersInit = {};
      if (initData) headers["X-Telegram-Init-Data"] = initData;
      try {
        const r = await fetch("/api/store/admin/is-admin", {
          cache: "no-store",
          headers,
        });
        if (!r.ok) {
          router.push("/store");
          return;
        }
        const data = await r.json();
        if (!data?.isAdmin && !data?.isOwner) router.push("/store");
      } catch {
        router.push("/store");
      }
    };
    checkAdmin();
  }, [router]);

  const [form, setForm] = useState<ProductForm>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [inlineEditingId, setInlineEditingId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [msg, setMsg] = useState<string | null>(null);
    const toast = useToast();
    // Form validation errors (field-level)
    const [productErrors, setProductErrors] = useState<Record<string, string>>({});
    const [categoryErrors, setCategoryErrors] = useState<Record<string, string>>({});
    const [promotionErrors, setPromotionErrors] = useState<Record<string, string>>({});
  // Category management state
    const [showCategoryForm, setShowCategoryForm] = useState(false);
    const [categoryForm, setCategoryForm] = useState<CategoryForm>(EMPTY_CATEGORY_FORM);
    const [categorySaving, setCategorySaving] = useState(false);
    const [editingCategoryId, setEditingCategoryId] = useState<number | null>(null);
  // Promotion management state
  const [showPromotionForm, setShowPromotionForm] = useState(false);
  const [editingPromotionId, setEditingPromotionId] = useState<number | null>(null);
  const [promotionForm, setPromotionForm] = useState<PromotionForm>(EMPTY_PROMOTION_FORM);
  const [promotionSaving, setPromotionSaving] = useState(false);
  // Staged progress for the three form saves (save -> notify -> refresh).
  // Steps are snapshotted at submit so a form reset mid-flight can't
  // relabel the running phase. Null = idle.
  const [productSaveProgress, setProductSaveProgress] = useState<{ step: number; steps: { label: string }[] } | null>(null);
  const [categorySaveProgress, setCategorySaveProgress] = useState<{ step: number; steps: { label: string }[] } | null>(null);
  const [promotionSaveProgress, setPromotionSaveProgress] = useState<{ step: number; steps: { label: string }[] } | null>(null);
  // Catalogue browsing: game separation, search, category and explicit sort.
  // The admin has hundreds of listings; a flat unordered list is unusable.
  const [catalogueGame, setCatalogueGame] = useState<GameFilter>("all");
  // Entering the catalogue asks WHICH game first — no product list renders
  // until the admin picks CPM 1, CPM 2 or both. `null` = not chosen yet.
  const [catalogueGamePicked, setCatalogueGamePicked] = useState(false);
  const [catalogueSearch, setCatalogueSearch] = useState("");
  const [catalogueCategory, setCatalogueCategory] = useState("");
  const [catalogueSort, setCatalogueSort] = useState("newest");
  // Car search state for the searchable catalog picker
  const [carQuery, setCarQuery] = useState("");
  const [carOpen, setCarOpen] = useState(false);
  const [pickedCar, setPickedCar] = useState<CarEntry | null>(null);
  const [cars, setCars] = useState<CarEntry[]>([]);
  const [productConverterFile, setProductConverterFile] = useState<File | null>(null);
  const [productConverterResult, setProductConverterResult] = useState<string | null>(null);
  const [productConverterError, setProductConverterError] = useState<string | null>(null);
  const [productConverterUploading, setProductConverterUploading] = useState(false);
  const [promotionConverterFile, setPromotionConverterFile] = useState<File | null>(null);
  const [promotionConverterError, setPromotionConverterError] = useState<string | null>(null);
  const [categoryConverterFile, setCategoryConverterFile] = useState<File | null>(null);
  const [categoryConverterResult, setCategoryConverterResult] = useState<string | null>(null);
  const [categoryConverterError, setCategoryConverterError] = useState<string | null>(null);
  const [categoryConverterUploading, setCategoryConverterUploading] = useState(false);
  // Staged progress for the three image pickers + the category save
  // (which uploads mid-save). Null = idle; `failed` pins the panel on
  // the step that broke until the next pick.
  const [productImageProgress, setProductImageProgress] = useState<{ step: number; failed?: boolean } | null>(null);
  const [categoryImageProgress, setCategoryImageProgress] = useState<{ step: number; failed?: boolean } | null>(null);
  const [promotionImageProgress, setPromotionImageProgress] = useState<{ step: number; failed?: boolean } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const promoFileInputRef = useRef<HTMLInputElement>(null);
  const categoryFileInputRef = useRef<HTMLInputElement>(null);
  // Toggle for the add/edit product form (behind a button, not always open)
  const [showProductForm, setShowProductForm] = useState(false);
  /** A normal permanent delete was refused because orders are attached. Drives the hold modal. */
  const [orderRefusal, setOrderRefusal] = useState<{ product: VantaProduct; orderCount: number } | null>(null);
  const [refusalOpen, setRefusalOpen] = useState(false);
  /** The forced delete is in flight: the hold is disabled and the dialog cannot be dismissed. */
  const [forcing, setForcing] = useState(false);
  const [forceError, setForceError] = useState<string | null>(null);
  // Synchronous guard: state can lag a render, a ref cannot.
  const forcingRef = useRef(false);


  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, cRes, promoRes, carsRes] = await Promise.all([
        vantaApi.adminProducts(),
        vantaApi.categories(),
        vantaApi.promotions(),
        fetch("/api/store/cars").then((r) => r.json()),
      ]);
      setProducts(pRes.products);
      setCategories(cRes.categories);
      setPromotions(Array.isArray(promoRes.promotions) ? promoRes.promotions : []);
      if (carsRes && Array.isArray(carsRes.cars)) {
        setCars(carsRes.cars);
      }
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Couldn't load products, categories, or promotions."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => { load(); }, 0);
    return () => clearTimeout(t);
  }, [load]);

  const handleChange = (k: keyof ProductForm, v: string | boolean) => {
    setForm((f) => ({ ...f, [k]: v }));
  };

  /** +/- stepper for the stock field. Creating clamps at 1; editing allows 0. */
  const stepStock = (dir: number) => {
    const min = editingId === null ? 1 : 0;
    setForm((f) => {
      const cur = parseInt(f.stockQuantity, 10);
      const base = Number.isFinite(cur) ? cur : editingId === null ? 1 : 0;
      return { ...f, stockQuantity: String(Math.max(min, base + dir)) };
    });
  };

  const pickCar = (car: CarEntry) => {
    const coinCost = COIN_COSTS_MAP[car.code];
    const autoPrice = coinCost !== undefined ? String(coinToRand(coinCost)) : "";
    setForm((f) => ({ ...f, cpm2CarCode: String(car.code), name: car.name, basePriceCents: autoPrice }));
    setPickedCar(car);
    setCarQuery("");
    setCarOpen(false);
    setError(null);
  };

  const clearPickedCar = () => {
    setPickedCar(null);
    setForm((f) => ({ ...f, cpm2CarCode: "", name: "" }));
  };

  const convertFileToDataUrl = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error("Failed to read image file"));
      reader.readAsDataURL(file);
    });
  };

  // Downscale + re-encode large images (phone camera photos are 10MB+) to a
  // small JPEG before upload. Server request bodies are capped (10MB local,
  // ~4.5MB on Vercel serverless), so raw camera files get rejected with a
  // generic 500 — compressing here avoids that entirely.
  const compressImageForUpload = async (file: File, maxDim = 1600, quality = 0.85): Promise<File> => {
    if (typeof createImageBitmap !== "function") return file;
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      const w = Math.round(bitmap.width * scale);
      const h = Math.round(bitmap.height * scale);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return file;
      ctx.drawImage(bitmap, 0, 0, w, h);
      bitmap.close();
      const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (!blob || blob.size >= file.size) return file;
      const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
      return new File([blob], name, { type: "image/jpeg" });
    } catch {
      // Undecodable format (e.g. HEIC outside Safari) — send the original
      return file;
    }
  };

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setPickedCar(null);
    setEditingId(null);
    setInlineEditingId(null);
    setError(null);
    setMsg(null);
    setProductConverterFile(null);
    setProductConverterResult(null);
    setProductConverterError(null);
  };

    const openProductForm = () => {
    resetForm();
    setShowProductForm(true);
  };

  // The form renders above the catalogue list; without this, tapping Edit
  // on a row far down the page opened the form off-screen and looked like
  // nothing happened. Bring it to the admin.
  const productFormRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (showProductForm) {
      productFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [showProductForm, editingId]);

  const resetCategoryForm = () => {
      setCategoryForm(EMPTY_CATEGORY_FORM);
      setShowCategoryForm(false);
      setEditingCategoryId(null);
      setCategoryConverterFile(null);
      setCategoryConverterResult(null);
      setCategoryConverterError(null);
      setCategoryConverterUploading(false);
    };

    const selectProduct = async (p: VantaProduct) => {
      setForm({
        game: p.game ?? "cpm2",
        cpm2CarCode: String(p.cpm2CarCode ?? ""),
        imageUrl: p.imageUrl ?? "",
        name: p.name,
        description: p.description,
        basePriceCents: String(p.basePriceCents / 100),
        discountPercent: String(p.discountPercent ?? 0),
        discountExpiresAt: toLocalInputValue(p.discountExpiresAt),
        discountMessage: "",
        currency: p.currency,
        stockQuantity: String(p.stockQuantity),
        airSuspension: p.airSuspension,
        unlockedBodykits: p.unlockedBodykits,
        hdLogo: false,
        isFeatured: p.isFeatured,
        isNew: p.isNew,
        isPublished: p.isPublished,
        categoryId: String(p.categoryId ?? ""),
      });

      setEditingId(p.id);
      setMsg(null);
      // A previous create/upload session must not leak its preview into
      // this edit — the form below shows THIS product's current image.
      setProductConverterFile(null);
      setProductConverterResult(null);
      setProductConverterError(null);

      // Load existing media for the product so the image isn't lost on edit
      try {
        const { media } = await vantaApi.media(p.id);
        if (media.length > 0) {
          setForm((f) => ({ ...f, imageUrl: media[0].publicUrl }));
        }
      } catch {
        // Media fetch is non-fatal — user can re-upload if needed
      }
    };

    const handleSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setSaving(true);
      setError(null);
      setProductErrors({});
      // Client-side validation (strict input validation)
      const validated = validateProductForm(form);
      if (!validated.ok) {
        setProductErrors(validated.errors);
        toast.error(
          "Fix the following:",
          Object.values(validated.errors).join(". ")
        );
        setSaving(false);
        return;
      }
      // Catalog guard (mirrors the server-side check): a typed/hand-edited code
      // that isn't a real CPM2 catalog car never reaches the API. CPM2 only —
      // a CPM1 product's code belongs to the CPM1 catalog, not this one.
      if (form.game === "cpm2" && form.cpm2CarCode && !carByCode(Number(form.cpm2CarCode), "cpm2")) {
        toast.error("Invalid car code.", "Pick a car from the catalog search.");
        setSaving(false);
        return;
      }
      const v = validated.data;
      // Stock guard: creating must be >= 1, editing can be 0
      if (!editingId && (!v.stockQuantity || parseInt(v.stockQuantity, 10) < 1)) {
        toast.error("Stock must be at least 1 when creating a product.");
        setSaving(false);
        return;
      }
      setProductSaveProgress({
        step: 0,
        steps: editingId
          ? [{ label: "Saving product" }, { label: "Refreshing catalogue" }]
          : [{ label: "Saving product" }, { label: "Notifying customers" }, { label: "Refreshing catalogue" }],
      });
      try {
        const body = {
          game: v.game,
          // The code column is CPM2's catalog identity; never send a CPM1
          // product's own-game code through the CPM2 validation path.
          cpm2CarCode: v.game === "cpm2" && v.cpm2CarCode ? Number(v.cpm2CarCode) : undefined,
          imageUrl: v.imageUrl || undefined,
          name: v.name,
          description: v.description || undefined,
          basePriceCents: Math.round(parseFloat(v.basePriceCents) * 100), // Rands → cents
          currency: v.currency,
          stockQuantity: v.stockQuantity ? parseInt(v.stockQuantity, 10) : 0,
          airSuspension: form.airSuspension,
          unlockedBodykits: form.unlockedBodykits,
          hdLogo: form.hdLogo,
          isFeatured: form.isFeatured,
          discountPercent: v.discountPercent ? parseInt(v.discountPercent, 10) : 0,
          // Empty field = no expiry (explicit null clears one set earlier).
          discountExpiresAt: fromLocalInputValue(form.discountExpiresAt),
          isPublished: form.isPublished,
          categoryId: v.categoryId ? Number(v.categoryId) : undefined,
        };
        const before = editingId ? products.find((p) => p.id === editingId) : undefined;
        const wasDiscounted = (before?.discountPercent ?? 0) > 0 || Boolean(before?.isSale);
        // A discount whose end date has passed is over: the store shows full price, so it is not a sale.
        const discountEnded = Boolean(body.discountExpiresAt) && Date.parse(String(body.discountExpiresAt)) <= Date.now();
        const nowDiscounted = !discountEnded && body.discountPercent > 0;
        const deepened = body.discountPercent > (before?.discountPercent ?? 0);
        // A price drop is a marketing event: it goes to the in-app bell, Telegram
        // and the newsletter, but only when the product newly goes on sale or the
        // discount deepens, never on unrelated edits.
        const priceDrop = Boolean(editingId) && body.isPublished && nowDiscounted && (!wasDiscounted || deepened);
        // Saving never needs a photo (drafts and bulk stock entry are fine). An
        // announcement does: without an image it is skipped, and the admin is told.
        const canAnnounce = Boolean(body.imageUrl);
        if (editingId) {
          await vantaApi.updateProduct(editingId, body);
          if (priceDrop && !canAnnounce) {
            toast.info("Product updated. Price drop not announced.", "Add a product photo, then announce it. Customers and the newsletter get the photo.");
          } else if (priceDrop) {
            const note = await sendAnnouncement({
              type: "promotion",
              imageUrl: body.imageUrl,
              product: {
                kind: "price_drop",
                id: editingId,
                name: body.name,
                currency: body.currency,
                basePriceCents: body.basePriceCents,
                discountPercent: body.discountPercent,
                discountMessage: form.discountMessage,
                discountEndsAt: body.discountExpiresAt ?? null,
                isSale: body.discountPercent > 0,
                isPublished: body.isPublished,
                options: announcementOptions(form),
              },
            });
            if (note.ok) toast.success("Product updated. Price drop announced.", note.text);
            else toast.error("Product saved, but the price drop was not announced.", note.text);
          } else {
            toast.success("Product updated.");
          }
        } else {
          const created = await vantaApi.createProduct(body);
          setProductSaveProgress((p) => (p ? { ...p, step: 1 } : p));
          if (!canAnnounce) {
            toast.info("Product created as a draft.", "No photo, so it was not announced. Add an image to announce it.");
          } else if (!body.isPublished) {
            toast.info("Product created as hidden.", "Hidden products are not announced. Publish it, then use Announce.");
          } else {
          const note = await sendAnnouncement({
            type: "new_product",
            imageUrl: body.imageUrl,
            product: {
              kind: "new_product",
              id: created.product.id,
              name: body.name,
              currency: body.currency,
              basePriceCents: body.basePriceCents,
              discountPercent: body.discountPercent,
              discountMessage: form.discountMessage,
              discountEndsAt: body.discountExpiresAt ?? null,
              isSale: body.discountPercent > 0,
              isPublished: body.isPublished,
              options: announcementOptions(form),
            },
          });
          if (note.ok) toast.success("Product created and announced.", note.text);
          else toast.error("Product saved, but it was not announced.", note.text);
          }
        }
        setProductSaveProgress((p) => (p ? { ...p, step: editingId ? 1 : 2 } : p));
        resetForm();
        setShowProductForm(false);
        await load();
      } catch (err) {
        toast.error("Save failed.", err instanceof Error ? err.message : undefined);
      } finally {
        setSaving(false);
        setProductSaveProgress(null);
      }
    };

    const handleCategorySubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setCategorySaving(true);
        setError(null);
        setCategoryErrors({});
        // Client-side validation
        const validated = validateCategoryForm(categoryForm);
        if (!validated.ok) {
          setCategoryErrors(validated.errors);
          toast.error(
            "Fix the following:",
            Object.values(validated.errors).join(". ")
          );
          setCategorySaving(false);
          return;
        }
        const v = validated.data;
        setCategorySaveProgress({
          step: 0,
          steps: categoryConverterFile
            ? [{ label: "Uploading image" }, { label: "Saving category" }, { label: "Refreshing catalogue" }]
            : [{ label: "Saving category" }, { label: "Refreshing catalogue" }],
        });
        let imageUrl = categoryForm.imageUrl;
        // Upload image if a new file was selected.
        if (categoryConverterFile) {
          try {
            setCategoryConverterUploading(true);
            const uploadFile = await compressImageForUpload(categoryConverterFile);
            const formData = new FormData();
            formData.append("file", uploadFile);
            const res = await fetch("/api/store/admin/upload-image", {
              method: "POST",
              body: formData,
            });
            if (!res.ok) {
              const errBody = await res.json().catch(() => ({}));
              throw new Error(errBody.error?.message || "Upload failed");
            }
            const { url } = (await res.json()) as { url: string };
            imageUrl = url;
          } catch (err) {
            setCategoryConverterError(err instanceof Error ? err.message : "Failed to upload image.");
            setCategorySaving(false);
            setCategoryConverterUploading(false);
            setCategorySaveProgress(null);
            return;
          } finally {
            setCategoryConverterUploading(false);
          }
        }
        setCategorySaveProgress((p) => (p ? { ...p, step: categoryConverterFile ? 1 : 0 } : p));
        try {
          if (editingCategoryId) {
            await vantaApi.updateCategory(editingCategoryId, {
              game: v.game,
              name: v.name,
              slug: v.slug,
              description: v.description,
              sortOrder: parseInt(v.sortOrder, 10),
              imageUrl: imageUrl || undefined,
            });
            setMsg("Category updated.");
          } else {
            await vantaApi.createCategory({
              game: v.game,
              name: v.name,
              slug: v.slug,
              description: v.description,
              sortOrder: parseInt(v.sortOrder, 10),
              imageUrl: imageUrl || undefined,
            });
            setMsg("Category created.");
          }
          setCategorySaveProgress((p) => (p ? { ...p, step: categoryConverterFile ? 2 : 1 } : p));
          resetCategoryForm();
          setEditingCategoryId(null);
          await load();
        } catch (err) {
          toast.error(
            "Category failed",
            err instanceof Error ? err.message : "Failed to save category."
          );
        } finally {
          setCategorySaving(false);
          setCategorySaveProgress(null);
        }
      };

    // --- Promotion management ---

    const resetPromotionForm = () => {
      setPromotionForm(EMPTY_PROMOTION_FORM);
      setEditingPromotionId(null);
      setShowPromotionForm(false);
      setMsg(null);
    };

    const selectPromotion = (p: VantaPromotion) => {
      setPromotionForm({
        // A legacy banner has no game/product; keep the form usable by
        // defaulting it to CPM2 with nothing attached until the admin picks.
        game: p.game ?? "cpm2",
        productId: p.productId ? String(p.productId) : "",
        pillColor: p.pillColor || "#d4af4f",
        title: p.title,
        subtitle: p.subtitle,
        description: p.description,
        discountPercent: String(p.discountPercent),
        discountCode: p.discountCode,
        ctaText: p.ctaText,
        ctaLink: p.ctaLink,
        // Legacy banners stored a CSS variable; the form uses hex inputs, so
        // normalise them to the current default before validation.
        backgroundColor: /^#[0-9a-f]{6}$/i.test(p.backgroundColor) ? p.backgroundColor : "#1c1c1f",
        accentColor: /^#[0-9a-f]{6}$/i.test(p.accentColor) ? p.accentColor : "#d4af4f",
        imageUrl: p.imageUrl,
        isActive: p.isActive,
        startDate: toLocalInputValue(p.startDate),
        endDate: toLocalInputValue(p.endDate),
        sortOrder: String(p.sortOrder),
      });
      setEditingPromotionId(p.id);
      setMsg(null);
    };

    const handlePromotionSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setPromotionSaving(true);
      setError(null);
      setPromotionErrors({});
      // Client-side validation
      const validated = validatePromotionForm(promotionForm);
      if (!validated.ok) {
        setPromotionErrors(validated.errors);
        toast.error(
          "Fix the following:",
          Object.values(validated.errors).join(". ")
        );
        setPromotionSaving(false);
        return;
      }
      const v = validated.data;
      const attached = products.find((p) => p.id === Number(v.productId));
      if (!attached) {
        toast.error("Pick an existing product.", "The selected product is no longer in the catalogue.");
        setPromotionSaving(false);
        return;
      }
      if ((attached.game ?? "cpm2") !== v.game) {
        toast.error("Game mismatch.", `That product belongs to ${(attached.game ?? "cpm2") === "cpm1" ? "CPM 1" : "CPM 2"}.`);
        setPromotionSaving(false);
        return;
      }
      setPromotionSaveProgress({
        step: 0,
        steps: editingPromotionId
          ? [{ label: "Saving promotion" }, { label: "Refreshing catalogue" }]
          : [{ label: "Saving promotion" }, { label: "Notifying customers" }, { label: "Refreshing catalogue" }],
      });
      try {
        const body = {
          game: v.game,
          productId: Number(v.productId),
          pillColor: v.pillColor,
          title: v.title,
          subtitle: v.subtitle || undefined,
          description: v.description || undefined,
          discountPercent: parseInt(v.discountPercent, 10),
          discountCode: v.discountCode || undefined,
          ctaText: v.ctaText,
          ctaLink: v.ctaLink,
          backgroundColor: v.backgroundColor,
          accentColor: v.accentColor,
          imageUrl: v.imageUrl || undefined,
          isActive: v.isActive,
          // Run window: empty = unbounded on that side. Explicit nulls
          // clear dates set earlier so shortening a promotion sticks.
          startDate: fromLocalInputValue(v.startDate),
          endDate: fromLocalInputValue(v.endDate),
          sortOrder: parseInt(v.sortOrder, 10),
        };
        // Saving never needs a photo; an announcement does (see product save).
        const promoCanAnnounce = Boolean(body.imageUrl);
        const promoDraft = promotionAnnouncement(
          { title: body.title, discountCode: body.discountCode, discountPercent: body.discountPercent, isActive: body.isActive, startDate: body.startDate, endDate: body.endDate },
          attached,
        );
        const promoLiveNow = promoDraft.promotion ? promotionLive(promoDraft.promotion) : false;
        if (editingPromotionId) {
          await vantaApi.updatePromotion(editingPromotionId, body);
          // Announce when a promotion turns on or its discount deepens, like a price drop.
          const before = promotions.find((x) => x.id === editingPromotionId);
          const wasLive = before ? promotionLive(promotionDetails(before)) : false;
          const deepened = body.discountPercent > (before?.discountPercent ?? 0);
          if (promoLiveNow && (!wasLive || deepened)) {
            if (!promoCanAnnounce) {
              toast.info("Promotion updated. Not announced.", "Add an image to announce it. Customers and the newsletter get the photo.");
            } else if (!attached.isPublished) {
              toast.info("Promotion updated. Not announced.", "The linked product is hidden.");
            } else {
              const note = await sendAnnouncement({ type: "promotion", imageUrl: body.imageUrl, product: promoDraft });
              if (note.ok) toast.success("Promotion announced.", note.text);
              else toast.error("Promotion saved, but it was not announced.", note.text);
            }
          }
        } else {
          await vantaApi.createPromotion(body);
          setPromotionSaveProgress((p) => (p ? { ...p, step: 1 } : p));
          if (!promoCanAnnounce) {
            toast.info("Promotion saved.", "No photo, so it was not announced. Add an image to announce it.");
          } else if (!promoLiveNow) {
            toast.info("Promotion saved, not announced.", "It is switched off, starts later, or has ended. Announcements go out only while a promotion is live.");
          } else if (!attached.isPublished) {
            toast.info("Promotion saved, not announced.", "The linked product is hidden.");
          } else {
            const note = await sendAnnouncement({ type: "promotion", imageUrl: body.imageUrl, product: promoDraft });
            if (note.ok) toast.success("Promotion announced.", note.text);
            else toast.error("Promotion saved, but it was not announced.", note.text);
          }
        }
        setPromotionSaveProgress((p) => (p ? { ...p, step: editingPromotionId ? 1 : 2 } : p));
        setMsg(editingPromotionId ? "Promotion updated." : "Promotion created.");
        resetPromotionForm();
        await load();
      } catch (err) {
        toast.error(
          "Promotion failed",
          err instanceof Error ? err.message : "Failed to save promotion."
        );
      } finally {
        setPromotionSaving(false);
        setPromotionSaveProgress(null);
      }
    };

    const handlePromotionDelete = async (id: number) => {
      if (!(await confirmAction("Delete this promotion?", { confirmLabel: "Delete", danger: true }))) return;
      setError(null);
      try {
        await vantaApi.deletePromotion(id);
        setMsg("Promotion deleted.");
        await load();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to delete promotion.");
      }
    };

    // The DELETE route soft-deletes (unpublish + unavailable + stock 0) to
    // protect order history, so this control honestly says "hide". A real
    // permanent delete lives next to it (handleProductPermanentDelete).
    const handleProductDelete = async (id: number) => {
      if (
        !(await confirmAction(
          "Hide this product? It will be unpublished and marked out of stock. Order history is kept; re-publish it any time from this list.",
          { confirmLabel: "Hide" },
        ))
      )
        return;
      setError(null);
      try {
        await vantaApi.deleteProduct(id);
        toast.success("Product hidden from the store.");
        await load();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to delete product.");
      }
    };

    // Permanent delete: gone from the catalogue for good, media/cart/
    // wishlist rows with it. The API refuses when orders reference the
    // product — those can only be hidden, and the error says so plainly.
    /**
     * Announce an existing published product (for drafts saved without a photo,
     * or to re-announce). The photo is the product's stored cover; without one
     * nothing is sent.
     */
    const handleAnnounceProduct = async (p: VantaProduct) => {
      if (!(await confirmAction(`Announce ${p.name} to customers and the newsletter?`, { confirmLabel: "Announce" }))) return;
      try {
        if (!p.isPublished) {
          toast.error("Publish the product first.", "Hidden products are not announced.");
          return;
        }
        const { media } = await vantaApi.media(p.id);
        const image = media[0]?.publicUrl;
        if (!image) {
          toast.error("No photo to announce.", "Add a product image and save it first.");
          return;
        }
        const note = await sendAnnouncement({
          type: "new_product",
          imageUrl: image,
          product: {
            kind: "new_product",
            name: p.name,
            currency: p.currency,
            basePriceCents: p.basePriceCents,
            discountPercent: p.discountPercent,
            discountMessage: "",
            discountEndsAt: p.discountExpiresAt ?? null,
            isSale: p.isSale,
            isPublished: p.isPublished,
            options: announcementOptions(p),
          },
        });
        if (note.ok) toast.success(`${p.name} announced.`, note.text);
        else toast.error(`${p.name} was not fully announced.`, note.text);
      } catch (err) {
        toast.error("Announce failed.", err instanceof Error ? err.message : undefined);
      }
    };

    // Normal permanent delete. The server refuses while orders are attached;
    // the refusal opens the hold modal, where the forced delete lives.
    const handleProductPermanentDelete = async (p: VantaProduct) => {
      if (
        !(await confirmAction(
          `Permanently delete "${p.name}"? This cannot be undone. If any order references it, the delete will be refused and you will be asked to hold the button to delete it with its orders.`,
          { confirmLabel: "Delete", danger: true },
        ))
      )
        return;
      setError(null);
      try {
        await vantaApi.deleteProductPermanently(p.id);
        toast.success("Product permanently deleted.");
        await load();
      } catch (err) {
        const refusal = err as { code?: string; orderCount?: number };
        if (refusal.code === "product_has_orders" && typeof refusal.orderCount === "number") {
          setForceError(null);
          setOrderRefusal({ product: p, orderCount: refusal.orderCount });
          setRefusalOpen(true);
          return;
        }
        toast.error(err instanceof Error ? err.message : "Failed to delete product.");
      }
    };

    // Forced delete: runs only when the admin holds the modal's button for 1.5s.
    // It removes the orders and their payment and appointment records.
    const handleForceProductDelete = async () => {
      const refusal = orderRefusal;
      if (!refusal || forcingRef.current) return;
      forcingRef.current = true;
      setForcing(true);
      setForceError(null);
      setError(null);
      try {
        const res = await vantaApi.deleteProductPermanently(refusal.product.id, { force: true });
        setRefusalOpen(false);
        const removed = res.ordersDeleted ?? refusal.orderCount;
        toast.success("Product and its orders deleted.", `${removed} order${removed === 1 ? "" : "s"} removed.`);
        await load();
      } catch (err) {
        // The dialog stays open so the admin can see the error and try again.
        setForceError(err instanceof Error ? err.message : "Failed to delete product.");
      } finally {
        forcingRef.current = false;
        setForcing(false);
      }
    };

    // Reveal is Hide's other half: hiding unpublished the product and
    // zeroed its stock, so revealing republishes it and makes it available
    // again — stock stays at 0 until the admin restocks via Edit (revealing
    // must never invent units that may already be sold).
    const handleReveal = async (p: VantaProduct) => {
      setError(null);
      try {
        const scrollY = window.scrollY;
        await vantaApi.updateProduct(p.id, {
          isPublished: true,
          availabilityState: "available",
        });
        setMsg(
          `"${p.name}" is back on the store. Hiding zeroed its stock — edit it to restock.`,
        );
        await load();
        window.scrollTo(0, scrollY);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Couldn't reveal product.");
      }
    };

    const handlePublish = async (id: number, publish: boolean) => {
      setError(null);
      try {
        const scrollY = window.scrollY;
        await vantaApi.updateProductPublish(id, publish);
        setMsg(publish ? "Published." : "Unpublished.");
        await load();
        window.scrollTo(0, scrollY);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Couldn't update publish state.");
      }
    };

    const handleCategoryChange = (k: keyof CategoryForm, v: string) => {
      setCategoryForm((f) => ({ ...f, [k]: v }));
      // Auto-generate slug from name
      if (k === "name" && !categoryForm.slug) {
        setCategoryForm((f) => ({ ...f, slug: v.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "") }));
      }
    };

  if (loading) {
          return (
            <StoreShell>
              <PageHeading folio="AD" title="Admin - Product Manager" />
              <AdminSkeleton />
            </StoreShell>
          );
        }

    // Car codes are set-once: locked for editing when the product already has one.
    const carLocked = editingId !== null && form.cpm2CarCode !== "";

    // Searchable catalog matches (name-only, no codes visible) — from Fleet Ledger DB
    const carMatches = cars.filter(
      (c) => !carQuery || c.name.toLowerCase().includes(carQuery.toLowerCase())
    ).slice(0, 30);

    const catalogueRows = filterAndSortCatalogue(products, {
      game: catalogueGame,
      search: catalogueSearch,
      categoryId: catalogueCategory,
      sort: catalogueSort,
    });
    const gameCategories = categories.filter(
      (c) => (c.game ?? "cpm2") === form.game,
    );

    // The product form is one panel, shown inline: at the top of the list for
    // Add product, or inside the product's own card for Edit.
    const productFormPanel = (
      <section ref={productFormRef} className="admin-section panel scroll-mt-24 rounded-xl border border-border p-6">
                      <div className="flex items-center justify-between mb-4">
                        <h3 className="admin-section-title">
                          {editingId ? "Edit product" : "Add product"}
                        </h3>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setShowProductForm(false)}
                        >
                          Close
                        </Button>
                      </div>
                      <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {/* Errors now shown as floating toasts */}
          <Field label="Game / store" error={productErrors.game} hint="Products only appear in their own game's catalogue.">
            <GamePicker
              id="product-game"
              value={form.game}
              onChange={(game) =>
                setForm((f) => {
                  const category = categories.find((c) => c.id === Number(f.categoryId));
                  return {
                    ...f,
                    game,
                    // Never leave a CPM1 category attached to a CPM2 product.
                    categoryId: category && (category.game ?? "cpm2") === game ? f.categoryId : "",
                  };
                })
              }
            />
          </Field>
          <Field label="Image" error={productErrors.imageUrl}>
            <Uploader
              inputRef={fileInputRef}
              compact
              accept="image/*"
              busy={
                productImageProgress && productImageProgress.step < PRODUCT_IMAGE_STEPS.length
                  ? `${PRODUCT_IMAGE_STEPS[productImageProgress.step].label}…`
                  : productConverterUploading
                    ? "Converting image…"
                    : null
              }
              fileName={productConverterFile?.name ?? (form.imageUrl ? "Image attached" : null)}
              onFiles={async (files) => {
                  const file = files?.[0] ?? null;
                  if (!file) return;
                  setProductConverterError(null);
                  setProductConverterResult(null);
                  setProductConverterFile(null);
                  setProductConverterUploading(true);
                  setProductImageProgress({ step: 0 });
                  try {
                    // Upload to server and get a real public URL
                    const uploadFile = await compressImageForUpload(file);
                    setProductImageProgress({ step: 1 });
                    const formData = new FormData();
                    formData.append("file", uploadFile);
                    const res = await fetch("/api/store/admin/upload-image", {
                      method: "POST",
                      body: formData,
                    });
                    if (!res.ok) {
                      const errBody = await res.json().catch(() => ({}));
                      throw new Error(errBody.error?.message || "Upload failed");
                    }
                    const { url } = (await res.json()) as { url: string };
                    setProductImageProgress({ step: 2 });
                    // Set the real URL into the form
                    setForm((f) => ({ ...f, imageUrl: url }));
                    // Keep preview + filename visible
                    setProductConverterFile(file);
                    setProductConverterResult(url);
                    setProductImageProgress({ step: PRODUCT_IMAGE_STEPS.length });
                    window.setTimeout(() => setProductImageProgress(null), 1200);
                  } catch (err) {
                    // Server upload failed — fall back to local data URL
                    const msg = err instanceof Error ? err.message : "Upload failed";
                    try {
                      const dataUrl = await convertFileToDataUrl(file);
                      setForm((f) => ({ ...f, imageUrl: dataUrl }));
                      setProductConverterFile(file);
                      setProductConverterResult(dataUrl);
                      setProductImageProgress({ step: PRODUCT_IMAGE_STEPS.length });
                      window.setTimeout(() => setProductImageProgress(null), 1200);
                    } catch {
                      setProductConverterError(`Failed to upload image: ${msg}`);
                      setProductImageProgress((p) => (p ? { ...p, failed: true } : p));
                    }
                  } finally {
                    setProductConverterUploading(false);
                  }
                }}
            />
            {productImageProgress && (
              <StagedProgress
                variant="vanta"
                className="mt-2"
                steps={PRODUCT_IMAGE_STEPS}
                current={productImageProgress.step}
                status={productImageProgress.failed ? "error" : productImageProgress.step >= PRODUCT_IMAGE_STEPS.length ? "done" : "running"}
              />
            )}
            {form.imageUrl && !productConverterFile && (
              <div className="mt-1">
                <button
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, imageUrl: "" }))}
                  className="text-[10px] text-destructive underline underline-offset-2 cursor-pointer"
                >
                  remove image
                </button>
              </div>
            )}
            {productConverterError && <p className="text-xs text-destructive mt-1">{productConverterError}</p>}
            {/* The preview PERSISTS: editing shows the product's current
                image (framed at its game's card size, exactly as shoppers
                see it); picking a new file swaps in the replacement. */}
            {(productConverterResult || form.imageUrl) && (
              <div className="mt-3 border border-input rounded-md p-3 bg-background">
                <div className={`relative w-full max-w-md overflow-hidden rounded-md border border-border bg-secondary ${productImageFrameClass(form.game)}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={productConverterResult ?? form.imageUrl}
                    alt="Product image preview"
                    className="absolute inset-0 h-full w-full object-contain"
                  />
                </div>
                <p className="text-[10px] text-ink-soft mt-2">
                  {productConverterResult
                    ? "Preview of the new image — saving replaces the current one."
                    : editingId
                      ? "Current image — pick a file above to replace it, then save."
                      : "Image preview."}
                </p>
              </div>
            )}
          </Field>
          <Field
            label="Car (CPM2 catalog)"
            error={productErrors.cpm2CarCode}
            hint={
              carLocked
                ? "Locked - car codes are set once at creation and cannot be changed"
                : editingId !== null
                  ? "No car linked yet - pick one; the code locks once set"
                  : "Pick a car from the catalog - it auto-fills the name below, then you can edit it"
            }
          >
            {carLocked ? (
              <select
                id="cpm2-car-code"
                disabled
                defaultValue={form.cpm2CarCode}
                aria-readonly="true"
                className="w-full border border-input bg-secondary px-3 py-2 rounded-md text-sm text-foreground cursor-not-allowed"
              >
                <option value={form.cpm2CarCode}>
                  {carByCode(Number(form.cpm2CarCode), "cpm2")?.name ?? `#${form.cpm2CarCode}`}
                </option>
              </select>
            ) : pickedCar ? (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-muted-foreground">#{pickedCar.code}</span>
                  <span className="text-foreground">{pickedCar.name}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={clearPickedCar}
                    aria-label="Clear picked car"
                  >
                    Clear
                  </Button>
                </div>
                <div className="border border-input rounded-md px-2 py-1 bg-background">
                  <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                    Picked from catalog - name below is editable
                  </span>
                </div>
              </div>
            ) : (
              <div className="relative" onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setCarOpen(false);
              }}>
                <input
                  id="cpm2-car-code"
                  value={carQuery}
                  onChange={(e) => {
                    const v = e.target.value;
                    setCarQuery(v);
                    setCarOpen(true);
                    if (v === "") {
                      setForm((f) => ({ ...f, cpm2CarCode: "", name: "" }));
                      setPickedCar(null);
                    }
                  }}
                  onFocus={() => setCarOpen(true)}
                  placeholder="Type a car name or code…"
                  autoComplete="off"
                  className="w-full border border-input bg-background px-3 py-2 rounded-md text-sm text-foreground"
                />
                {carOpen && (carMatches.length > 0 ? (
                  <div
                    className="absolute z-20 mt-1 w-full max-h-64 overflow-y-auto border border-border rounded-md bg-background shadow-lg"
                    onMouseDown={(e) => e.preventDefault()}
                  >
                    {carMatches.map((car) => (
                      <button
                        key={car.code}
                        type="button"
                        onClick={() => pickCar(car)}
                        className="block w-full text-left px-3 py-2 text-sm bg-background/95 hover:bg-background hover:border-primary border-b border-border last:border-b-0"
                      >
                        <span className="text-foreground">{car.name}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="absolute z-20 mt-1 w-full border border-border rounded-md bg-background px-3 py-2 text-sm text-muted-foreground">
                    No car in the CPM2 catalog matches {carQuery}.
                  </div>
                ))}
              </div>
            )}
          </Field>
          <Field label="Name" htmlFor="name" error={productErrors.name} hint="Auto-filled from the catalog pick">
            <TextInput
              id="name"
              value={form.name}
              onChange={(e) => handleChange("name", e.target.value)}
              placeholder="Vehicle or design name"
            />
          </Field>
          <Field label="Price (ZAR)" htmlFor="price" error={productErrors.basePriceCents}>
            <input
              id="price"
              type="number"
              step="0.01"
              min="0"
              value={form.basePriceCents}
              onChange={(e) => handleChange("basePriceCents", e.target.value)}
              className="w-full border border-input bg-background px-3 py-2 rounded-md text-sm text-foreground"
            />
          </Field>
<Field label="Discount (%)" htmlFor="discount" error={productErrors.discountPercent} hint="0 = no discount. 0-90 shows the sale price against the original.">
            <input
              id="discount"
              type="number"
              min="0"
              max="90"
              value={form.discountPercent}
              onChange={(e) => handleChange("discountPercent", e.target.value)}
              className="w-full border border-input bg-background px-3 py-2 rounded-md text-sm text-foreground"
            />
          </Field>
          <Field label="Discount ends (optional)" htmlFor="discount-ends" hint="The discount applies until this time, then the product returns to full price on its own. Leave empty to run it until you remove it.">
            <input
              id="discount-ends"
              type="datetime-local"
              value={form.discountExpiresAt}
              onChange={(e) => handleChange("discountExpiresAt", e.target.value)}
              className="w-full border border-input bg-background px-3 py-2 rounded-md text-sm text-foreground"
            />
            {form.discountExpiresAt && new Date(form.discountExpiresAt).getTime() <= mountedAt && (
              <p className="mt-1 text-[11px] font-semibold text-warning">
                That end time has already passed, so this discount is not applying. Pick a future time and check the % to run it again.
              </p>
            )}
          </Field>
          <Field label="Discount message (optional)" htmlFor="discount-message" hint="Shown only in the announcement, e.g. Launch week special. Leave empty to show the percentage.">
            <input
              id="discount-message"
              type="text"
              maxLength={80}
              value={form.discountMessage}
              onChange={(e) => handleChange("discountMessage", e.target.value)}
              className="w-full border border-input bg-background px-3 py-2 rounded-md text-sm text-foreground"
            />
          </Field>
          <Field
            label="Stock"
            htmlFor="stock"
            error={productErrors.stockQuantity}
            hint={editingId === null ? undefined : "0 = out of stock"}
          >
            <div className="flex items-stretch gap-1.5">
              <button
                type="button"
                onClick={() => stepStock(-1)}
                disabled={saving}
                aria-label="Decrease stock"
                className="flex w-[42px] shrink-0 items-center justify-center rounded-md border border-input bg-background text-foreground hover:bg-secondary transition-colors cursor-pointer"
              >
                <MinusCircleIcon className="w-5 h-5" />
              </button>
              <input
                id="stock"
                type="number"
                inputMode="numeric"
                min={editingId === null ? 1 : 0}
                value={form.stockQuantity}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === "") {
                    setForm((f) => ({ ...f, stockQuantity: v }));
                    return;
                  }
                  const n = parseInt(v, 10);
                  if (!Number.isFinite(n)) return;
                  // Creating: never below 1. Editing: 0 allowed = out of stock.
                  const min = editingId === null ? 1 : 0;
                  setForm((f) => ({ ...f, stockQuantity: String(Math.max(min, n)) }));
                }}
                className="w-full border border-input bg-background px-3 py-2 rounded-md text-sm text-foreground text-center"
              />
              <button
                type="button"
                onClick={() => stepStock(1)}
                disabled={saving}
                aria-label="Increase stock"
                className="flex w-[42px] shrink-0 items-center justify-center rounded-md border border-input bg-background text-foreground hover:bg-secondary transition-colors cursor-pointer"
              >
                <PlusCircleIcon className="w-5 h-5" />
              </button>
            </div>
          </Field>
          <Field label="Category" htmlFor="category" hint={gameCategories.length === 0 ? `No ${form.game === "cpm1" ? "CPM 1" : "CPM 2"} categories yet` : undefined}>
            {gameCategories.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No categories for this game yet — create one in the Categories section.
              </p>
            ) : (
              /* Cards, not a dropdown: you see every category and tap the one
                 you want. Tapping the active card clears the selection. */
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {gameCategories.map((cat) => {
                  const active = String(form.categoryId) === String(cat.id);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => handleChange("categoryId", active ? "" : String(cat.id))}
                      aria-pressed={active}
                      className={`cursor-pointer rounded-lg border-2 px-3 py-2 text-left text-sm transition-colors ${
                        active
                          ? "border-gold bg-secondary text-foreground font-bold"
                          : "border-border bg-background text-ink-soft hover:border-gold/60"
                      }`}
                    >
                      {cat.name}
                    </button>
                  );
                })}
              </div>
            )}
          </Field>
          <Field label="Air suspension install">
            <label className="custom-checkbox">
              <input
                type="checkbox"
                id="air-suspension"
                checked={form.airSuspension}
                onChange={(e) => handleChange("airSuspension", e.target.checked)}
              />
              <div className="checkmark"></div>
              <span className="text-base font-bold text-foreground">Include air suspension</span>
            </label>
          </Field>
          <Field label="Unlocked bodykits">
            <label className="custom-checkbox">
              <input
                type="checkbox"
                id="unlocked-bodykits"
                checked={form.unlockedBodykits}
                onChange={(e) => handleChange("unlockedBodykits", e.target.checked)}
              />
              <div className="checkmark"></div>
              <span className="text-base font-bold text-foreground">Include unlocked bodykits</span>
            </label>
          </Field>
          <Field label="HD Logo">
            <label className="custom-checkbox">
              <input
                type="checkbox"
                id="hd-logo"
                checked={form.hdLogo}
                onChange={(e) => handleChange("hdLogo", e.target.checked)}
              />
              <div className="checkmark"></div>
              <span className="text-base font-bold text-foreground">Include HD logo</span>
            </label>
          </Field>
          <Field label="Featured">
            <label className="custom-checkbox">
              <input
                type="checkbox"
                checked={form.isFeatured}
                onChange={(e) => handleChange("isFeatured", e.target.checked)}
              />
              <div className="checkmark"></div>
              <span className="text-base font-bold text-foreground">Featured on home page</span>
            </label>
          </Field>
          <Field label="Published">
            <label className="custom-checkbox">
              <input
                type="checkbox"
                checked={form.isPublished}
                onChange={(e) => handleChange("isPublished", e.target.checked)}
              />
              <div className="checkmark"></div>
              <span className="text-base font-bold text-foreground">Visible to customers</span>
            </label>
          </Field>
          {productSaveProgress && (
            <StagedProgress variant="vanta" className="mb-3" steps={productSaveProgress.steps} current={productSaveProgress.step} />
          )}
          <div className="flex flex-col gap-2">
                                <Button
                                  type="submit"
                                  variant="primary"
                                  disabled={saving}
                                  className="w-full sm:w-auto"
                                >
                                  {saving ? "Saving…" : editingId ? "Update product" : "Create product"}
                                </Button>
                                <Button variant="outline" type="button" onClick={resetForm} disabled={saving} className="w-full sm:w-auto">
                                  Reset
                                </Button>
                              </div>
                  </form>
                </section>
    );

    return (
          <StoreShell>
            <PageHeading folio="AD" title="Admin - Product Manager" />
            <Toast />
            <Modal
              open={refusalOpen}
              onClose={() => {
                if (!forcing) setRefusalOpen(false);
              }}
              title={orderRefusal ? `Delete "${orderRefusal.product.name}"?` : "Delete product?"}
              subtitle="Normal delete was refused because orders are attached"
              width="max-w-md"
              footer={
                <button
                  type="button"
                  onClick={() => setRefusalOpen(false)}
                  disabled={forcing}
                  className="min-h-[44px] cursor-pointer px-4 text-sm font-bold underline underline-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Cancel
                </button>
              }
            >
              {orderRefusal ? (
                <div className="flex flex-col gap-4">
                  <p className="text-sm text-foreground">
                    {orderRefusal.orderCount} order{orderRefusal.orderCount === 1 ? "" : "s"} {orderRefusal.orderCount === 1 ? "is" : "are"} attached to this product.
                    Holding the button below deletes the product and {orderRefusal.orderCount === 1 ? "that order" : "those orders"}, along with
                    their payment and appointment records.
                  </p>
                  <p className="text-xs text-muted-foreground">
                    This cannot be undone. Paid customers are not refunded automatically.
                  </p>
                  <HoldButton
                    disabled={forcing}
                    onConfirm={() => void handleForceProductDelete()}
                    aria-label={`Hold to delete ${orderRefusal.product.name} and its orders`}
                    title="Hold for 1.5 seconds to delete with orders"
                    className="flex min-h-[48px] w-full items-center justify-center rounded-md bg-destructive px-4 text-sm font-bold text-white disabled:opacity-50"
                  >
                    {forcing ? "Deleting…" : "Hold to delete with orders"}
                  </HoldButton>
                  <p className="text-center text-xs text-muted-foreground">Hold for 1.5 seconds. Let go early to cancel.</p>
                  {forceError ? (
                    <p role="alert" className="text-sm text-destructive">
                      {forceError}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </Modal>

                    {/* Top actions — EFT review with clear borders and background */}
                    <div className="mb-6 flex items-center gap-2">
                      <Link href="/store/admin/eft" className="inline-flex items-center gap-2 px-4 py-2 text-xs uppercase tracking-[0.1em] whitespace-nowrap cursor-pointer font-bold border-2 border-primary bg-primary text-primary-foreground hover:bg-primary/90 transition-colors">
                        EFT Review
                      </Link>
                    </div>

                    {/* One card at a time — replaces the stacked scroll */}
                    {adminView ? (
                      <button
                        type="button"
                        onClick={() => {
                          setAdminView(null);
                          setCatalogueGamePicked(false);
                        }}
                        className="mb-4 inline-flex items-center gap-2 px-3 py-2 text-xs font-bold uppercase tracking-[0.14em] cursor-pointer rounded-lg border-2 border-border bg-secondary text-foreground hover:border-gold transition-colors"
                      >
                        <span aria-hidden="true">&#8592;</span> All sections
                      </button>
                    ) : (
                      <div className="grid gap-3 sm:grid-cols-3 mb-6">
                        {([
                          { key: "categories", label: "Categories", hint: "Create, rename and organise store categories.", count: categories.length, unit: categories.length === 1 ? "category" : "categories" },
                          { key: "promotions", label: "Promotions", hint: "Percentage, fixed-amount and flash drop campaigns.", count: promotions.length, unit: promotions.length === 1 ? "promotion" : "promotions" },
                          { key: "catalogue", label: "Catalogue", hint: "Edit, hide or delete. Price and stock.", count: products.length, unit: products.length === 1 ? "product" : "products" },
                        ] as const).map((card) => (
                          <button
                            key={card.key}
                            type="button"
                            onClick={() => setAdminView(card.key)}
                            className="group cursor-pointer rounded-2xl border-2 border-border bg-background p-5 text-left transition-[border-color,transform] duration-150 hover:border-gold active:scale-[0.99]"
                          >
                            <div className="flex items-center justify-between gap-2 mb-2">
                              <h3 className="admin-section-title">{card.label}</h3>
                              <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                                {card.count} {card.unit}
                              </span>
                            </div>
                            <p className="text-xs text-ink-soft leading-relaxed">{card.hint}</p>
                            <span className="mt-3 inline-block text-[10px] font-bold uppercase tracking-[0.16em] text-gold opacity-0 transition-opacity group-hover:opacity-100">
                              Open &#8594;
                            </span>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Category Management */}
                    {adminView === "categories" && (
                    <section className="admin-section panel rounded-xl border border-border p-4 mb-6">
                      <div className="flex items-center justify-between mb-4">
                        <h3 className="admin-section-title">Categories</h3>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            if (showCategoryForm) {
                              resetCategoryForm();
                              setEditingCategoryId(null);
                            } else {
                              // Fresh "Add" — clear any edit picked from a row
                              resetCategoryForm();
                              setEditingCategoryId(null);
                              setShowCategoryForm(true);
                            }
                          }}
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <PlusCircleIcon className="w-4 h-4" />
                            {showCategoryForm ? "Hide" : "Add Category"}
                          </span>
                        </Button>
                      </div>
          {showCategoryForm && (
            <form onSubmit={handleCategorySubmit} className="flex flex-col gap-3 mb-4">
              {/* Errors now shown as floating toasts */}
              <Field label="Game / store" error={categoryErrors.game} hint="This category only appears in the chosen game's store.">
                <GamePicker
                  id="category-game"
                  value={categoryForm.game}
                  onChange={(game) => setCategoryForm((f) => ({ ...f, game }))}
                />
              </Field>
              <Field label="Name" error={categoryErrors.name}>
                <TextInput
                  value={categoryForm.name}
                  onChange={(e) => handleCategoryChange("name", e.target.value)}
                  placeholder="e.g. Sports Cars"
                />
              </Field>
              <Field label="URL slug" error={categoryErrors.slug} hint="Auto-generated from category name">
                <TextInput
                  value={categoryForm.slug}
                  onChange={(e) => handleCategoryChange("slug", e.target.value)}
                  placeholder="sports-cars"
                />
              </Field>
              <Field label="Description" error={categoryErrors.description} hint="Optional description">
                            <textarea
                              value={categoryForm.description}
                              onChange={(e) => handleCategoryChange("description", e.target.value)}
                              placeholder="Optional description"
                              className="w-full border border-input bg-background px-3 py-2 rounded-md text-sm text-foreground min-h-[60px] resize-y"
                            />
                          </Field>
              <Field label="Sort Order" error={categoryErrors.sortOrder} hint="Lower numbers appear first">
                <input
                  type="number"
                  value={categoryForm.sortOrder}
                  onChange={(e) => handleCategoryChange("sortOrder", e.target.value)}
                  className="w-full border border-input bg-background px-3 py-2 rounded-md text-sm text-foreground"
                />
              </Field>
              <Field label="Category image (optional)">
                <Uploader
                  inputRef={categoryFileInputRef}
                  compact
                  accept="image/*"
                  busy={
                    categoryImageProgress && categoryImageProgress.step < PICK_IMAGE_STEPS.length
                      ? `${PICK_IMAGE_STEPS[categoryImageProgress.step].label}…`
                      : categoryConverterUploading
                        ? "Uploading image…"
                        : null
                  }
                  fileName={categoryConverterFile?.name ?? (categoryForm.imageUrl ? "Image attached" : null)}
                  onFiles={async (files) => {
                    const file = files?.[0] ?? null;
                    if (!file) return;
                    setCategoryConverterFile(file);
                    setCategoryConverterError(null);
                    setCategoryImageProgress({ step: 0 });
                    try {
                      const dataUrl = await convertFileToDataUrl(await compressImageForUpload(file));
                      setCategoryImageProgress({ step: 1 });
                      setCategoryConverterResult(dataUrl);
                      setCategoryForm((f) => ({ ...f, imageUrl: dataUrl }));
                      setCategoryConverterFile(null);
                      setCategoryConverterResult(null);
                      setCategoryImageProgress({ step: PICK_IMAGE_STEPS.length });
                      window.setTimeout(() => setCategoryImageProgress(null), 900);
                    } catch {
                      setCategoryConverterError("Failed to read image file.");
                      setCategoryImageProgress((p) => (p ? { ...p, failed: true } : p));
                    }
                  }}
                />
                {categoryImageProgress && (
                  <StagedProgress
                    variant="vanta"
                    className="mt-2"
                    steps={PICK_IMAGE_STEPS}
                    current={categoryImageProgress.step}
                    status={categoryImageProgress.failed ? "error" : categoryImageProgress.step >= PICK_IMAGE_STEPS.length ? "done" : "running"}
                  />
                )}
                {categoryForm.imageUrl && !categoryConverterFile && (
                  <div className="mt-1">
                    <button
                      type="button"
                      onClick={() => setCategoryForm((f) => ({ ...f, imageUrl: "" }))}
                      className="text-[10px] text-destructive underline underline-offset-2 cursor-pointer"
                    >
                      remove image
                    </button>
                  </div>
                )}
                {categoryConverterError && <p className="text-xs text-destructive mt-1">{categoryConverterError}</p>}
                {categoryConverterResult && (
                  <div className="mt-3 border border-input rounded-md p-3 bg-background">
                    <img src={categoryConverterResult} alt="Preview" className="max-w-full max-h-32 rounded-md border border-border object-cover" />
                    <p className="text-[10px] text-ink-soft mt-2">Live preview from URL</p>
                  </div>
                )}
              </Field>
              {categorySaveProgress && (
                <StagedProgress variant="vanta" className="mb-3" steps={categorySaveProgress.steps} current={categorySaveProgress.step} />
              )}
              <div className="flex gap-2">
                <Button
                              variant="primary"
                              type="submit"
                              disabled={categorySaving}
                              className="w-full sm:w-auto"
                            >
                              {categorySaving ? "Saving…" : editingCategoryId ? "Update Category" : "Create Category"}
                            </Button>
                            <Button variant="outline" type="button" onClick={resetCategoryForm} disabled={categorySaving} className="w-full sm:w-auto">
                              Cancel
                            </Button>
              </div>
            </form>
          )}
          {/* Category rows — every category listed with its own Edit (item 13) */}
          {categories.length === 0 ? (
            <p className="text-xs text-muted-foreground">No categories yet.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {categories.map((cat) => (
                <div
                  key={cat.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-foreground truncate">{cat.name}</p>
                    <p className="text-[10px] text-muted-foreground truncate">
                      {cat.game === "cpm1" ? "CPM 1" : "CPM 2"} · /{cat.slug} · sort {cat.sortOrder}
                      {cat.description ? ` · ${cat.description}` : ""}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    onClick={() => {
                      setCategoryForm({
                        game: cat.game ?? "cpm2",
                        name: cat.name,
                        slug: cat.slug,
                        description: cat.description,
                        sortOrder: String(cat.sortOrder),
                        imageUrl: cat.imageUrl,
                      });
                      // Keep editingCategoryId set — handleCategorySubmit
                      // branches on it to update instead of create.
                      setEditingCategoryId(cat.id);
                      setShowCategoryForm(true);
                      setMsg(null);
                      setError(null);
                    }}
                  >
                    Edit
                  </Button>
                </div>
              ))}
            </div>
          )}
                    </section>
                    )}

                {/* Promotions Management */}
                    {adminView === "promotions" && (
                <section className="admin-section panel rounded-xl border border-border p-4 mb-6">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="admin-section-title">Promotions</h3>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setShowPromotionForm(true);
                        setEditingPromotionId(null);
                        setPromotionForm(EMPTY_PROMOTION_FORM);
                        setMsg(null);
                        setError(null);
                      }}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <PlusCircleIcon className="w-4 h-4" />
                        Add Promotion
                      </span>
                    </Button>
                  </div>

                  {/* Promotions are edited from each card's own Edit button —
                      no picker dropdown (item 13). */}

              {showPromotionForm && (
                <form onSubmit={handlePromotionSubmit} className="flex flex-col gap-3 mb-4">
                  {/* Errors now shown as floating toasts */}
                  <Field label="Title" error={promotionErrors.title}>
                    <TextInput
                      value={promotionForm.title}
                      onChange={(e) => setPromotionForm((f) => ({ ...f, title: e.target.value }))}
                      placeholder="e.g. Founders Weekend"
                    />
                  </Field>
                  <Field label="Subtitle (eyebrow text)">
                    <TextInput
                      value={promotionForm.subtitle}
                      onChange={(e) => setPromotionForm((f) => ({ ...f, subtitle: e.target.value }))}
                      placeholder="Special offer"
                    />
                  </Field>
                  <Field label="Description" error={promotionErrors.description}>
                    <TextInput
                      value={promotionForm.description}
                      onChange={(e) => setPromotionForm((f) => ({ ...f, description: e.target.value }))}
                      placeholder="10% off every Limited Edition"
                    />
                  </Field>
                  <Field label="Game / store" error={promotionErrors.game} hint="The promotion only applies in this game.">
                    <GamePicker
                      id="promotion-game"
                      value={promotionForm.game}
                      onChange={(game) =>
                        setPromotionForm((f) => {
                          const stillValid = products.some(
                            (p) => p.id === Number(f.productId) && (p.game ?? "cpm2") === game,
                          );
                          return { ...f, game, productId: stillValid ? f.productId : "" };
                        })
                      }
                    />
                  </Field>
                  <Field
                    label="Attach product"
                    error={promotionErrors.productId}
                    hint="This overrides the product's displayed price and card on the storefront."
                  >
                    <select
                      id="promotion-product"
                      value={promotionForm.productId}
                      onChange={(e) => setPromotionForm((f) => ({ ...f, productId: e.target.value }))}
                      className="w-full border border-input bg-background px-3 py-2 rounded-md text-sm text-foreground"
                    >
                      <option value="">Pick an existing product…</option>
                      {products
                        .filter((p) => (p.game ?? "cpm2") === promotionForm.game)
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            #{p.id} · {p.name}
                          </option>
                        ))}
                    </select>
                  </Field>
                  <Field
                    label="Promoted pill colour"
                    error={promotionErrors.pillColor}
                    hint="Only the hue changes — the metallic material and shine are fixed."
                  >
                    <div className="flex flex-wrap gap-2">
                      {PILL_HUES.map((hue) => (
                        <button
                          key={hue.value}
                          type="button"
                          onClick={() => setPromotionForm((f) => ({ ...f, pillColor: hue.value }))}
                          aria-pressed={promotionForm.pillColor === hue.value}
                          className={`rounded border px-2 py-1 text-[10px] font-bold cursor-pointer ${
                            promotionForm.pillColor === hue.value
                              ? "border-primary text-foreground"
                              : "border-border text-muted-foreground"
                          }`}
                        >
                          <span
                            className="promo-pill"
                            style={{ ["--pill-hue" as string]: hue.value }}
                          >
                            {hue.label}
                          </span>
                        </button>
                      ))}
                    </div>
                  </Field>
                  <Field label="Discount %">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={promotionForm.discountPercent}
                      onChange={(e) => setPromotionForm((f) => ({ ...f, discountPercent: e.target.value }))}
                      className="w-full border border-input bg-background px-3 py-2 rounded-md text-sm text-foreground"
                    />
                  </Field>
                  <Field label="Discount Code">
                    <TextInput
                      value={promotionForm.discountCode}
                      onChange={(e) => setPromotionForm((f) => ({ ...f, discountCode: e.target.value }))}
                      placeholder="VANTA10"
                    />
                  </Field>
                  <Field label="CTA Text">
                    <TextInput
                      value={promotionForm.ctaText}
                      onChange={(e) => setPromotionForm((f) => ({ ...f, ctaText: e.target.value }))}
                      placeholder="Shop now"
                    />
                  </Field>
                  <Field label="CTA Link">
                    <TextInput
                      value={promotionForm.ctaLink}
                      onChange={(e) => setPromotionForm((f) => ({ ...f, ctaLink: e.target.value }))}
                      placeholder="/store/categories"
                    />
                  </Field>
                  <Field label="Background Color">
                    <input
                      type="color"
                      value={promotionForm.backgroundColor}
                      onChange={(e) => setPromotionForm((f) => ({ ...f, backgroundColor: e.target.value }))}
                      className="w-full h-10 border-none bg-transparent cursor-pointer"
                    />
                  </Field>
                  <Field label="Accent Color">
                    <input
                      type="color"
                      value={promotionForm.accentColor}
                      onChange={(e) => setPromotionForm((f) => ({ ...f, accentColor: e.target.value }))}
                      className="w-full h-10 border-none bg-transparent cursor-pointer"
                    />
                  </Field>
                  <Field label="Image URL (optional background image)">
                    <Uploader
                      inputRef={promoFileInputRef}
                      compact
                      accept="image/*"
                      busy={
                        promotionImageProgress && promotionImageProgress.step < PICK_IMAGE_STEPS.length
                          ? `${PICK_IMAGE_STEPS[promotionImageProgress.step].label}…`
                          : null
                      }
                      fileName={promotionConverterFile?.name ?? (promotionForm.imageUrl ? "Image attached" : null)}
                      onFiles={async (files) => {
                          const file = files?.[0] ?? null;
                          if (!file) return;
                          setPromotionConverterFile(file);
                          setPromotionConverterError(null);
                          setPromotionImageProgress({ step: 0 });
                          try {
                            const dataUrl = await convertFileToDataUrl(await compressImageForUpload(file));
                            setPromotionImageProgress({ step: 1 });
                            // Auto-convert to URL — no extra click needed
                            setPromotionForm((f) => ({ ...f, imageUrl: dataUrl }));
                            setPromotionConverterFile(null);
                            setPromotionImageProgress({ step: PICK_IMAGE_STEPS.length });
                            window.setTimeout(() => setPromotionImageProgress(null), 900);
                          } catch {
                            setPromotionConverterError("Failed to read image file.");
                            setPromotionImageProgress((p) => (p ? { ...p, failed: true } : p));
                          }
                        }}
                    />
                    {promotionImageProgress && (
                      <StagedProgress
                        variant="vanta"
                        className="mt-2"
                        steps={PICK_IMAGE_STEPS}
                        current={promotionImageProgress.step}
                        status={promotionImageProgress.failed ? "error" : promotionImageProgress.step >= PICK_IMAGE_STEPS.length ? "done" : "running"}
                      />
                    )}
                    {promotionForm.imageUrl && (
                      <div className="mt-1">
                        <button
                          type="button"
                          onClick={() => setPromotionForm((f) => ({ ...f, imageUrl: "" }))}
                          className="text-[10px] text-destructive underline underline-offset-2 cursor-pointer"
                        >
                          remove image
                        </button>
                      </div>
                    )}
                          {promotionConverterError && <p className="text-xs text-destructive mt-1">{promotionConverterError}</p>}
                  </Field>
                  {/* Live preview: rendered from the form on every keystroke
                      and image attach, with the same component the posted
                      promotion renders with — no transient upload state, so
                      attaching an image can never make it vanish again. */}
                  <div>
                    <p className="text-xs text-muted-foreground mb-1.5">Preview — how this promotion will look</p>
                    <div className="overflow-hidden rounded-xl border border-border">
                      <PromotionPreview
                        promo={{
                          title: promotionForm.title,
                          subtitle: promotionForm.subtitle,
                          description: promotionForm.description,
                          discountPercent: parseInt(promotionForm.discountPercent, 10) || 0,
                          discountCode: promotionForm.discountCode,
                          ctaText: promotionForm.ctaText,
                          backgroundColor: promotionForm.backgroundColor,
                          accentColor: promotionForm.accentColor,
                          imageUrl: promotionForm.imageUrl,
                        }}
                      />
                    </div>
                    <p className="mt-1.5 text-[11px] text-muted-foreground">
                      {(() => {
                        const start = fromLocalInputValue(promotionForm.startDate);
                        const end = fromLocalInputValue(promotionForm.endDate);
                        const state = scheduleState(start, end);
                        if (state === "expired") return `Ended ${formatScheduleDate(end)} — it will not show on the storefront.`;
                        if (state === "scheduled") return `Starts ${formatScheduleDate(start)}${end ? ` · ends ${formatScheduleDate(end)}` : ""}.`;
                        if (state === "live") return end ? `Live now · ends ${formatScheduleDate(end)}.` : "Live now · no end date.";
                        return "No start or end set — it runs until you switch it off.";
                      })()}
                    </p>
                  </div>
                  <Field label="Starts (optional)" error={promotionErrors.startDate} hint="Leave empty to start as soon as it is posted.">
                    <input
                      type="datetime-local"
                      value={promotionForm.startDate}
                      onChange={(e) => setPromotionForm((f) => ({ ...f, startDate: e.target.value }))}
                      className="w-full border border-input bg-background px-3 py-2 rounded-md text-sm text-foreground"
                    />
                  </Field>
                  <Field label="Ends (optional)" error={promotionErrors.endDate} hint="After this time the promotion leaves the storefront on its own — no need to come back and switch it off.">
                    <input
                      type="datetime-local"
                      value={promotionForm.endDate}
                      onChange={(e) => setPromotionForm((f) => ({ ...f, endDate: e.target.value }))}
                      className="w-full border border-input bg-background px-3 py-2 rounded-md text-sm text-foreground"
                    />
                  </Field>
                  <Field label="Active">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={promotionForm.isActive}
                        onChange={(e) => setPromotionForm((f) => ({ ...f, isActive: e.target.checked }))}
                        className="accent-primary w-4 h-4 rounded border-border text-primary focus-visible:ring-2 focus-visible:ring-ring"
                      />
                      <span className="text-base font-bold text-foreground">Show on home page</span>
                    </div>
                  </Field>
                  <Field label="Sort Order">
                    <input
                      type="number"
                      value={promotionForm.sortOrder}
                      onChange={(e) => setPromotionForm((f) => ({ ...f, sortOrder: e.target.value }))}
                      className="w-full border border-input bg-background px-3 py-2 rounded-md text-sm text-foreground"
                    />
                  </Field>
                  {promotionSaveProgress && (
                    <StagedProgress variant="vanta" className="mb-3" steps={promotionSaveProgress.steps} current={promotionSaveProgress.step} />
                  )}
                  <div className="flex flex-col gap-2">
                                      <Button
                                        type="submit"
                                        variant="primary"
                                        disabled={promotionSaving}
                                        className="w-full sm:w-auto"
                                      >
                                        {promotionSaving ? "Saving…" : editingPromotionId ? "Update Promotion" : "Create Promotion"}
                                      </Button>
                                      <Button variant="outline" type="button" onClick={resetPromotionForm} disabled={promotionSaving} className="w-full sm:w-auto">
                                        Cancel
                                      </Button>
                                    </div>
                </form>
              )}

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 auto-rows-fr">
                {promotions.length === 0 ? (
                  <span className="text-xs text-muted-foreground">No promotions yet. Click Add Promotion to create one.</span>
                ) : (
                  promotions.map((p) => (
                    <div
                      key={p.id}
                      className="flex flex-col h-full rounded-[22px] border border-border overflow-hidden bg-raised shadow-sm"
                    >
                      {/* Miniature of the live home promotion card — the same
                          component the create/edit preview renders with. */}
                      <PromotionPreview promo={p} />
                      {/* Meta + actions row */}
                      <div className="flex items-center justify-between gap-2 px-3 py-2 border-t border-border bg-background">
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="text-xs font-mono text-muted-foreground">#{p.id}</span>
                          <span className="text-[10px] font-bold text-foreground">
                            {p.game === "cpm1" ? "CPM1" : p.game === "cpm2" ? "CPM2" : "BOTH"}
                          </span>
                          {p.productId ? (
                            <span className="truncate text-[10px] text-primary">
                              → #{p.productId}
                            </span>
                          ) : null}
                          <span
                            className="promo-pill shrink-0"
                            style={{ ["--pill-hue" as string]: p.pillColor || "#d4af4f" }}
                          >
                            Promoted
                          </span>
                          {p.isActive ? (
                            <span className="text-[10px] text-primary font-bold">ACTIVE</span>
                          ) : (
                            <span className="text-[10px] text-muted-foreground font-bold">INACTIVE</span>
                          )}
                          {p.endDate &&
                            (scheduleState(p.startDate, p.endDate) === "expired" ? (
                              <span className="text-[10px] font-bold text-destructive">EXPIRED {formatScheduleDate(p.endDate).toUpperCase()}</span>
                            ) : (
                              <span className="text-[10px] text-muted-foreground">ENDS {formatScheduleDate(p.endDate).toUpperCase()}</span>
                            ))}
                          {!p.endDate && p.startDate && scheduleState(p.startDate, p.endDate) === "scheduled" && (
                            <span className="text-[10px] text-muted-foreground">STARTS {formatScheduleDate(p.startDate).toUpperCase()}</span>
                          )}
                        </div>
                        <div className="flex gap-1 shrink-0">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setShowPromotionForm(true);
                              selectPromotion(p);
                            }}
                          >
                            Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handlePromotionDelete(p.id)}
                            className="text-destructive hover:bg-destructive/10"
                          >
                            Delete
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
                    )}

      {/* Product list */}
                    {adminView === "catalogue" && !catalogueGamePicked && (
                            <section className="admin-section panel rounded-xl border border-border p-4">
                              <h3 className="admin-section-title mb-2">Which catalogue?</h3>
                              <p className="mb-4 text-xs text-muted-foreground">
                                Pick the game whose catalogue you want to customise — the two games are never mixed.
                              </p>
                              <div className="grid gap-3 sm:grid-cols-3">
                                {([
                                  { key: "cpm1", label: "CPM 1", count: products.filter((p) => p.game === "cpm1").length },
                                  { key: "cpm2", label: "CPM 2", count: products.filter((p) => p.game !== "cpm1").length },
                                  { key: "all", label: "Both games", count: products.length },
                                ] as const).map((g) => (
                                  <button
                                    key={g.key}
                                    type="button"
                                    onClick={() => {
                                      setCatalogueGame(g.key);
                                      setCatalogueCategory("");
                                      setCatalogueGamePicked(true);
                                    }}
                                    className="group cursor-pointer rounded-2xl border-2 border-border bg-background p-5 text-left transition-[border-color,transform] duration-150 hover:border-gold active:scale-[0.99]"
                                  >
                                    <span className="admin-section-title block">{g.label}</span>
                                    <span className="mt-1 block text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                                      {g.count} {g.count === 1 ? "product" : "products"}
                                    </span>
                                    <span className="mt-3 inline-block text-[10px] font-bold uppercase tracking-[0.16em] text-gold opacity-0 transition-opacity group-hover:opacity-100">
                                      Open &#8594;
                                    </span>
                                  </button>
                                ))}
                              </div>
                            </section>
                            )}
                    {adminView === "catalogue" && catalogueGamePicked && (
                            <section className="admin-section panel rounded-xl border border-border p-4">
                              <div className="flex items-baseline justify-between mb-4">
                                <h3 className="admin-section-title">Catalogue</h3>
                                <div className="flex items-center gap-2">
                                  <span className="text-xs text-muted-foreground">{catalogueRows.length} / {products.length} products</span>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={openProductForm}
                                  >
                                    <span className="inline-flex items-center gap-1.5">
                                      <PlusCircleIcon className="w-4 h-4" />
                                      Add product
                                    </span>
                                  </Button>
                                </div>
                              </div>
                  <button
                    type="button"
                    onClick={() => setCatalogueGamePicked(false)}
                    className="mb-4 inline-flex cursor-pointer items-center gap-2 rounded-lg border-2 border-border bg-secondary px-3 py-2 text-xs font-bold uppercase tracking-[0.14em] text-foreground transition-colors hover:border-gold"
                  >
                    <span aria-hidden="true">&#8592;</span> Change game (
                    {catalogueGame === "all" ? "Both games" : catalogueGame === "cpm1" ? "CPM 1" : "CPM 2"})
                  </button>
                  {/* Filtering is client-side over the full admin catalogue so
                      hidden products stay manageable and the two games never
                      appear mixed together. */}
                  <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <label className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Game
                      <select
                        value={catalogueGame}
                        onChange={(e) => {
                          setCatalogueGame(e.target.value as GameFilter);
                          setCatalogueCategory("");
                        }}
                        className="border border-input bg-background px-3 py-2 text-sm font-normal normal-case tracking-normal text-foreground rounded-md"
                      >
                        <option value="all">Both games</option>
                        <option value="cpm1">CPM 1</option>
                        <option value="cpm2">CPM 2</option>
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Search
                      <input
                        type="search"
                        value={catalogueSearch}
                        onChange={(e) => setCatalogueSearch(e.target.value)}
                        placeholder="Name or #id"
                        className="border border-input bg-background px-3 py-2 text-sm font-normal normal-case tracking-normal text-foreground rounded-md"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Category
                      <select
                        value={catalogueCategory}
                        onChange={(e) => setCatalogueCategory(e.target.value)}
                        className="border border-input bg-background px-3 py-2 text-sm font-normal normal-case tracking-normal text-foreground rounded-md"
                      >
                        <option value="">All categories</option>
                        {categories
                          .filter((c) => catalogueGame === "all" || (c.game ?? "cpm2") === catalogueGame)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.game === "cpm1" ? "CPM1" : "CPM2"} · {c.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Sort
                      <select
                        value={catalogueSort}
                        onChange={(e) => setCatalogueSort(e.target.value)}
                        className="border border-input bg-background px-3 py-2 text-sm font-normal normal-case tracking-normal text-foreground rounded-md"
                      >
                        <option value="newest">Newest first</option>
                        <option value="oldest">Oldest first</option>
                        <option value="name">Name A–Z</option>
                        <option value="price_asc">Price: low to high</option>
                        <option value="price_desc">Price: high to low</option>
                        <option value="stock_asc">Stock: low to high</option>
                        <option value="stock_desc">Stock: high to low</option>
                        <option value="category">Category</option>
                      </select>
                    </label>
                  </div>
                  {showProductForm && editingId === null && (
                        <div className="mb-3">{productFormPanel}</div>
                      )}
                  {catalogueRows.length === 0 ? (
                    <div className="flex flex-col items-center gap-3 py-6 text-center">
                      <p className="text-muted-foreground">No products match these filters.</p>
                    </div>
                  ) : (
                    /* Every product listed as its own row with an Edit button —
                       no picker dropdown (item 13). */
                    <div className="flex flex-col gap-2">
                      {catalogueRows.map((p) => (
                        <div
                          key={p.id}
                          className="overflow-hidden rounded-lg border border-border bg-background"
                        >
                          {/* The picture leads each card so products are easy to tell apart
                              while scrolling. Its buttons sit over the picture. */}
                          <div className="relative aspect-video bg-secondary">
                            {p.coverUrl ? (
                              <img
                                src={p.coverUrl}
                                alt={p.name}
                                loading="lazy"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                No picture
                              </div>
                            )}
                            <div className="absolute inset-x-0 bottom-0 flex items-stretch gap-1.5 bg-gradient-to-t from-black/75 via-black/40 to-transparent px-3 pb-3 pt-10">
                              {p.isPublished && (
                                <button
                                  type="button"
                                  onClick={() => void handleAnnounceProduct(p)}
                                  aria-label={`Announce ${p.name}`}
                                  className={`${OVERLAY_BUTTON} border-primary/60 font-bold text-primary hover:bg-primary/10`}
                                >
                                  Announce
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setShowProductForm(true);
                                  void selectProduct(p);
                                }}
                                aria-label={`Edit ${p.name}`}
                                className={`${OVERLAY_BUTTON} font-bold`}
                              >
                                Edit
                              </button>
                              {p.isPublished ? (
                                <button
                                  type="button"
                                  onClick={() => void handleProductDelete(p.id)}
                                  aria-label={`Hide ${p.name}`}
                                  className={OVERLAY_BUTTON}
                                >
                                  Hide
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void handleReveal(p)}
                                  aria-label={`Reveal ${p.name}`}
                                  className={`${OVERLAY_BUTTON} border-primary/60 font-bold text-primary hover:bg-primary/10`}
                                >
                                  Reveal
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleProductPermanentDelete(p)}
                                aria-label={`Permanently delete ${p.name}`}
                                className={OVERLAY_DELETE}
                              >
                                Delete
                              </button>
                            </div>
                          </div>

                          {/* Name + meta get the full card width below the picture. */}
                          <div className="min-w-0 px-3 py-2.5">
                            <p className="text-sm font-bold text-foreground break-words">
                              {p.name}
                              {!p.isPublished && (
                                <span className="ml-2 text-[10px] uppercase tracking-wider text-muted-foreground font-bold">Hidden</span>
                              )}
                            </p>
                            <p className="text-[10px] text-muted-foreground break-words">
                              {p.game === "cpm1" ? "CPM 1" : "CPM 2"} · #{p.id} · {p.cpm2CarCode ? `Car ${p.cpm2CarCode}` : "No car code"} · {formatPrice(p.basePriceCents, p.currency)} · {p.stockQuantity} in stock
                            </p>
                          </div>

                          {/* Edit opens the form right here, inside this card. */}
                          {showProductForm && editingId === p.id && (
                            <div className="border-t border-border p-3">{productFormPanel}</div>
                          )}
                        </div>
                      ))}
                    </div>
                          )}
                        </section>
                    )}

    </StoreShell>
  );
}
