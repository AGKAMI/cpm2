"use client";

/**
 * FLEET LEDGER — quick chat over Gemini's vehicle log.
 *
 * Type "which account has a Chrysler 300C" → Gemini answers from its log
 * (every account image analyzed so far) and every account holding a matching
 * vehicle comes back as a card with an "Open account" jump.
 *
 * Chat surface details:
 * - Message thread (user bubbles right, assistant left with a spark avatar).
 * - Typing indicator while the fleet routes the question.
 * - Account cards carry the account label (notes → email), the logged
 *   vehicle and description, and a direct link to the account detail page.
 * - Composer pinned in the Modal footer, Enter submits.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { api } from "@/lib/client";

type FleetMatch = {
  accountId: number;
  email: string;
  notes: string;
  game: string;
  vehicleName: string;
  description: string;
};

type ChatMessage = {
  id: number;
  role: "user" | "assistant";
  text: string;
  matches?: FleetMatch[];
  matchCount?: number;
};

type VehicleChatProps = {
  open: boolean;
  onClose: () => void;
  game: string;
};

const SUGGESTIONS = [
  "Which account has a Chrysler 300C?",
  "Who has the SUBUWU-wrapped car?",
  "Which account has a blue BMW M3?",
  "Find the account with the gold Koenigsegg.",
];

/** Notes are the human label KAMI typed into the fleet; emails are the fallback. */
function accountLabel(match: FleetMatch): string {
  const note = match.notes.trim();
  return note.length > 0 ? note : match.email;
}

function TypingDots() {
  return (
    <span className="inline-flex items-center gap-1" aria-label="Fleet is checking">
      <span className="chat-dot h-1.5 w-1.5 rounded-full bg-current" />
      <span className="chat-dot h-1.5 w-1.5 rounded-full bg-current [animation-delay:150ms]" />
      <span className="chat-dot h-1.5 w-1.5 rounded-full bg-current [animation-delay:300ms]" />
    </span>
  );
}

function FleetAvatar() {
  return (
    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
        <path d="M12 2l1.9 5.8L20 9.7l-5 3.6 1.8 5.7L12 16l-4.8 3 .8-5.7-4-3.6 5.1-1.9L12 2z" />
      </svg>
    </div>
  );
}

function AccountCard({ match, onOpen }: { match: FleetMatch; onOpen: () => void }) {
  return (
    <div className="mt-2 flex items-center gap-3 rounded-md border border-border bg-background p-3">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
        {accountLabel(match).slice(0, 2).toUpperCase()}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">{accountLabel(match)}</p>
        <p className="truncate text-xs text-muted-foreground">
          {match.vehicleName || "UNKNOWN"}
          {match.description ? ` — ${match.description}` : ""}
        </p>
      </div>
      <Button
        variant="outline"
        size="sm"
        onClick={onOpen}
        className="shrink-0 transition-transform duration-160 ease-out active:scale-[0.97]"
      >
        Open
        <span aria-hidden className="ml-1">→</span>
      </Button>
    </div>
  );
}

export function VehicleChatModal({ open, onClose, game }: VehicleChatProps) {
  const router = useRouter();
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const questionRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const nextId = useRef(1);

  const openAccount = useCallback(
    (id: number) => {
      onClose();
      router.push(`/accounts/${id}`);
    },
    [router, onClose],
  );

  const ask = useCallback(
    async (text: string) => {
      const q = text.trim();
      if (!q || loading) return;
      setMessages((prev) => [...prev, { id: nextId.current++, role: "user", text: q }]);
      setQuestion("");
      setLoading(true);
      try {
        const res = await api.fleetAsk(q);
        setMessages((prev) => [
          ...prev,
          {
            id: nextId.current++,
            role: "assistant",
            text: res.answer,
            matches: res.matches ?? [],
            matchCount: res.matchedCount,
          },
        ]);
      } catch (err) {
        setMessages((prev) => [
          ...prev,
          {
            id: nextId.current++,
            role: "assistant",
            text:
              err instanceof Error
                ? err.message
                : "The fleet couldn't answer — try again in a moment.",
          },
        ]);
      } finally {
        setLoading(false);
      }
    },
    [loading],
  );

  // Keep the newest message in view.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, loading]);

  useEffect(() => {
    if (open && questionRef.current) questionRef.current.focus();
  }, [open]);

  const composer = useMemo(
    () => (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(question);
        }}
        className="flex items-center gap-2"
      >
        <input
          ref={questionRef}
          value={question}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQuestion(e.target.value)}
          placeholder="Ask which account has a car…"
          disabled={loading}
          className="h-10 flex-1 rounded-md border border-border bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none disabled:opacity-60"
        />
        <Button
          type="submit"
          disabled={loading || !question.trim()}
          className="h-10 shrink-0 transition-transform duration-160 ease-out active:scale-[0.97]"
        >
          {loading ? (
            <TypingDots />
          ) : (
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
          {loading ? "Checking" : "Ask"}
        </Button>
      </form>
    ),
    [question, loading, ask],
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Fleet chat"
      subtitle={`${game.toUpperCase()} · every logged vehicle across ${messages.length || 0} question${messages.length === 1 ? "" : "s"}`}
      width="max-w-xl"
      footer={composer}
    >
      <div ref={scrollRef} className="flex h-[52vh] flex-col gap-4 overflow-y-auto pr-1">
        {/* Greeting + suggestion chips on a fresh chat */}
        {messages.length === 0 ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-start gap-2.5">
              <FleetAvatar />
              <div className="rounded-[1.25rem] rounded-tl-md bg-muted px-4 py-3 text-sm text-foreground">
                <p className="font-medium">Ask the fleet.</p>
                <p className="mt-1 text-muted-foreground">
                  I check every logged garage image across your accounts. Name a
                  car, a colour, a livery: I&apos;ll point at the account and open
                  it.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 pl-10">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void ask(s)}
                  disabled={loading}
                  className="rounded-full border border-border bg-background px-3 py-1.5 text-xs text-muted-foreground transition-colors duration-160 hover:border-primary hover:text-primary disabled:opacity-60"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {messages.map((msg) =>
          msg.role === "user" ? (
            <div key={msg.id} className="chat-msg flex justify-end">
              <div className="max-w-[80%] rounded-[1.25rem] rounded-br-md bg-primary px-4 py-2.5 text-sm text-primary-foreground">
                {msg.text}
              </div>
            </div>
          ) : (
            <div key={msg.id} className="chat-msg flex items-start gap-2.5">
              <FleetAvatar />
              <div className="min-w-0 max-w-[85%] rounded-[1.25rem] rounded-tl-md bg-muted px-4 py-3 text-sm text-foreground">
                <p className="whitespace-pre-wrap">{msg.text}</p>
                {msg.matches && msg.matches.length > 0 ? (
                  <div className="mt-2">
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      {msg.matches.length} account{msg.matches.length === 1 ? "" : "s"} hold this
                    </p>
                    {msg.matches.map((m) => (
                      <AccountCard key={m.accountId} match={m} onOpen={() => openAccount(m.accountId)} />
                    ))}
                  </div>
                ) : null}
                {msg.matchCount != null && msg.matchCount > 0 && (!msg.matches || msg.matches.length === 0) ? (
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    No account in the log is named that — {msg.matchCount} logged vehicles checked.
                  </p>
                ) : null}
              </div>
            </div>
          ),
        )}

        {loading ? (
          <div className="chat-msg flex items-start gap-2.5">
            <FleetAvatar />
            <div className="rounded-[1.25rem] rounded-tl-md bg-muted px-4 py-3 text-sm text-muted-foreground">
              <TypingDots />
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
