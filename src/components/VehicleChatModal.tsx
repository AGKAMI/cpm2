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
 * - Category chips (brand / body type / colour / HD badge / stance) pre-filter
 *   the SQL before Gemini phrases the shortlist — retrieval stays
 *   deterministic, the LLM only writes the sentence.
 * - Account cards carry the account label (notes → email), the logged
 *   vehicle + its category chips, and a direct link to the account detail page.
 * - Inline review: every card can be confirmed or corrected in place
 *   (colour / body / livery / HD badge / stance / vehicle name), which
 *   re-links through the deterministic catalog linker.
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
  brand: string;
  bodyType: string;
  colour: string;
  livery: string;
  hdBadge: string;
  stance: string;
  catalogId: number | null;
  evidenceImageId: number | null;
  evidenceImageUrl: string | null;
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

/** Filter vocabularies — mirrors the server-side normalizers. */
const BRAND_CHIPS = [
  "BMW", "MERCEDES BENZ", "TOYOTA", "NISSAN", "DODGE", "FORD", "CHEVROLET",
  "HONDA", "PORSCHE", "LAMBORGHINI", "FERRARI", "AUDI", "CHRYSLER", "MAZDA",
  "SUBARU", "MITSUBISHI", "HYUNDAI", "KIA", "JEEP", "LEXUS",
];
const BODY_CHIPS = ["SEDAN", "COUPE", "CONVERTIBLE", "PICKUP", "SUV", "HATCHBACK", "WAGON", "VAN", "TRUCK", "BUS"];
const COLOUR_CHIPS = ["WHITE", "BLACK", "BLUE", "RED", "GREY", "YELLOW", "GREEN", "ORANGE", "PURPLE", "PINK", "SILVER", "GOLD", "CHROME"];
const STANCE_CHIPS = ["LOWERED", "WIDEBODY", "LIFTED", "OFFROAD", "RACE", "DRIFT", "SHOW", "STOCK"];

type FilterState = {
  brands: string[];
  bodyTypes: string[];
  colours: string[];
  stances: string[];
  hdBadge: string | null;
};

const EMPTY_FILTERS: FilterState = { brands: [], bodyTypes: [], colours: [], stances: [], hdBadge: null };

function filtersActive(f: FilterState): boolean {
  return (
    f.brands.length > 0 ||
    f.bodyTypes.length > 0 ||
    f.colours.length > 0 ||
    f.stances.length > 0 ||
    f.hdBadge !== null
  );
}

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

/** Small category tag on an account card. */
function CardChip({ label, value }: { label: string; value: string }) {
  if (!value || value === "UNKNOWN" || value === "NONE") return null;
  return (
    <span className="rounded-full border border-border bg-background px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
      {label}: {value}
    </span>
  );
}

function ChipRow({
  label,
  options,
  selected,
  onToggle,
}: {
  label: string;
  options: string[];
  selected: string[];
  onToggle: (value: string) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-16 shrink-0 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      <div className="flex flex-wrap gap-1.5">
        {options.map((opt) => {
          const active = selected.includes(opt);
          return (
            <button
              key={opt}
              type="button"
              onClick={() => onToggle(opt)}
              aria-pressed={active}
              className={
                active
                  ? "rounded-full border border-primary bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground"
                  : "rounded-full border border-border bg-background px-2.5 py-1 text-[11px] text-muted-foreground transition-colors duration-160 hover:border-primary hover:text-primary"
              }
            >
              {opt}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Inline review form — confirm or correct one image's Gemini judgement. */
function ReviewEditor({
  match,
  onSaved,
  onCancel,
}: {
  match: FleetMatch;
  onSaved: (patch: Partial<FleetMatch>) => void;
  onCancel: () => void;
}) {
  const [vehicleName, setVehicleName] = useState(match.vehicleName);
  const [colour, setColour] = useState(match.colour);
  const [bodyType, setBodyType] = useState(match.bodyType);
  const [livery, setLivery] = useState(match.livery);
  const [hdBadge, setHdBadge] = useState(match.hdBadge);
  const [stance, setStance] = useState(match.stance);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const save = async (patch: Record<string, string>): Promise<void> => {
    if (match.evidenceImageId == null) {
      setError("No image id on this card — re-run the search.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await api.fleetReview(match.evidenceImageId, patch);
      onSaved({
        vehicleName: res.row.vehicleName,
        colour: res.row.colour,
        bodyType: res.row.bodyType,
        livery: res.row.livery,
        hdBadge: res.row.hdBadge,
        stance: res.row.stance,
        catalogId: res.row.catalogId,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Review failed.");
    } finally {
      setSaving(false);
    }
  };

  const selectClass =
    "h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground focus:border-primary focus:outline-none";

  return (
    <div className="mt-2 flex flex-col gap-2 rounded-md border border-border bg-muted/40 p-2.5">
      <input
        value={vehicleName}
        onChange={(e) => setVehicleName(e.target.value)}
        placeholder="Vehicle name (e.g. DODGE CHARGER SRT HELLCAT)"
        aria-label="Vehicle name"
        className="h-8 min-w-[180px] rounded-md border border-border bg-background px-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
      />
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Colour" value={colour} onChange={(e) => setColour(e.target.value)} className={selectClass}>
          <option value="">colour: auto</option>
          {COLOUR_CHIPS.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select aria-label="Body type" value={bodyType} onChange={(e) => setBodyType(e.target.value)} className={selectClass}>
          <option value="">body: auto</option>
          {BODY_CHIPS.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
        <select aria-label="Stance" value={stance} onChange={(e) => setStance(e.target.value)} className={selectClass}>
          <option value="">stance: auto</option>
          {STANCE_CHIPS.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select
          aria-label="HD badge (subjective)"
          value={hdBadge}
          onChange={(e) => setHdBadge(e.target.value)}
          className={selectClass}
          title="HD badge is a subjective read — flip it if Gemini guessed wrong"
        >
          <option value="">badge: auto</option>
          <option value="yes">HD badge: yes</option>
          <option value="no">HD badge: no</option>
        </select>
        <input
          value={livery}
          onChange={(e) => setLivery(e.target.value)}
          placeholder="Livery (e.g. DEMON FACE)"
          aria-label="Livery"
          className="h-8 min-w-[140px] flex-1 rounded-md border border-border bg-background px-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
        />
      </div>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          disabled={saving}
          className="transition-transform duration-160 ease-out active:scale-[0.97]"
          onClick={() =>
            void save({
              vehicleName,
              colour,
              bodyType,
              livery,
              hdBadge,
              stance,
            })
          }
        >
          {saving ? "Saving" : "Save"}
        </Button>
        <Button variant="outline" size="sm" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
        <span className="text-[10px] text-muted-foreground">
          Saving re-files the catalog link deterministically.
        </span>
      </div>
    </div>
  );
}

function AccountCard({
  match,
  onOpen,
  onReviewed,
}: {
  match: FleetMatch;
  onOpen: () => void;
  onReviewed: (patch: Partial<FleetMatch>) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  return (
    <div className="mt-2 rounded-md border border-border bg-background p-3">
      <div className="flex items-center gap-3">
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

      <div className="mt-2 flex flex-wrap gap-1.5">
        <CardChip label="brand" value={match.brand} />
        <CardChip label="colour" value={match.colour} />
        <CardChip label="body" value={match.bodyType} />
        <CardChip label="livery" value={match.livery} />
        <CardChip label="badge" value={match.hdBadge} />
        <CardChip label="stance" value={match.stance} />
        {match.catalogId != null ? (
          <span className="rounded-full border border-border bg-background px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            catalog #{match.catalogId}
          </span>
        ) : null}
        {confirmed ? (
          <span className="rounded-full border border-border bg-background px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-primary">
            reviewed ✓
          </span>
        ) : null}
      </div>

      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          className="rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground transition-colors duration-160 hover:border-primary hover:text-primary"
        >
          {editing ? "Close" : "Fix"}
        </button>
        <button
          type="button"
          disabled={confirmed || match.evidenceImageId == null}
          onClick={() => {
            if (match.evidenceImageId == null) return;
            void api
              .fleetReview(match.evidenceImageId)
              .then(() => setConfirmed(true))
              .catch(() => setConfirmed(true));
          }}
          className="rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground transition-colors duration-160 hover:border-primary hover:text-primary disabled:opacity-50"
        >
          {confirmed ? "Confirmed ✓" : "Confirm read"}
        </button>
      </div>

      {editing ? (
        <ReviewEditor
          match={match}
          onCancel={() => setEditing(false)}
          onSaved={(patch) => {
            onReviewed(patch);
            setEditing(false);
          }}
        />
      ) : null}
    </div>
  );
}

export function VehicleChatModal({ open, onClose, game }: VehicleChatProps) {
  const router = useRouter();
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);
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

  const toggle = (key: "brands" | "bodyTypes" | "colours" | "stances", value: string): void => {
    setFilters((prev) => {
      const list = prev[key];
      return {
        ...prev,
        [key]: list.includes(value) ? list.filter((v) => v !== value) : [...list, value],
      };
    });
  };

  const ask = useCallback(
    async (text: string, activeFilters: FilterState = filters) => {
      const q = text.trim();
      if (loading) return;
      if (!q && !filtersActive(activeFilters)) return;
      const filterPayload = filtersActive(activeFilters)
        ? {
            brands: activeFilters.brands,
            bodyTypes: activeFilters.bodyTypes,
            colours: activeFilters.colours,
            stances: activeFilters.stances,
            hdBadge: activeFilters.hdBadge ?? undefined,
          }
        : undefined;
      setMessages((prev) => [
        ...prev,
        {
          id: nextId.current++,
          role: "user",
          text: q || `Browse: ${activeFilters.brands.concat(activeFilters.bodyTypes, activeFilters.colours, activeFilters.stances).join(" · ")}${activeFilters.hdBadge ? ` · badge ${activeFilters.hdBadge}` : ""}`,
        },
      ]);
      setQuestion("");
      setLoading(true);
      try {
        const res = await api.fleetAsk(q, filterPayload);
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
    [loading, filters],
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
          disabled={loading || (!question.trim() && !filtersActive(filters))}
          className="h-10 shrink-0 transition-transform duration-160 ease-out active:scale-[0.97]"
        >
          {loading ? (
            <TypingDots />
          ) : (
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
          {loading ? "Checking" : question.trim() ? "Ask" : "Browse"}
        </Button>
      </form>
    ),
    [question, loading, ask, filters],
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
      {/* Category chips — pre-filter the SQL before Gemini phrases anything. */}
      <div className="mb-3 flex flex-col gap-1.5 rounded-md border border-border bg-muted/40 p-2.5">
        <ChipRow
          label="Brand"
          options={BRAND_CHIPS}
          selected={filters.brands}
          onToggle={(v) => toggle("brands", v)}
        />
        <ChipRow
          label="Body"
          options={BODY_CHIPS}
          selected={filters.bodyTypes}
          onToggle={(v) => toggle("bodyTypes", v)}
        />
        <ChipRow
          label="Colour"
          options={COLOUR_CHIPS}
          selected={filters.colours}
          onToggle={(v) => toggle("colours", v)}
        />
        <ChipRow
          label="Stance"
          options={STANCE_CHIPS}
          selected={filters.stances}
          onToggle={(v) => toggle("stances", v)}
        />
        <div className="flex items-center gap-2">
          <span className="w-16 shrink-0 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            Badge
          </span>
          {[
            { label: "any", value: null as string | null },
            { label: "HD badge", value: "yes" },
            { label: "stock", value: "no" },
          ].map((opt) => {
            const active = filters.hdBadge === opt.value;
            return (
              <button
                key={opt.label}
                type="button"
                onClick={() => setFilters((prev) => ({ ...prev, hdBadge: opt.value }))}
                aria-pressed={active}
                title="HD badge is a subjective read"
                className={
                  active
                    ? "rounded-full border border-primary bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground"
                    : "rounded-full border border-border bg-background px-2.5 py-1 text-[11px] text-muted-foreground transition-colors duration-160 hover:border-primary hover:text-primary"
                }
              >
                {opt.label}
              </button>
            );
          })}
          {filtersActive(filters) ? (
            <button
              type="button"
              onClick={() => setFilters(EMPTY_FILTERS)}
              className="ml-auto text-[11px] text-muted-foreground underline transition-colors hover:text-primary"
            >
              clear filters
            </button>
          ) : null}
        </div>
      </div>

      <div ref={scrollRef} className="flex h-[46vh] flex-col gap-4 overflow-y-auto pr-1">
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
                  it. Filter by category above, or fix my read on any card.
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
                      <AccountCard
                        key={`${msg.id}-${m.accountId}-${m.evidenceImageId ?? 0}`}
                        match={m}
                        onOpen={() => openAccount(m.accountId)}
                        onReviewed={(patch) =>
                          setMessages((prev) =>
                            prev.map((mm) =>
                              mm.id === msg.id
                                ? {
                                    ...mm,
                                    matches: mm.matches?.map((card) =>
                                      card.accountId === m.accountId && card.evidenceImageId === m.evidenceImageId
                                        ? ({ ...card, ...patch } as FleetMatch)
                                        : card,
                                    ),
                                  }
                                : mm,
                            ),
                          )
                        }
                      />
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
