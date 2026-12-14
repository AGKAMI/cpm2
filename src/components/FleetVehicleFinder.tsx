"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";

type Match = {
  imageId: number;
  accountId: number;
  accountLabel: string;
  game: string;
  vehicleName: string;
  description: string;
  designNotes: string;
  confidence: number | null;
  imageUrl: string;
};

type Message = { role: "user" | "assistant"; text: string; matches?: Match[] };

export function FleetVehicleFinder() {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ analyzed: number; pending: number; failed: number } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const refresh = () => {
      fetch("/api/accounts/ask", { cache: "no-store" })
        .then((response) => response.json())
        .then((data) => {
          if (alive && !data.error) setStatus(data);
        })
        .catch(() => undefined);
    };
    refresh();
    const timer = window.setInterval(refresh, 15_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [open]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = question.trim();
    if (text.length < 3 || busy) return;
    setQuestion("");
    setError("");
    setMessages((items) => [...items, { role: "user", text }]);
    setBusy(true);
    try {
      const response = await fetch("/api/accounts/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: text }),
      });
      const data = await response.json();
      if (!response.ok || data.error) throw new Error(data.error?.message ?? "I couldn't search your fleet right now.");
      setMessages((items) => [...items, { role: "assistant", text: data.answer, matches: data.matches ?? [] }]);
      setStatus((current) => current ? { ...current, analyzed: data.indexedImages ?? current.analyzed } : current);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-24 right-4 z-40 flex items-center gap-2 rounded-full border border-blueprint bg-ink px-4 py-3 text-sm font-semibold text-background shadow-xl transition hover:-translate-y-0.5 hover:bg-blueprint sm:right-7"
        aria-label="Ask Gemini to find a vehicle in your accounts"
      >
        <span aria-hidden="true">✦</span> Find a vehicle
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="vehicle-finder-title" className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-t-[24px] border border-border bg-background shadow-2xl sm:rounded-[24px]">
            <header className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-blueprint">Gemini · Fleet Ledger</p>
                <h2 id="vehicle-finder-title" className="mt-1 text-lg font-semibold text-foreground">Find a vehicle</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  {status ? `${status.analyzed} photos indexed${status.pending ? ` · ${status.pending} waiting` : ""}` : "Loading your photo index…"}
                </p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="grid h-9 w-9 place-items-center rounded-full border border-border text-xl text-muted-foreground hover:text-foreground" aria-label="Close vehicle finder">×</button>
            </header>
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4" aria-live="polite">
              {messages.length === 0 && (
                <div className="rounded-2xl border border-border bg-panel p-4 text-sm leading-6 text-muted-foreground">
                  Ask about a car or its design — for example, <span className="text-foreground">“Which account has the Chrysler 300C with the Demon-style build?”</span>
                  {status?.analyzed === 0 && status.pending > 0 && <p className="mt-3 text-xs">Your existing photos are waiting for background analysis. Newly uploaded photos are also queued automatically.</p>}
                  {status?.failed ? <p className="mt-2 text-xs">{status.failed} photo{status.failed === 1 ? "" : "s"} need a retry because analysis failed.</p> : null}
                </div>
              )}
              {messages.map((message, index) => (
                <div key={`${index}-${message.role}`} className={message.role === "user" ? "ml-8 rounded-2xl rounded-br-sm bg-ink px-4 py-3 text-sm text-background" : "mr-4 rounded-2xl rounded-bl-sm border border-border bg-panel px-4 py-3 text-sm leading-6 text-foreground"}>
                  <p className="whitespace-pre-wrap">{message.text}</p>
                  {message.matches?.map((match) => (
                    <Link key={match.imageId} href={`/accounts/${match.accountId}`} onClick={() => setOpen(false)} className="mt-3 flex gap-3 rounded-xl border border-border bg-background p-2 transition hover:border-blueprint">
                      <img src={match.imageUrl} alt={match.vehicleName} className="h-16 w-24 shrink-0 rounded-lg object-cover" />
                      <span className="min-w-0 self-center">
                        <span className="block truncate text-xs font-semibold text-foreground">{match.vehicleName}</span>
                        <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">{match.accountLabel} · {match.game.toUpperCase()} · account #{match.accountId}</span>
                        <span className="mt-1 block line-clamp-2 text-[10px] leading-4 text-muted-foreground">{match.designNotes || match.description}</span>
                      </span>
                    </Link>
                  ))}
                </div>
              ))}
              {busy && <p className="text-xs text-muted-foreground">Checking your analysed vehicles…</p>}
              {error && <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">{error}</p>}
            </div>
            <form onSubmit={submit} className="flex gap-2 border-t border-border p-4">
              <input value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={500} placeholder="Describe the car or design…" className="min-w-0 flex-1 rounded-full border border-border bg-background px-4 py-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-blueprint" aria-label="Describe a vehicle to find" />
              <button type="submit" disabled={busy || question.trim().length < 3} className="rounded-full bg-blueprint px-5 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45">{busy ? "…" : "Ask"}</button>
            </form>
          </section>
        </div>
      )}
    </>
  );
}
