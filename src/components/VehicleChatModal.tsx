"use client";

/**
 * FLEET LEDGER — quick chat over Gemini's vehicle log.
 *
 * Type "which account has a Chrysler 300C" → Gemini answers from its log
 * (every account image analyzed so far), names the account(s) and offers
 * tap-through links. Runs a catch-up analysis first so the answer never
 * comes from a stale log.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { api } from "@/lib/client";

type VehicleChatProps = {
  open: boolean;
  onClose: () => void;
  game: string;
};

export function VehicleChatModal({ open, onClose, game }: VehicleChatProps) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [loading, setLoading] = useState(false);
  const [accountLinkIds, setAccountLinkIds] = useState<number[]>([]);
  const questionRef = useRef<HTMLInputElement | null>(null);

  const ask = useCallback(async () => {
    if (!question.trim() || loading) return;
    const q = question;
    setLoading(true);
    try {
      const res = await api.fleetAsk(q);
      setAnswer(res.answer);
      setAccountLinkIds(res.accountId ? [res.accountId] : []);
    } catch (err) {
      setAnswer(
        err instanceof Error ? err.message : "Gemini couldn't answer — try again in a moment.",
      );
    } finally {
      setLoading(false);
    }
  }, [question, loading]);

  useEffect(() => {
    if (questionRef.current) questionRef.current.focus();
  }, [open]);

  return (
    <Modal open={open} onClose={onClose} title="Vehicle chat" subtitle={game.toUpperCase()}>
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Ask which account holds any vehicle Gemini has logged from your account images.
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void ask();
          }}
          className="space-y-2"
        >
          <input
            ref={questionRef}
            placeholder="e.g. which account has a Chrysler 300C with a demon design?"
            value={question}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQuestion(e.target.value)}
            disabled={loading}
          />
          <Button type="submit" disabled={loading || !question.trim()}>
            {loading ? "Asking…" : "Ask"}
          </Button>
        </form>

        {answer ? (
          <div className="rounded-lg border border-border bg-muted p-3 text-sm">
            <p className="whitespace-pre-wrap">{answer}</p>
            {accountLinkIds.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-2">
                <p className="text-xs text-muted-foreground">Tap to open:</p>
                {accountLinkIds.map((id) => (
                  <Button
                    key={id}
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onClose();
                      void window.location.assign(`/fleet/${game}?view=archived&acc=${id}`);
                    }}
                  >
                    Account #{id}
                  </Button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}