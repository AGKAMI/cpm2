"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useFleet } from "@/components/FleetProvider";
import { useShell } from "@/components/AppShell";
import { CapacityGauge } from "@/components/CapacityGauge";
import { PasswordCell } from "@/components/PasswordCell";
import { ActivityFeed } from "@/components/ActivityFeed";
import { GaragePanel } from "@/components/GaragePanel";
import { TrophyCabinet } from "@/components/TrophyCabinet";
import { PageHeading } from "@/components/PageHeading";
import { AccountDetailSkeleton } from "@/components/skeleton";
import { ImageLightbox } from "@/components/ImageLightbox";
import { DownloadIcon } from "@/components/DownloadIcon";
import { BackButton, BackLink } from "@/components/ui/BackLink";
import { Button } from "@/components/ui/Button";
import { Uploader } from "@/components/ui/Uploader";
import { StagedProgress } from "@/components/ui/StagedProgress";
import { useToast } from "@/components/ui/Toaster";
import { LIMITS, GARAGE_RULES, formatNumber } from "@/lib/constants";
import { downloadImage } from "@/lib/utils";

const STEPS = { cash: 1_000_000, coins: 1_000, cars: 1 } as const;

export default function AccountPage() {
  const params = useParams<{ id: string }>();
  const fleet = useFleet();
  const shell = useShell();
  const toast = useToast();
  const router = useRouter();

  const id = Number(params.id);
  const account = useMemo(
    () => fleet.accounts.find((item) => item.id === id) ?? fleet.archived.find((item) => item.id === id),
    [fleet.accounts, fleet.archived, id],
  );

  const history = useMemo(
    () => fleet.events.filter((event) => event.accountId === id),
    [fleet.events, id],
  );

  // ---------------------------------------------------------------- account images
  const [images, setImages] = useState<Array<{
    id: number;
    accountId: number;
    imageUrl: string;
    sortOrder: number;
    isCover: boolean;
    uploadedAt: string;
  }>>([]);
  // Staged upload progress: which phase the pipeline is in (reading ->
  // optimizing -> uploading -> linking), a human detail line, and a
  // measured overall percent. Null = idle.
  const [uploadProgress, setUploadProgress] = useState<{
    step: number;
    detail: string;
    percent: number;
    failed: boolean;
  } | null>(null);
  const uploading = uploadProgress !== null && !uploadProgress.failed;
  // In-app image viewer: tapping a photo opens it here (swipe/arrows to
  // move between photos) instead of kicking out to a new browser tab.
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  // Direct ref to this section's file input — the button used to find it with
  // a document-wide querySelector, which silently breaks if any other file
  // input is ever added higher in the DOM.
  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchImages = async () => {
    try {
      const res = await fetch(`/api/accounts/${id}/images`);
      if (res.ok) {
        const data = await res.json();
        setImages(data.images || []);
      }
    } catch {
      // ignore — gallery fails silently
    }
  };

  useEffect(() => {
    if (account) fetchImages();
  }, [account, id]);


  if (!account) {
    // FleetProvider loads accounts asynchronously — while it's still
    // fetching, show a loading plate instead of "Account not found".
    if (fleet.loading) {
      return <AccountDetailSkeleton />;
    }
    return (
      <div className="panel rounded-[20px] px-6 py-16 text-center">
        <p className="font-sans text-[13px] font-semibold tracking-[-0.01em] text-ink">
          Account not found
        </p>
        <p className="mt-2 text-sm text-ink-faint">
          It may have been archived away, or the link is stale.
        </p>
        <div className="mt-5">
          <BackLink href="/fleet" label="Back to fleet" />
        </div>
      </div>
    );
  }

  const archived = account.archived;
  const freeCoins = Math.max(0, account.coins);
  const slotValue = account.slotsValue;
  const spendable = Math.max(0, freeCoins - slotValue);


  // Phone-camera photos are 5-10MB each: raw, one request blew past the
    // serverless body cap (and died on the read-only FS). Downscale to a
    // max-1600px JPEG (~200-400KB) and upload in small batches.
    const compressFile = (file: File): Promise<File> => {
      return new Promise((resolve) => {
        if (typeof createImageBitmap !== "function") return resolve(file);
        createImageBitmap(file)
          .then(async (bitmap) => {
            const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
            const canvas = document.createElement("canvas");
            canvas.width = Math.round(bitmap.width * scale);
            canvas.height = Math.round(bitmap.height * scale);
            const ctx = canvas.getContext("2d");
            if (!ctx) return resolve(file);
            ctx.drawImage(bitmap, 0, 0);
            bitmap.close();
            canvas.toBlob(
              (blob) => {
                if (!blob || blob.size >= file.size) return resolve(file);
                resolve(new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" }));
              },
              "image/jpeg",
              0.85,
            );
          })
          .catch(() => resolve(file));
      });
    };

    const UPLOAD_STEPS = ["Reading images", "Optimizing images", "Uploading images", "Linking to account"];

    const handleUpload = async (files: FileList | null) => {
      if (!files || files.length === 0) return;
      const total = files.length;
      // One unit per image optimized, one per image uploaded, one for
      // the final gallery link — a measured overall percent.
      const totalUnits = total * 2 + 1;
      let units = 0;
      const percent = () => Math.round((units / totalUnits) * 100);
      const BATCH = 8;
      setUploadProgress({
        step: 0,
        detail: `${total} image${total === 1 ? "" : "s"} selected`,
        percent: 0,
        failed: false,
      });
      try {
        const compressed: File[] = [];
        for (let i = 0; i < files.length; i += 1) {
          setUploadProgress({
            step: 1,
            detail: `Image ${i + 1} of ${total} — shrinking for storage`,
            percent: percent(),
            failed: false,
          });
          compressed.push(await compressFile(files[i]));
          units += 1;
        }
        const batchCount = Math.ceil(compressed.length / BATCH);
        for (let start = 0; start < compressed.length; start += BATCH) {
          setUploadProgress({
            step: 2,
            detail: `Batch ${start / BATCH + 1} of ${batchCount}`,
            percent: percent(),
            failed: false,
          });
          const chunk = compressed.slice(start, start + BATCH);
          const formData = new FormData();
          for (const file of chunk) formData.append("files", file);
          const res = await fetch(`/api/accounts/${id}/images`, {
            method: "POST",
            body: formData,
          });
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            toast.error("Upload failed", err.error?.message || `Could not upload images (batch ${start / BATCH + 1}).`);
          }
          units += chunk.length;
        }
        setUploadProgress({ step: 3, detail: "Updating your gallery", percent: percent(), failed: false });
        await fetchImages();
        units += 1;
        setUploadProgress({
          step: UPLOAD_STEPS.length,
          detail: `${total} image${total === 1 ? "" : "s"} added`,
          percent: 100,
          failed: false,
        });
        window.setTimeout(() => setUploadProgress(null), 1400);
      } catch {
        toast.error("Upload failed", "Something went wrong uploading images.");
        setUploadProgress((p) => (p ? { ...p, failed: true } : p));
      }
    };

  const handleDelete = async (imageId: number) => {
    try {
      const res = await fetch(`/api/accounts/${id}/images/${imageId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        await fetchImages();
      } else {
        const err = await res.json();
        toast.error("Delete failed", err.error?.message || "Could not delete image.");
      }
    } catch {
      toast.error("Delete failed", "Something went wrong deleting the image.");
    }
  };

  const handleSetCover = async (imageId: number) => {
    try {
      const res = await fetch(`/api/accounts/${id}/images/${imageId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isCover: true }),
      });
      if (res.ok) {
        await fetchImages();
      } else {
        const err = await res.json();
        toast.error("Set cover failed", err.error?.message || "Could not set cover image.");
      }
    } catch {
      toast.error("Set cover failed", "Something went wrong.");
    }
  };

  // Back means "where I was", not the game picker: prefer the real
  // history entry the user clicked in from — the register's search,
  // filter and sort live in its URL, so history restores them all.
  // A fresh landing on this page has no in-app history (idx 0); then
  // fall back to this account's own game register, never /fleet.
  const goBack = () => {
    if (typeof window !== "undefined" && (window.history.state?.idx ?? 0) > 0) {
      router.back();
    } else {
      router.push(`/fleet/${account.game}`);
    }
  };

  const coverImage = images.find((img) => img.isCover);

  return (
    <div className="flex flex-col gap-5">
      <PageHeading
        folio="F-05"
        title={account.email.split("@")[0] || "Account"}
        meta={
          archived
            ? "archived · balances intact"
            : `capacity ${account.cars}/${account.capacity} · ${formatNumber(account.coins)} coins`
        }
      />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <BackButton label="Back" onClick={goBack} />
          <div className="mt-2 flex items-center gap-2">
            <span className="plate">
              <span className="plate-text num text-[13px]">{account.email}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(account.email);
                toast.success("Email copied", "It is on your clipboard - paste it wherever you need it.");
              }}
              title="Copy email"
              aria-label="Copy email"
              className="square-btn h-7 w-7"
            >
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                <rect x="9" y="9" width="11" height="11" rx="2.5" />
                <path d="M15 5.5A2.5 2.5 0 0012.5 3h-7A2.5 2.5 0 005.5 15" strokeLinecap="round" />
              </svg>
            </button>
            {archived ? (
              <span className="rounded-full border border-oxblood px-1.5 py-0.5 font-sans text-[9px] font-semibold uppercase tracking-[0.14em] text-oxblood">
                Archived
              </span>
            ) : null}
          </div>
          <p className="num mt-2 text-[10px] text-ink-faint">
            on the books since {new Date(account.createdAt).toLocaleDateString()} · last touched{" "}
            {new Date(account.updatedAt).toLocaleString()}
          </p>
          {account.notes ? (
            <p className="mt-2 max-w-[520px] text-[13px] text-ink-soft">{account.notes}</p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => shell.openEditAccount(account)}>
            Edit
          </Button>
          {archived ? (
            <Button variant="primary" size="sm" onClick={() => void fleet.restoreAccount(account)}>
              Restore
            </Button>
          ) : (
            <>
              {GARAGE_RULES[account.game].hasSlots ? (
                <Button variant="outline" size="sm" onClick={() => shell.openSlotPurchase(account)}>
                  + Unlock 21st slot · 100c
                </Button>
              ) : null}
              <Button
                variant="destructive"
                size="sm"
                onClick={() => {
                  void shell
                    .confirm({
                      title: "Archive this account?",
                      message: `${account.email} is filed away with every balance intact. You can restore it from the archived view at any time.`,
                      confirmLabel: "Archive",
                    })
                    .then((ok) => {
                      if (ok) void fleet.archiveAccount(account);
                    });
                }}
              >
                Archive
              </Button>
            </>
          )}
        </div>
      </div>

    {/* Account Images Gallery */}
    <section className="panel rounded-[20px] p-5">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h2 className="panel-title">Account Images</h2>
        <span className="num text-[10px] text-ink-faint">
          {images.length} {images.length === 1 ? "image" : "images"}
        </span>
      </div>

      <div className="mb-3 flex flex-col gap-2">
        <Uploader
          inputRef={fileInputRef}
          accept="image/*"
          multiple
          variant="fleet"
          disabled={uploading || archived}
          busy={
            uploading && uploadProgress
              ? `${UPLOAD_STEPS[Math.min(uploadProgress.step, UPLOAD_STEPS.length - 1)]}…`
              : null
          }
          label={archived ? "Uploads locked" : "Click to upload images"}
          onFiles={(files) => handleUpload(files)}
        />
        {archived && (
          <span className="text-[10px] text-ink-faint">archived — uploads locked</span>
        )}
        {uploadProgress && (
          <StagedProgress
            variant="fleet"
            steps={UPLOAD_STEPS.map((label, i) => ({
              label,
              detail: i === uploadProgress.step || (i === UPLOAD_STEPS.length - 1 && uploadProgress.step >= UPLOAD_STEPS.length)
                ? uploadProgress.detail
                : undefined,
            }))}
            current={uploadProgress.step}
            status={uploadProgress.failed ? "error" : uploadProgress.step >= UPLOAD_STEPS.length ? "done" : "running"}
            percent={uploadProgress.percent}
          />
        )}
        {uploadProgress?.failed && (
          <button
            type="button"
            onClick={() => setUploadProgress(null)}
            className="self-start text-[11px] font-medium text-ink-soft underline underline-offset-2 hover:text-ink"
          >
            Dismiss
          </button>
        )}
      </div>

      {images.length === 0 ? (
        <div className="panel rounded-[20px] px-6 py-10 text-center text-sm text-ink-faint">
          No images yet. Add car photos to see them here.
        </div>
      ) : (
        <div className="grid items-start gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {images.map((img, index) => (
            <div
              key={img.id}
              className="relative rounded-[16px] overflow-hidden border border-ink bg-background"
            >
              <button
                type="button"
                onClick={() => setViewerIndex(index)}
                aria-label={`View image ${index + 1} of ${images.length}`}
                className="block w-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-racing"
              >
                <img
                  src={img.imageUrl}
                  alt="Account image"
                  className="block h-auto w-full"
                />
              </button>
              {img.isCover && (
                <span className="pointer-events-none absolute top-2 left-2 bg-ink px-1.5 py-0.5 rounded text-[10px] font-bold text-background">
                  Cover
                </span>
              )}
              <button
                type="button"
                onClick={() => handleSetCover(img.id)}
                disabled={img.isCover || archived}
                className="absolute top-2 right-2 p-1 hover:bg-ink hover:text-background transition-colors"
                title={img.isCover ? "Already cover" : "Set as cover image"}
                aria-label={img.isCover ? "Already cover image" : "Set as cover image"}
              >
                {img.isCover ? "★" : "☆"}
              </button>
              <button
                type="button"
                onClick={() => handleDelete(img.id)}
                disabled={archived}
                className="absolute bottom-2 right-2 p-1 hover:bg-oxblood hover:text-background transition-colors"
                title="Delete image"
                aria-label="Delete image"
              >
                ×
              </button>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  const ext = img.imageUrl.split(".").pop() ?? "jpg";
                  const name = `account-${id}-image-${index + 1}.${ext}`;
                  downloadImage(img.imageUrl, name)
                    .then((result) => {
                      if (result === "cancelled") return;
                      toast.success("Saved", `Image ${index + 1} saved to your device.`);
                    })
                    .catch(() => toast.error("Download failed", "Could not save that image."));
                }}
                className="absolute bottom-2 left-2 grid place-items-center p-1 hover:bg-ink hover:text-background transition-colors"
                title="Download image"
                aria-label={`Download image ${index + 1} of ${images.length}`}
              >
                <DownloadIcon className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </section>

    <ImageLightbox
      images={images.map((img) => ({
        src: img.imageUrl,
        alt: "Account image",
        badge: img.isCover ? "Cover" : undefined,
      }))}
      index={viewerIndex}
      onClose={() => setViewerIndex(null)}
      onIndexChange={setViewerIndex}
    />

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="panel rounded-[20px] p-5 lg:col-span-2 min-w-0">
          <div className="mb-4 flex items-baseline justify-between gap-3">
            <h2 className="panel-title">Balances</h2>
            <span className="num text-[10px] text-ink-faint">steppers write straight to the ledger</span>
          </div>

          <div className="grid gap-5 sm:grid-cols-3">
            <Balance
              label="Cash"
              value={account.cash}
              tone="text-ink"
              max={LIMITS.MAX_CASH}
              disabled={archived}
              onMinus={() => void fleet.adjust(account, "cash", -STEPS.cash)}
              onPlus={() => void fleet.adjust(account, "cash", STEPS.cash)}
            />
            <Balance
              label="Coins"
              value={account.coins}
              tone="text-racing"
              max={LIMITS.MAX_COINS}
              disabled={archived}
              onMinus={() => void fleet.adjust(account, "coins", -STEPS.coins)}
              onPlus={() => void fleet.adjust(account, "coins", STEPS.coins)}
            />
            <Balance
              label="Cars"
              value={account.cars}
              tone="text-ink"
              max={account.capacity}
              disabled={archived}
              onMinus={() => void fleet.adjust(account, "cars", -STEPS.cars)}
              onPlus={() => void fleet.adjust(account, "cars", STEPS.cars)}
            />
          </div>

          <div className="mt-6 border-t border-ink pt-6">
            <h3 className="panel-title">Garage capacity</h3>
            <div className="mt-3">
              <CapacityGauge
                cars={account.cars}
                capacity={account.capacity}
                baseSlots={account.baseSlots}
                game={account.game}
              />
            </div>
            {GARAGE_RULES[account.game].hasSlots ? (
              <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
                <Fact label="Base slots" value={String(account.baseSlots)} />
                <Fact label="Coin slot" value={String(account.slots)} tone="text-brass" />
                <Fact
                  label="New garage"
                  value={account.newGarage ? `+${LIMITS.NEW_GARAGE_SLOTS}` : "-"}
                  tone="text-brass"
                />
                <Fact label="Capacity" value={String(account.capacity)} tone="text-racing" />
              </dl>
            ) : (
              <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">
                <Fact label="Car slots" value="none" />
                <Fact label="Models in game" value={String(account.capacity)} tone="text-racing" />
                <Fact label="Per model" value="one only" tone="text-brass" />
              </dl>
            )}
            <p className="mt-3 text-[11px] leading-snug text-ink-faint">
              {GARAGE_RULES[account.game].hasSlots
                ? `CPM2 garage: ${LIMITS.BASE_CAR_SLOTS} free slots, the 21st for ${LIMITS.SLOT_COST_COINS} coins, plus ${LIMITS.NEW_GARAGE_SLOTS} more with the ${LIMITS.NEW_GARAGE_PRICE} garage.`
                : "CPM1 has no car slots - every model in the game can be owned, but only one of each."}
            </p>
          </div>
        </section>

        <div className="flex min-w-0 flex-col gap-4">
          <section className="panel rounded-[20px] p-5">
            <h2 className="label-caps mb-4">Credentials</h2>
            <PasswordCell accountId={account.id} />
            <p className="mt-3 text-[11px] leading-snug text-ink-faint">
              Reveals are written to the activity log and the password re-masks itself after 10 seconds.
            </p>
          </section>

          <section className="panel rounded-[20px] p-5">
            <h2 className="label-caps mb-4">Coin ledger</h2>
            <dl className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between gap-2">
                <dt className="text-[12px] text-ink-soft">Balance</dt>
                <dd className="num text-[12px] text-ink">{formatNumber(freeCoins)}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <dt className="text-[12px] text-ink-soft">Locked in slots</dt>
                <dd className="num text-[12px] text-brass">{formatNumber(slotValue)}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <dt className="text-[12px] text-ink-soft">Spent on cars</dt>
                <dd className="num text-[12px] text-brass">{formatNumber(account.coinsSpentOnCars)}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-2 border-t border-ink pt-2">
                <dt className="text-[12px] font-semibold text-ink">Spendable</dt>
                <dd className="num text-[12px] font-semibold text-racing">{formatNumber(spendable)}</dd>
              </div>
            </dl>
            {!archived ? (
              <p className="mt-4 border-t border-ink pt-3 text-[11px] leading-snug text-ink-faint">
                {!GARAGE_RULES[account.game].hasSlots
                  ? "CPM1 has no car slots - there is nothing to buy, every model in the game fits once."
                  : spendable >= LIMITS.SLOT_COST_COINS
                    ? `${formatNumber(spendable)} coins are spendable - “+ Unlock 21st slot” above turns them into garage space.`
                    : `You need ${LIMITS.SLOT_COST_COINS} coins to unlock the 21st slot for this account.`}
              </p>
            ) : null}
          </section>
        </div>
      </div>

      <GaragePanel
        key={account.id}
        account={account}
        readOnly={archived}
        onChanged={() => void fleet.refresh(true)}
      />

      {GARAGE_RULES[account.game].hasSlots ? (
        <section className="panel rounded-[20px] p-5">
          <TrophyCabinet accountId={account.id} readOnly={archived} onChanged={() => void fleet.refresh(true)} />
        </section>
      ) : null}

      <section>
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 className="panel-title">History</h2>
          <span className="num text-[10px] text-ink-faint">
            {history.length} {history.length === 1 ? "entry" : "entries"}
          </span>
        </div>
        {history.length === 0 ? (
          <div className="panel rounded-[20px] px-6 py-10 text-center text-sm text-ink-faint">
            No entries for this account yet.
          </div>
        ) : (
          <ActivityFeed events={history} />
        )}
      </section>
    </div>
  );
}

function Balance({
  label,
  value,
  tone,
  max,
  disabled,
  onMinus,
  onPlus,
}: {
  label: string;
  value: number;
  tone: string;
  max: number;
  disabled: boolean;
  onMinus: () => void;
  onPlus: () => void;
}) {
  return (
    <div>
      <span className="label-caps">{label}</span>
      <div className="mt-1.5 flex items-center justify-end gap-1.5">
        <button
          type="button"
          onClick={onMinus}
          disabled={disabled || value <= 0}
          aria-label={`Reduce ${label.toLowerCase()}`}
          className="square-btn h-6 w-6"
        >
          −
        </button>
        <span className={`num min-w-[92px] text-right text-[19px] font-semibold tracking-[-0.03em] ${tone}`}>
          {formatNumber(value)}
        </span>
        <button
          type="button"
          onClick={onPlus}
          disabled={disabled || value >= max}
          aria-label={`Increase ${label.toLowerCase()}`}
          className="square-btn h-6 w-6"
        >
          +
        </button>
      </div>
      <p className="num mt-1 text-right text-[10px] text-ink-faint">max {formatNumber(max)}</p>
    </div>
  );
}

function Fact({ label, value, tone = "text-ink" }: { label: string; value: string; tone?: string }) {
  return (
    <div>
      <dt className="label-caps">{label}</dt>
      <dd className={`num mt-1 text-[13px] ${tone}`}>{value}</dd>
    </div>
  );
}
