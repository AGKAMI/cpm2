"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { isFleetPhotoLookupIntent, isFleetPhotoSearchContinuation, safeFleetVehicleLabel } from "@/lib/fleet-image-matching";

type Match = {
  imageId: number;
  accountId: number;
  accountLabel: string;
  game: string;
  vehicleName: string;
  brandName?: string;
  modelName?: string;
  modelConfidence?: number | null;
  modelEvidence?: string;
  subjectType?: string;
  selectedVehicle?: { code: number; name: string; game: "cpm1" | "cpm2" } | null;
  description: string;
  displayDescription?: string;
  designNotes: string;
  confidence: number | null;
  imageUrl: string;
  partialMatch?: boolean;
  analysisVersion?: number;
};
type AccountMatch = { accountId: number; accountLabel: string; game: string; archived: boolean };
type CatalogCar = { code: number; name: string; game: "cpm1" | "cpm2" };
type CatalogGame = "cpm1" | "cpm2";
type GameFilter = "all" | CatalogGame;
type Message = { role: "user" | "assistant"; text: string; matches?: Match[]; accounts?: AccountMatch[]; searchId?: string };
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

function FleetCatalogPicker({
  id,
  game,
  options,
  value,
  disabled = false,
  onChange,
}: {
  id: string;
  game: CatalogGame;
  options: CatalogCar[];
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const hasOpened = useRef(false);
  const safeId = `fleet-catalog-${id.replace(/[^a-z0-9_-]/gi, "-")}`;
  const selected = options.find((car) => String(car.code) === value);
  const terms = query.trim().toLocaleLowerCase("en").split(/\s+/).filter(Boolean);
  const filtered = terms.length
    ? options.filter((car) => {
        const searchable = `#${car.code} ${car.code} ${car.name}`.toLocaleLowerCase("en");
        return terms.every((term) => searchable.includes(term));
      })
    : options;

  useEffect(() => {
    if (!open) {
      if (hasOpened.current) triggerRef.current?.focus();
      return;
    }
    hasOpened.current = true;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    searchRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  function choose(car: CatalogCar) {
    onChange(String(car.code));
    setQuery("");
    setOpen(false);
  }

  function close() {
    setQuery("");
    setOpen(false);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "ArrowDown" && filtered.length) {
      event.preventDefault();
      setActiveIndex((current) => Math.min(current + 1, filtered.length - 1));
    } else if (event.key === "ArrowUp" && filtered.length) {
      event.preventDefault();
      setActiveIndex((current) => Math.max(current - 1, 0));
    } else if (event.key === "Enter" && filtered[activeIndex]) {
      event.preventDefault();
      choose(filtered[activeIndex]!);
    }
  }

  return (
    <>
      <button
        id={id}
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => { setQuery(""); setActiveIndex(0); setOpen(true); }}
        className="flex min-h-10 w-full min-w-0 items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-left text-xs text-foreground transition hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blueprint disabled:cursor-not-allowed disabled:opacity-50"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-muted-foreground" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="10.8" cy="10.8" r="6.8" />
          <path d="m16 16 4.5 4.5" strokeLinecap="round" />
        </svg>
        <span className={selected ? "min-w-0 flex-1 truncate" : "min-w-0 flex-1 truncate text-muted-foreground"}>
          {selected ? `#${selected.code} · ${selected.name}` : `Search ${game.toUpperCase()} vehicle catalog…`}
        </span>
        <span className="shrink-0 text-muted-foreground" aria-hidden="true">⌄</span>
      </button>

      {open && typeof document !== "undefined" ? createPortal(
        <div
          className="fixed inset-0 z-[120] flex items-end justify-center bg-slate-950/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${safeId}-title`}
            className="flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl border border-border bg-panel text-foreground shadow-2xl sm:max-h-[min(80vh,720px)] sm:rounded-3xl"
          >
            <header className="flex items-center justify-between gap-4 border-b border-border px-4 py-4 sm:px-5">
              <div className="min-w-0">
                <h2 id={`${safeId}-title`} className="text-base font-semibold">Select a {game.toUpperCase()} vehicle</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">Type a make, model, or catalog number to narrow the list.</p>
              </div>
              <button type="button" onClick={close} aria-label="Close vehicle catalog" className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-border text-lg text-muted-foreground transition hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blueprint">×</button>
            </header>

            <div className="border-b border-border p-3 sm:p-4">
              <div className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 focus-within:border-primary focus-within:ring-2 focus-within:ring-blueprint/30">
                <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-muted-foreground" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <circle cx="10.8" cy="10.8" r="6.8" />
                  <path d="m16 16 4.5 4.5" strokeLinecap="round" />
                </svg>
                <input
                  ref={searchRef}
                  role="combobox"
                  aria-label={`Search ${game.toUpperCase()} vehicle catalog`}
                  aria-autocomplete="list"
                  aria-expanded="true"
                  aria-controls={`${safeId}-list`}
                  aria-activedescendant={filtered.length ? `${safeId}-option-${filtered[activeIndex]?.code ?? filtered[0]?.code}` : undefined}
                  value={query}
                  onChange={(event) => { setQuery(event.target.value); setActiveIndex(0); }}
                  onKeyDown={handleKeyDown}
                  placeholder="Start typing a make or model…"
                  className="min-h-12 min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
                />
                {query ? <button type="button" onClick={() => { setQuery(""); setActiveIndex(0); searchRef.current?.focus(); }} className="rounded-full px-2 py-1 text-xs text-muted-foreground hover:bg-panel hover:text-foreground">Clear search</button> : null}
              </div>
              <p className="mt-2 px-1 text-[11px] text-muted-foreground" aria-live="polite">
                {filtered.length.toLocaleString()} {filtered.length === 1 ? "vehicle" : "vehicles"}{query ? " found" : " in the catalog"}
              </p>
            </div>

            <div id={`${safeId}-list`} role="listbox" aria-label={`${game.toUpperCase()} vehicles`} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 sm:p-3">
              {selected ? (
                <button
                  type="button"
                  role="option"
                  aria-selected="false"
                  onClick={() => { onChange(""); close(); }}
                  className="mb-1 flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border border-dashed border-border px-3 py-2 text-left text-sm text-muted-foreground transition hover:border-primary hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blueprint"
                >
                  <span>Clear selection · use the AI label</span><span aria-hidden="true">×</span>
                </button>
              ) : null}
              {filtered.length ? filtered.map((car, index) => {
                const isSelected = String(car.code) === value;
                const isActive = index === activeIndex;
                return (
                  <button
                    key={`${car.game}-${car.code}`}
                    id={`${safeId}-option-${car.code}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => choose(car)}
                    className={`flex min-h-12 w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blueprint ${isSelected ? "bg-primary/10 text-foreground" : isActive ? "bg-background text-foreground" : "text-foreground hover:bg-background"}`}
                  >
                    <span className="min-w-0">
                      <span className="mr-2 inline-block min-w-8 rounded-md bg-panel px-1.5 py-0.5 text-center text-[10px] font-bold text-muted-foreground">#{car.code}</span>
                      <span className="text-sm">{car.name}</span>
                    </span>
                    {isSelected ? <span className="shrink-0 text-xs font-semibold text-primary" aria-label="Selected">✓</span> : null}
                  </button>
                );
              }) : (
                <div className="px-4 py-10 text-center">
                  <p className="text-sm font-medium text-foreground">No matching vehicles</p>
                  <p className="mt-1 text-xs text-muted-foreground">Try another spelling or search by catalog number.</p>
                </div>
              )}
            </div>
            <footer className="border-t border-border px-4 py-3 text-center text-[10px] text-muted-foreground sm:px-5">
              Use ↑ and ↓ to browse, Enter to select, or Esc to close.
            </footer>
          </section>
        </div>,
        document.body,
      ) : null}
    </>
  );
}

export function FleetVehicleFinder() {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [photoSearch, setPhotoSearch] = useState<PhotoSearchState | null>(null);
  const [gameFilter, setGameFilter] = useState<GameFilter>("all");
  const [catalogs, setCatalogs] = useState<Record<CatalogGame, CatalogCar[]>>({ cpm1: [], cpm2: [] });
  const [savingVehicleIds, setSavingVehicleIds] = useState<number[]>([]);
  const [bulkVehicleCodes, setBulkVehicleCodes] = useState<Record<string, string>>({});
  const [bulkSavingKey, setBulkSavingKey] = useState("");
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
    void Promise.all((['cpm1', 'cpm2'] as const).map(async (game) => {
      try {
        const response = await fetch(`/api/cars?game=${game}&all=1`, { cache: "force-cache" });
        const data = await response.json();
        if (alive && response.ok && Array.isArray(data.cars)) {
          setCatalogs((current) => ({ ...current, [game]: data.cars }));
        }
      } catch {
        // Search remains usable if a catalog request temporarily fails.
      }
    }));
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

  const prevMessageCount = useRef(messages.length);
  useEffect(() => {
    if (!open) return;
    // Only follow new messages. Picker edits rewrite a message in place (same
    // length) and must NOT yank the viewport back to the bottom.
    const grew = messages.length > prevMessageCount.current;
    prevMessageCount.current = messages.length;
    if (grew) scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, open]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = question.trim();
    const continuing = Boolean(photoSearch && isFleetPhotoSearchContinuation(text));
    if ((text.length < 3 && !continuing && !isFleetPhotoLookupIntent(text)) || busy) return;
    const query = continuing && photoSearch ? photoSearch.query : text;
    const searchId = continuing && photoSearch ? photoSearch.searchId : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const searchGame = gameFilter;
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
          game: searchGame,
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
      }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function applyCatalogSelection(imageId: number, game: CatalogGame, rawCode: string) {
    const code = rawCode ? Number(rawCode) : null;
    const selectedVehicle = code === null ? null : catalogs[game].find((car) => car.code === code) ?? null;
    const match = messages.flatMap((message) => message.matches ?? []).find((item) => item.imageId === imageId);
    if (!match || (code !== null && !selectedVehicle)) return;
    setSavingVehicleIds((ids) => [...new Set([...ids, imageId])]);
    void (async () => {
      try {
        const response = await fetch(`/api/accounts/${match.accountId}/images/${match.imageId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ selectedVehicleCode: code }),
        });
        const data = await response.json();
        if (!response.ok || data.error) throw new Error(data.error?.message ?? "Could not save this catalog model.");
        setMessages((items) => items.map((message) => ({
          ...message,
          matches: message.matches?.map((item) => item.imageId === imageId ? {
            ...item,
            selectedVehicle,
            vehicleName: safeFleetVehicleLabel({
              brandName: item.brandName ?? "",
              modelName: item.modelName ?? "",
              modelConfidence: item.modelConfidence ?? null,
              modelEvidence: item.modelEvidence ?? "",
              subjectType: item.subjectType ?? "",
              fallbackName: item.vehicleName,
              selectedModel: selectedVehicle?.name,
            }),
          } : item),
        })));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not save this catalog model.");
      } finally {
        setSavingVehicleIds((ids) => ids.filter((id) => id !== imageId));
      }
    })();
  }

  async function applyCatalogSelectionToGroup(searchId: string, game: CatalogGame, codeValue: string, imageIds: number[]) {
    const code = Number(codeValue);
    const selectedVehicle = catalogs[game].find((car) => car.code === code);
    if (!selectedVehicle || bulkSavingKey) return;
    const groupKey = `${searchId}:${game}`;
    const selectedIds = new Set(imageIds);
    const matches = messages.flatMap((message) => message.searchId === searchId ? message.matches ?? [] : [])
      .filter((match) => match.game === game && selectedIds.has(match.imageId));
    if (!matches.length || matches.length !== selectedIds.size) return;
    setBulkSavingKey(groupKey);
    setError("");
    try {
      const response = await fetch("/api/accounts/ask/catalog-vehicle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageIds: matches.map((match) => match.imageId), game, vehicleCode: code }),
      });
      const data = await response.json();
      if (!response.ok || data.error) throw new Error(data.error?.message ?? "Could not apply the catalog model to these photos.");
      const ids = new Set(matches.map((match) => match.imageId));
      setMessages((items) => items.map((message) => ({
        ...message,
        matches: message.matches?.map((match) => ids.has(match.imageId) ? {
          ...match,
          selectedVehicle,
          vehicleName: selectedVehicle.name,
        } : match),
      })));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not apply the catalog model to these photos.");
    } finally {
      setBulkSavingKey("");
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
                          <p className="text-xs leading-5 text-foreground">{match.displayDescription || match.designNotes || match.description || "This photo was linked to the matching account."}</p>
                          {(match.game === "cpm1" || match.game === "cpm2") ? (
                            <div className="rounded-xl border border-border bg-panel/70 p-3">
                              <label htmlFor={`model-${match.imageId}`} className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                                {match.selectedVehicle ? "Your catalog model selection" : "Choose model from the catalog"} · {match.game.toUpperCase()}
                              </label>
                              <FleetCatalogPicker
                                id={`model-${match.imageId}`}
                                game={match.game as CatalogGame}
                                options={catalogs[match.game as CatalogGame]}
                                value={match.selectedVehicle ? String(match.selectedVehicle.code) : ""}
                                disabled={savingVehicleIds.includes(match.imageId) || catalogs[match.game as CatalogGame].length === 0}
                                onChange={(code) => applyCatalogSelection(match.imageId, match.game as CatalogGame, code)}
                              />
                              {savingVehicleIds.includes(match.imageId) ? <p className="mt-1.5 text-[10px] text-muted-foreground">Saving your model choice…</p> : null}
                            </div>
                          ) : null}
                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
                            <span className="min-w-0 break-all text-[11px] text-muted-foreground">{match.accountLabel} · {match.game.toUpperCase()} · Account #{match.accountId}</span>
                            <Link href={`/accounts/${match.accountId}`} onClick={() => setOpen(false)} className="shrink-0 rounded-full bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blueprint">Open account ↗</Link>
                          </div>
                        </div>
                      </article>
                    ))}
                    {message.searchId ? Array.from(new Set((message.matches ?? []).map((match) => match.game).filter((game): game is CatalogGame => game === "cpm1" || game === "cpm2"))).map((game) => {
                      const group = (message.matches ?? []).filter((match) => match.game === game);
                      if (group.length < 2) return null;
                      const key = `${message.searchId}:${game}`;
                      return (
                        <div key={`bulk-${key}`} className="rounded-2xl border border-blueprint/30 bg-blueprint/5 p-3">
                          <label htmlFor={`bulk-${key}`} className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.12em] text-blueprint">Apply one model to all {group.length} {game.toUpperCase()} photos</label>
                          <div className="flex gap-2">
                            <div className="min-w-0 flex-1">
                              <FleetCatalogPicker
                                id={`bulk-${key}`}
                                game={game}
                                options={catalogs[game]}
                                value={bulkVehicleCodes[key] ?? ""}
                                disabled={catalogs[game].length === 0 || bulkSavingKey === key}
                                onChange={(code) => setBulkVehicleCodes((current) => ({ ...current, [key]: code }))}
                              />
                            </div>
                            <button type="button" disabled={!bulkVehicleCodes[key] || bulkSavingKey === key} onClick={() => void applyCatalogSelectionToGroup(message.searchId!, game, bulkVehicleCodes[key]!, group.map((match) => match.imageId))} className="shrink-0 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">
                              {bulkSavingKey === key ? "Saving…" : "Apply to all"}
                            </button>
                          </div>
                        </div>
                      );
                    }) : null}
                  </div>
                </div>
              ))}
              {busy && <div className="flex items-center gap-2.5 text-sm text-muted-foreground" role="status" aria-live="polite"><span className="grid h-8 w-8 place-items-center rounded-xl bg-blueprint/10 text-blueprint" aria-hidden="true">✦</span><span>{progressMessages[progressIndex]}{status?.pending ? ` ${status.pending.toLocaleString()} new photos are being indexed.` : ""}{status?.refreshing ? ` Updating ${status.refreshing.toLocaleString()} existing descriptions in the background.` : ""}</span></div>}
              {error && <p role="alert" className="ml-10 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">{error}</p>}
            </div>

            <form onSubmit={submit} className="shrink-0 border-t border-border bg-panel/90 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-5 sm:py-4">
              <div className="mb-2 flex items-center gap-2 overflow-x-auto" role="group" aria-label="Choose which game's photos to search">
                <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Photos from</span>
                {([
                  ["all", "Both games"],
                  ["cpm1", "CPM1"],
                  ["cpm2", "CPM2"],
                ] as const).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={gameFilter === value}
                    onClick={() => setGameFilter(value)}
                    className={`min-h-8 shrink-0 rounded-full border px-3 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blueprint ${gameFilter === value ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-muted-foreground hover:text-foreground"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex items-end gap-2 rounded-[20px] border border-border bg-background p-1.5 shadow-sm focus-within:border-blueprint">
                <input value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={500} placeholder="Describe the item or photo you’re looking for…" className="min-h-11 min-w-0 flex-1 bg-transparent px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground" aria-label="Describe a photo or item to find" />
                <button type="submit" disabled={busy || (question.trim().length < 3 && !isFleetPhotoLookupIntent(question.trim()) && !(photoSearch && isFleetPhotoSearchContinuation(question.trim())))} className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary text-lg font-semibold text-primary-foreground transition hover:bg-ink disabled:cursor-not-allowed disabled:opacity-40" aria-label="Send question">↑</button>
              </div>
              <p className="mt-2 text-center text-[10px] text-muted-foreground">AI answers can be imperfect. Confirm important account details in your ledger.</p>
            </form>
          </section>
        </div>
      )}
    </>
  );
}
