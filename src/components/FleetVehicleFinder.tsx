"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { isFleetPhotoSearchContinuation } from "@/lib/fleet-image-matching";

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
  partialMatch?: boolean;
};
type AccountMatch = { accountId: number; accountLabel: string; game: string; archived: boolean };
type Message = { role: "user" | "assistant"; text: string; matches?: Match[]; accounts?: AccountMatch[]; searchId?: string; photoQuery?: string; hasMore?: boolean };
type PhotoSearchState = { query: string; searchId: string; excludedImageIds: number[]; shownImageIds: number[] };

const progressMessages = [
  "Understanding what you’re looking for…",
  "Searching indexed photos across all your accounts…",
  "Matching image details and preparing previews…",
];

function FleetMatchImage({ match }: { match: Match }) {
  const [failed, setFailed] = useState(false);
  if (!match.imageUrl || failed) {
    return (
      <div className="flex aspect-video w-full items-center justify-center bg-panel px-5 text-center text-xs text-muted-foreground" role="img" aria-label="Photo unavailable; the saved description is still searchable">
        Photo unavailable — the saved description is still searchable.
      </div>
    );
  }
  return (
    <a href={match.imageUrl} target="_blank" rel="noreferrer" aria-label={`Open full-size photo for ${match.vehicleName || "matched item"}`} className="block bg-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blueprint">
      <img
        src={match.imageUrl}
        alt={`${match.vehicleName || "Matched item"} — Fleet Ledger photo match`}
        className="aspect-video w-full object-contain"
        onError={() => setFailed(true)}
      />
    </a>
  );
}

export function FleetVehicleFinder() {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [photoSearch, setPhotoSearch] = useState<PhotoSearchState | null>(null);
  const [busy, setBusy] = useState(false);
  const [progressIndex, setProgressIndex] = useState(0);
  const [status, setStatus] = useState<{ analyzed: number; pending: number; refreshing?: number; failed: number; total?: number; geminiConfigured: boolean } | null>(null);
  const [error, setError] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    const refresh = async () => {
      try {
        const response = await fetch("/api/accounts/ask", { cache: "no-store" });
        const data = await response.json();
        if (!alive || data.error) return;
        setStatus(data);
        // Advance the existing-photo backfill while the Fleet Ledger is open.
        if (data.pending + (data.refreshing ?? 0) > 0 && data.geminiConfigured) timer = window.setTimeout(refresh, 25_000);
      } catch {
        if (alive) timer = window.setTimeout(refresh, 30_000);
      }
    };
    void refresh();
    return () => {
      alive = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!busy) { setProgressIndex(0); return; }
    const timer = window.setInterval(() => setProgressIndex((step) => Math.min(step + 1, progressMessages.length - 1)), 1800);
    return () => window.clearInterval(timer);
  }, [busy]);

  useEffect(() => {
    if (open) scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy, open]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = question.trim();
    const continuing = Boolean(photoSearch && isFleetPhotoSearchContinuation(text));
    if ((text.length < 3 && !continuing) || busy) return;
    const query = continuing && photoSearch ? photoSearch.query : text;
    const searchId = continuing && photoSearch ? photoSearch.searchId : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const newlyExcluded = continuing && photoSearch ? photoSearch.shownImageIds : [];
    const excludedImageIds = continuing && photoSearch
      ? [...new Set([...photoSearch.excludedImageIds, ...newlyExcluded])]
      : [];
    if (!continuing) setPhotoSearch({ query, searchId, excludedImageIds: [], shownImageIds: [] });
    else if (photoSearch) setPhotoSearch({ ...photoSearch, excludedImageIds });
    setQuestion("");
    setError("");
    setMessages((items) => [...items, { role: "user", text }]);
    setBusy(true);
    try {
      const response = await fetch("/api/accounts/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: query,
          excludedImageIds,
          history: messages.slice(-8).map(({ role, text: content }) => ({ role, text: content })),
        }),
      });
      const data = await response.json();
      if (!response.ok || data.error) throw new Error(data.error?.message ?? "I couldn't search your fleet right now.");
      if (data.coverage) setStatus((previous) => ({ ...previous, ...data.coverage } as NonNullable<typeof previous>));
      const resultMatches = (data.matches ?? []) as Match[];
      setPhotoSearch((previous) => {
        const current = continuing && previous ? previous : { query, searchId, excludedImageIds: [], shownImageIds: [] };
        return { ...current, excludedImageIds, shownImageIds: [...new Set([...current.shownImageIds, ...resultMatches.map((match) => match.imageId)])] };
      });
      setMessages((items) => [...items, {
        role: "assistant",
        text: data.answer,
        matches: resultMatches,
        accounts: data.accounts ?? [],
        searchId,
        photoQuery: query,
        hasMore: Boolean(data.hasMore),
      }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function loadMorePhotos(searchId: string, query: string) {
    if (busy) return;
    const excludedImageIds = [...new Set(messages
      .filter((message) => message.role === "assistant" && message.searchId === searchId)
      .flatMap((message) => message.matches ?? [])
      .map((match) => match.imageId))];
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/accounts/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: query,
          excludedImageIds,
          history: messages.slice(-8).map(({ role, text }) => ({ role, text })),
        }),
      });
      const data = await response.json();
      if (!response.ok || data.error) throw new Error(data.error?.message ?? "I couldn't load more photos right now.");
      if (data.coverage) setStatus((previous) => ({ ...previous, ...data.coverage } as NonNullable<typeof previous>));
      const resultMatches = (data.matches ?? []) as Match[];
      setPhotoSearch((previous) => previous?.searchId === searchId
        ? { ...previous, excludedImageIds, shownImageIds: [...new Set([...previous.shownImageIds, ...resultMatches.map((match) => match.imageId)])] }
        : previous);
      setMessages((items) => [
        ...items.map((message) => message.searchId === searchId ? { ...message, hasMore: false } : message),
        {
          role: "assistant",
          text: data.answer,
          matches: resultMatches,
          accounts: data.accounts ?? [],
          searchId,
          photoQuery: query,
          hasMore: Boolean(data.hasMore),
        },
      ]);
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
        className="fixed bottom-[calc(6rem+env(safe-area-inset-bottom))] right-4 z-[45] flex items-center gap-2 rounded-full border border-primary bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground shadow-xl transition hover:-translate-y-0.5 hover:brightness-110 sm:right-7"
        aria-label="Open fleet photo search"
      >
        <span aria-hidden="true" className="text-base text-primary-foreground">⌕</span> Find a photo
      </button>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/65 backdrop-blur-sm sm:items-center sm:p-5"
          onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}
        >
          <section role="dialog" aria-modal="true" aria-labelledby="vehicle-finder-title" className="flex h-[min(88dvh,780px)] w-full flex-col overflow-hidden rounded-t-[26px] border border-border bg-background shadow-2xl sm:h-[min(82vh,760px)] sm:max-w-2xl sm:rounded-[26px]">
            <header className="flex shrink-0 items-center justify-between gap-4 border-b border-border bg-panel/90 px-4 py-4 sm:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary text-xl text-primary-foreground shadow-sm" aria-hidden="true">✦</div>
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-blueprint">FLEET PHOTO SEARCH</p>
                  <h2 id="vehicle-finder-title" className="truncate text-base font-semibold text-foreground sm:text-lg">Find anything in your photos</h2>
                  <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                    {status ? `${status.analyzed.toLocaleString()} indexed · ${status.total?.toLocaleString() ?? status.analyzed.toLocaleString()} account photos` : "Preparing photo search…"}
                  </p>
                </div>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-2xl text-muted-foreground transition hover:bg-background hover:text-foreground" aria-label="Close chat">×</button>
            </header>

            <div ref={scrollRef} className="flex-1 space-y-5 overflow-y-auto bg-background px-4 py-5 sm:px-6" aria-live="polite">
              {messages.length === 0 && (
                <div className="mx-auto max-w-lg py-4 sm:py-8">
                  <div className="mx-auto grid h-14 w-14 place-items-center rounded-[20px] bg-blueprint/10 text-2xl text-blueprint" aria-hidden="true">✦</div>
                  <h3 className="mt-4 text-center text-xl font-semibold tracking-tight text-foreground">Find a photo in your accounts</h3>
                  <p className="mx-auto mt-2 max-w-sm text-center text-sm leading-6 text-muted-foreground">Describe anything you remember—an item, colour, detail, or vehicle. I’ll search across your accounts and show the photos here.</p>
                  {status?.pending ? <p className="mt-4 text-center text-xs text-muted-foreground">{status.pending.toLocaleString()} new {status.pending === 1 ? "photo is" : "photos are"} still being indexed; uploads become searchable automatically.</p> : null}
                  {(status?.refreshing ?? 0) > 0 ? <p className="mt-2 text-center text-xs text-muted-foreground">Refreshing descriptions for {status?.refreshing?.toLocaleString()} existing photos in the background; their current descriptions remain searchable.</p> : null}
                  {status && !status.geminiConfigured ? <p className="mt-3 text-center text-xs text-muted-foreground">Photo analysis is temporarily unavailable, but already indexed photos can still be searched.</p> : null}
                  {status?.failed ? <p className="mt-2 text-center text-xs text-muted-foreground">{status.failed.toLocaleString()} {status.failed === 1 ? "photo needs" : "photos need"} analysis retry.</p> : null}
                </div>
              )}
              {messages.map((message, index) => message.role === "user" ? (
                <div key={`${index}-user`} className="ml-auto max-w-[88%] rounded-[20px] rounded-br-md bg-primary px-4 py-3 text-sm leading-6 text-primary-foreground shadow-sm sm:max-w-[78%]">
                  <p className="whitespace-pre-wrap">{message.text}</p>
                </div>
              ) : (
                <div key={`${index}-assistant`} className="flex max-w-full items-start gap-2.5 sm:gap-3">
                  <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-blueprint/10 text-sm text-blueprint" aria-hidden="true">✦</div>
                  <div className="min-w-0 flex-1 space-y-3">
                    <div className="rounded-[20px] rounded-tl-md border border-border bg-panel px-4 py-3 text-sm leading-6 text-foreground">
                      <p className="whitespace-pre-wrap">{message.text}</p>
                    </div>
                    {message.accounts?.filter((account) => !message.matches?.some((match) => match.accountId === account.accountId)).map((account) => (
                      <Link
                        key={account.accountId}
                        href={`/accounts/${account.accountId}`}
                        onClick={() => setOpen(false)}
                        className="group flex items-center justify-between gap-3 rounded-2xl border border-blueprint/30 bg-blueprint/5 p-4 transition hover:border-blueprint hover:bg-blueprint/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blueprint"
                        aria-label={`Open account ${account.accountLabel}, ${account.game.toUpperCase()}, account ${account.accountId}`}
                      >
                        <span className="flex min-w-0 items-center gap-3">
                          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-background text-lg" aria-hidden="true">{account.archived ? "▤" : "▣"}</span>
                          <span className="min-w-0">
                            <span className="block text-[10px] font-bold uppercase tracking-[0.14em] text-blueprint">Matching account</span>
                            <span className="mt-0.5 block break-all text-sm font-semibold leading-5 text-foreground">{account.accountLabel}</span>
                            <span className="mt-1 block text-xs text-muted-foreground">{account.game.toUpperCase()} · Account #{account.accountId}{account.archived ? " · Archived" : ""}</span>
                          </span>
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground transition group-hover:bg-ink">Open account <span aria-hidden="true">↗</span></span>
                      </Link>
                    ))}
                    {message.matches?.map((match) => (
                      <article key={match.imageId} className="overflow-hidden rounded-2xl border border-border bg-background">
                        <div className="flex items-center justify-between gap-3 px-3.5 py-3">
                          <div className="min-w-0">
                            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-blueprint">{match.partialMatch ? "Possible photo match" : "Photo found"}</p>
                            <h3 className="mt-0.5 truncate text-sm font-semibold text-foreground">{match.vehicleName || "Matched item"}</h3>
                          </div>
                          {match.confidence !== null ? <span className="shrink-0 rounded-full bg-panel px-2.5 py-1 text-[10px] font-medium text-muted-foreground">{Math.round(match.confidence * 100)}% confidence</span> : null}
                        </div>
                        <FleetMatchImage match={match} />
                        <div className="space-y-2.5 p-3.5">
                          <p className="text-xs leading-5 text-foreground">{match.designNotes || match.description || "This photo was linked to the matching account."}</p>
                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
                            <span className="min-w-0 break-all text-[11px] text-muted-foreground">{match.accountLabel} · {match.game.toUpperCase()} · Account #{match.accountId}</span>
                            <Link href={`/accounts/${match.accountId}`} onClick={() => setOpen(false)} className="shrink-0 rounded-full bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blueprint">Open account ↗</Link>
                          </div>
                        </div>
                      </article>
                    ))}
                    {message.hasMore && message.searchId && message.photoQuery ? (
                      <button type="button" disabled={busy} onClick={() => void loadMorePhotos(message.searchId!, message.photoQuery!)} className="w-full rounded-2xl border border-blueprint/40 bg-blueprint/5 px-4 py-3 text-sm font-semibold text-blueprint transition hover:bg-blueprint/10 disabled:opacity-50">
                        Load the next 8 matching photos
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
              {busy && <div className="flex items-center gap-2.5 text-sm text-muted-foreground" role="status" aria-live="polite"><span className="grid h-8 w-8 place-items-center rounded-xl bg-blueprint/10 text-blueprint" aria-hidden="true">✦</span><span>{progressMessages[progressIndex]}{status?.pending ? ` ${status.pending.toLocaleString()} new photos are being indexed.` : ""}{status?.refreshing ? ` Updating ${status.refreshing.toLocaleString()} existing descriptions in the background.` : ""}</span></div>}
              {error && <p role="alert" className="ml-10 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">{error}</p>}
            </div>

            <form onSubmit={submit} className="shrink-0 border-t border-border bg-panel/90 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-5 sm:py-4">
              <div className="flex items-end gap-2 rounded-[20px] border border-border bg-background p-1.5 shadow-sm focus-within:border-blueprint">
                <input value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={500} placeholder="Describe the item or photo you’re looking for…" className="min-h-11 min-w-0 flex-1 bg-transparent px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground" aria-label="Describe a photo or item to find" />
                <button type="submit" disabled={busy || (question.trim().length < 3 && !(photoSearch && isFleetPhotoSearchContinuation(question.trim())))} className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary text-lg font-semibold text-primary-foreground transition hover:bg-ink disabled:cursor-not-allowed disabled:opacity-40" aria-label="Send question">↑</button>
              </div>
              <p className="mt-2 text-center text-[10px] text-muted-foreground">AI answers can be imperfect. Confirm important account details in your ledger.</p>
            </form>
          </section>
        </div>
      )}
    </>
  );
}
