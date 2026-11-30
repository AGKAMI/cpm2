"use client";

import { useEffect, useState, useCallback } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";

/**
 * VANTA GARAGE — Notification bell.
 * Fetches unread count from /api/store/customers/[id]/notifications/list.
 * Clicking the bell opens the notifications MODAL (no separate page);
 * rows mark themselves read, and the footer marks all as read.
 * Falls back to localStorage only if the API is unreachable.
 */

interface Notification {
  id: number;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  relatedProductId?: number;
  relatedOrderId?: string;
  createdAt: string;
}

export function NotificationBell() {
  const [unread, setUnread] = useState<number>(0);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);

  const customerId =
    typeof window !== "undefined"
      ? Number(localStorage.getItem("vanta_customer_id") || "0")
      : 0;

  const fetchNotifications = useCallback(async () => {
    if (!customerId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLoading(false);
      return;
    }
    try {
      const res = await fetch(
        `/api/store/customers/${customerId}/notifications/list`,
        { credentials: "include", cache: "no-store" }
      );
      if (res.ok) {
        const data = await res.json();
        setNotifications(data.notifications || []);
        setUnread(data.unreadCount || 0);
      } else {
        const stored = localStorage.getItem("vanta_notifications_unread");
        setUnread(stored ? parseInt(stored, 10) || 0 : 0);
      }
    } catch {
      const stored = localStorage.getItem("vanta_notifications_unread");
      setUnread(stored ? parseInt(stored, 10) || 0 : 0);
    } finally {
      setLoading(false);
    }
  }, [customerId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchNotifications();
  }, [fetchNotifications]);

  const markAllRead = useCallback(async () => {
    if (!customerId) return;
    try {
      const res = await fetch(
        `/api/store/customers/${customerId}/notifications/read-all`,
        {
          method: "PATCH",
          credentials: "include",
        }
      );
      if (res.ok) {
        setUnread(0);
        setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
        localStorage.setItem("vanta_notifications_unread", "0");
      }
    } catch {
      setUnread(0);
      localStorage.setItem("vanta_notifications_unread", "0");
    }
  }, [customerId]);

  const markOneRead = useCallback(
    async (id: number) => {
      if (!customerId) return;
      try {
        await fetch(
          `/api/store/customers/${customerId}/notifications/${id}/read`,
          {
            method: "PATCH",
            credentials: "include",
          },
        );
        setNotifications((prev) =>
          prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
        );
        setUnread((prev) => {
          const next = Math.max(0, prev - 1);
          localStorage.setItem("vanta_notifications_unread", String(next));
          return next;
        });
      } catch {
        // Non-fatal
      }
    },
    [customerId],
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="relative flex h-11 w-11 items-center justify-center rounded-full border border-border bg-background text-ink-soft transition-colors hover:border-gold hover:text-gold disabled:opacity-50"
        aria-label="Notifications"
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={loading}
      >
        <svg
          className="h-5 w-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {unread > 0 && (
          <span
            className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full border-2 border-background bg-destructive text-[9px] font-bold text-background"
            aria-label={`${unread} unread`}
          >
            {unread > 9 ? "9+" : unread}
          </span>
        )}
        {loading && (
          <span className="absolute -right-2 -top-2 h-2 w-2 animate-pulse rounded-full bg-primary" />
        )}
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Notifications"
        subtitle={
          notifications.length === 0
            ? undefined
            : `${notifications.length} total · ${unread} unread`
        }
        width="max-w-lg"
        footer={
          notifications.length > 0 ? (
            <Button
              variant="outline"
              size="sm"
              onClick={markAllRead}
              disabled={unread === 0}
            >
              Mark all as read
            </Button>
          ) : undefined
        }
      >
        {notifications.length === 0 ? (
          <p className="py-6 text-center text-sm text-ink-soft">
            {customerId
              ? "No notifications yet."
              : "Sign in to see your notifications."}
          </p>
        ) : (
          <ul className="flex flex-col overflow-hidden rounded-2xl border border-border">
            {notifications.map((n) => (
              <li key={n.id} className="border-b border-border last:border-b-0">
                <button
                  type="button"
                  onClick={() => markOneRead(n.id)}
                  disabled={n.isRead}
                  className={`w-full px-4 py-3 text-left transition-colors ${
                    n.isRead
                      ? "cursor-default text-muted-foreground"
                      : "cursor-pointer text-foreground hover:bg-secondary"
                  }`}
                >
                  <span className="mb-1 flex items-start justify-between gap-3">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      {!n.isRead && (
                        <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-gold" />
                      )}
                      {n.title}
                    </span>
                    <span className="shrink-0 text-[10px] text-ink-faint">
                      {new Date(n.createdAt).toLocaleDateString()}
                    </span>
                  </span>
                  <span className="block text-xs leading-5 text-ink-soft">
                    {n.message}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </>
  );
}
