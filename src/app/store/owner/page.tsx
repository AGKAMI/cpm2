/** VANTA GARAGE — owner dashboard (Telegram Mini App).
 * /store/owner
 * Owner-only: gated by STORE_ADMIN_TELEGRAM_ID env var.
 * Add / remove admins, view store stats.
 */

"use client";



import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { StoreShell } from "@/components/StoreShell";
import { PageHeading } from "@/components/PageHeading";
import { OwnerSkeleton } from "@/components/skeleton";
import { Button } from "@/components/ui/Button";
import { confirmAction } from "@/components/ui/ConfirmDialog";
import { Field, TextInput } from "@/components/ui/Field";
import { vantaApi, type VantaAdminRecord } from "@/lib/store/client";
import { useToast } from "@/components/ui/Toaster";
import { Toast } from "@/components/ui/Toast";
import { StarIcon } from "@/components/StarIcon";

type AdminRow = VantaAdminRecord & { formattedId: string };

export default function OwnerPage() {
  const router = useRouter();
  const toast = useToast();
  const [admins, setAdmins] = useState<AdminRow[]>([]);

  // Force kick: non-owner users are redirected to the store home
  useEffect(() => {
    const checkOwner = async () => {
      const initData =
        typeof window !== "undefined" && typeof window.Telegram !== "undefined"
          ? window.Telegram.WebApp?.initData ?? ""
          : "";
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
        if (!data?.isOwner) router.push("/store");
      } catch {
        router.push("/store");
      }
    };
    checkOwner();
  }, [router]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [newId, setNewId] = useState("");
  const [newNickname, setNewNickname] = useState("");
  const [ownerStats, setOwnerStats] = useState<{
    totalCustomers: number;
    totalOrders: number;
    totalRevenueCents: number;
    totalAdmins: number;
    totalProducts: number;
    verifiedOrders: number;
    starsOrders: number;
    starsEarned: number;
    starsHeld: number;
    starsAvailable: number;
    starsRevenueCents: number;
  } | null>(null);

  useEffect(() => {
    loadAdmins();
    loadOwnerStats();
  }, []);

  async function loadOwnerStats() {
    try {
      const res = await vantaApi.ownerStats();
      setOwnerStats(res);
    } catch {
      // Owner stats non-fatal
    }
  }

  async function loadAdmins() {
    setLoading(true);
    try {
      const res = await vantaApi.adminAdmins();
      setAdmins((res.admins ?? []).map((a: VantaAdminRecord) => ({ ...a, formattedId: `tg_${a.telegramUserId}` })));
    } catch (err) {
      toast.error("Failed to load admins.", err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!newId.trim()) {
      toast.error("Enter a Telegram user ID.");
      return;
    }
    setSaving(true);
    try {
      await vantaApi.createAdmin({ telegramUserId: newId.trim(), telegramUsername: "", nickname: newNickname.trim() });
      // The promotion DM is sent server-side by POST /api/store/admin/admins.
      // This page used to also call the server notification module directly
      // from the browser, where the bot token can never exist — the DM it
      // "sent" only ever threw into the fallback toast.
      toast.success("Admin added.", "They’ve been notified via Telegram.");
      setNewId("");
      setNewNickname("");
      await loadAdmins();
    } catch (err) {
      toast.error("Failed to add admin.", err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove(telegramUserId: string) {
    if (!(await confirmAction("Remove this admin?", { confirmLabel: "Remove", danger: true }))) return;
    setSaving(true);
    try {
      await vantaApi.deleteAdmin(telegramUserId);
      toast.success("Admin removed.");
      await loadAdmins();
    } catch (err) {
      toast.error("Failed to remove admin.", err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  }

  if (loading)
    return (
      <StoreShell>
        <PageHeading folio="OW" title="Owner Dashboard" backHref="/store/admin" />
        <OwnerSkeleton />
      </StoreShell>
    );

  return (
      <StoreShell>
        <PageHeading folio="OW" title="Owner Dashboard" backHref="/store/admin" />
        {ownerStats && (
          <section className="mb-6">
            <h3 className="text-xs font-semibold text-foreground uppercase tracking-[0.15em] mb-3">Store Stats</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <OwnerStatCard label="Customers" value={String(ownerStats.totalCustomers)} />
              <OwnerStatCard label="Total Orders" value={String(ownerStats.totalOrders)} />
              <OwnerStatCard label="Admins" value={String(ownerStats.totalAdmins)} />
              <OwnerStatCard label="Products Live" value={String(ownerStats.totalProducts)} />
              <OwnerStatCard label="Paid Orders" value={String(ownerStats.verifiedOrders)} />
            </div>
          </section>
        )}

        {ownerStats && (
          <section className="mb-6">
            <h3 className="text-xs font-semibold text-foreground uppercase tracking-[0.15em] mb-3 flex items-center gap-1.5">
              Telegram Stars <StarIcon className="w-3.5 h-3.5" />
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <OwnerStatCard label="Stars Earned" value={String(ownerStats.starsEarned)} />
              <OwnerStatCard label="Withdrawable (21d+)" value={String(ownerStats.starsAvailable)} />
              <OwnerStatCard label="Held (<21 days)" value={String(ownerStats.starsHeld)} />
              <OwnerStatCard label="Stars Orders" value={String(ownerStats.starsOrders)} />
            </div>
            <p className="text-[11px] text-muted-foreground mt-3">
              Earned Stars sit in the bot balance. Withdraw via Fragment to TON once
              1,000+ Stars are 21+ days old (~$0.013/Star), or spend them as Telegram Ads credit.
            </p>
          </section>
        )}

        {/* Add admin */}
        <section className="panel rounded-xl border border-border p-6 mb-8">
          <h3 className="text-sm font-semibold text-foreground mb-4">Add admin</h3>
          <p className="text-[11px] text-muted-foreground mb-4">
            Enter the Telegram user ID of someone you want to make an admin, plus a
            nickname for them. Their actual Telegram name is pulled automatically
            from their profile via their ID. Admins can manage products, pricing, and
            orders - but cannot add or remove other admins.
          </p>
          <form onSubmit={handleAdd} className="grid gap-3 sm:grid-cols-3">
            <Field label="Telegram user ID" hint="numbers only">
              <TextInput
                id="new-admin-id"
                value={newId}
                onChange={(e) => setNewId(e.target.value)}
                placeholder="e.g. 123456789"
                className="flex-1"
              />
            </Field>
            <Field label="Nickname" hint="optional">
              <TextInput
                id="new-admin-nickname"
                value={newNickname}
                onChange={(e) => setNewNickname(e.target.value)}
                placeholder="e.g. Chief, Madala, Bro"
                className="flex-1"
              />
            </Field>
            <Button type="submit" variant="primary" disabled={saving || !newId.trim()}>
              {saving ? "Adding…" : "Add admin"}
            </Button>
          </form>
        </section>

        {/* Admin list */}
        <section className="space-y-3">
          <div className="flex items-baseline justify-between mb-4">
            <h3 className="text-sm font-semibold text-foreground">Admins</h3>
            <span className="text-xs text-muted-foreground">{admins.length}</span>
          </div>

          {admins.length === 0 ? (
            <p className="text-muted-foreground">No admins yet. You are the only owner.</p>
          ) : (
            <div className="grid gap-2">
              {admins.map((a) => (
                <article
                  key={a.id}
                  className="panel rounded-xl border border-border p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                >
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-mono text-muted-foreground">{a.formattedId}</span>
                    {a.role === "owner" && (
                      <span className="text-[10px] uppercase tracking-[0.15em] text-primary border border-primary px-2 py-0.5 rounded">owner</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    {/* Set nickname wins; otherwise the live Telegram handle */}
                    {a.nickname ? (
                      a.nickname
                    ) : a.telegramUsername ? (
                      <span className="text-ink-faint">@{a.telegramUsername}</span>
                    ) : (
                      "-"
                    )}
                    <AdminStatusDot lastSeen={a.lastSeen} />
                    <span className="text-ink-faint">· {a.role}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleRemove(a.telegramUserId)}
                      disabled={saving || a.role === "owner"}
                    >
                      Remove
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <Toast />

        <div className="mt-8">
          <Button variant="outline" onClick={() => router.push("/store/admin")}>
            Back to admin
          </Button>
        </div>
      </StoreShell>
  );
}

function OwnerStatCard({ label, value }: { label: string; value: string }) {
  return (
    <article className="panel rounded-xl border border-border p-5">
      <p className="text-[10px] text-muted-foreground uppercase tracking-[0.15em]">{label}</p>
      <p className="text-xl font-bold text-foreground mt-1">{value}</p>
    </article>
  );
}

/** Admin presence dot: pulsing green = online (seen within last 5 min), static red = offline. */
function AdminStatusDot({ lastSeen }: { lastSeen: string | null }) {
  const online = isAdminOnline(lastSeen);
  return (
    <span
      className="flex items-center gap-1 text-[10px] font-semibold"
      title={online ? "Online" : "Offline"}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${online ? "bg-green-500 animate-pulse" : "bg-red-500"}`}
        aria-hidden="true"
      />
      {online ? "online" : "offline"}
    </span>
  );
}

/** An admin is "online" if they've sent a heartbeat within the last 5 minutes. */
function isAdminOnline(lastSeen: string | null): boolean {
  if (!lastSeen) return false;
  const fiveMinAgo = Date.now() - 5 * 60 * 1000;
  return new Date(lastSeen).getTime() > fiveMinAgo;
}
