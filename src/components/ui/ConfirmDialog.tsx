"use client";

/**
 * In-app confirmation for destructive / irreversible actions.
 *
 * Replaces window.confirm(), which is not implemented inside the
 * Telegram WebView (Telegram offers WebApp.showConfirm precisely because
 * native JS popups don't exist there): inside the mini app every
 * window.confirm() silently answers "no", so admin buttons like Delete
 * appeared to do nothing at all. This dialog renders identically in
 * Telegram, mobile browsers and desktop.
 *
 * Usage:  if (!(await confirmAction("Delete this promotion?"))) return;
 * The host is mounted once in StoreShell; the promise resolves true on
 * confirm and false on cancel, dismissal, or if no host answered.
 */

import { useEffect, useRef, useState } from "react";
import { Modal } from "./Modal";
import { Button } from "./Button";

const CONFIRM_EVENT = "vanta-confirm-action";

type ConfirmRequest = {
  message: string;
  confirmLabel: string;
  danger: boolean;
  resolve: (answer: boolean) => void;
};

export type ConfirmOptions = {
  /** Confirm-button label (default "Confirm"). */
  confirmLabel?: string;
  /** Style the confirm button as destructive (deletes). */
  danger?: boolean;
};

export function confirmAction(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const request: ClaimedConfirmRequest = {
      message,
      confirmLabel: options.confirmLabel ?? "Confirm",
      danger: options.danger ?? false,
      resolve,
    };
    window.dispatchEvent(new CustomEvent<ConfirmRequest>(CONFIRM_EVENT, { detail: request }));
    // No host mounted (a surface outside StoreShell): never leave the
    // caller hanging — answer "no" on the next tick, unless the host
    // already claimed the request synchronously.
    setTimeout(() => {
      if (!request.claimed) resolve(false);
    }, 0);
  });
}

// The detail object carries a non-serialisable resolver; `claimed` marks
// that the host took the request so the fallback above stays quiet.
type ClaimedConfirmRequest = ConfirmRequest & { claimed?: boolean };

export function ConfirmHost() {
  const [pending, setPending] = useState<ConfirmRequest | null>(null);
  const pendingRef = useRef<ConfirmRequest | null>(null);

  useEffect(() => {
    const onRequest = (event: Event) => {
      const request = (event as CustomEvent<ClaimedConfirmRequest>).detail;
      if (!request) return;
      request.claimed = true;
      // One dialog at a time: a superseded request answers "no".
      pendingRef.current?.resolve(false);
      pendingRef.current = request;
      setPending(request);
    };
    window.addEventListener(CONFIRM_EVENT, onRequest);
    return () => window.removeEventListener(CONFIRM_EVENT, onRequest);
  }, []);

  const answer = (value: boolean) => {
    pendingRef.current?.resolve(value);
    pendingRef.current = null;
    setPending(null);
  };

  return (
    <Modal
      open={pending !== null}
      onClose={() => answer(false)}
      title="Please confirm"
      width="max-w-md"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => answer(false)}>
            Cancel
          </Button>
          <Button
            variant={pending?.danger ? "destructive" : "primary"}
            onClick={() => answer(true)}
          >
            {pending?.confirmLabel ?? "Confirm"}
          </Button>
        </div>
      }
    >
      <p className="text-sm text-foreground">{pending?.message}</p>
    </Modal>
  );
}
