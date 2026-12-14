"use client";

/**
 * FLEET LEDGER — run Gemini analysis over unlogged account images.
 *
 * One call analyzes a batch (10 max per serverless response), walks every
 * unlogged image in the chosen account (or all accounts), names each vehicle
 * with Gemini and writes it to the vehicle log. Idempotent — an analyzed
 * image is never revisited, re-analysis overwrites.
 */

import { useCallback, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { api } from "@/lib/client";

type AnalyzeImagesProps = {
  open: boolean;
  onClose: () => void;
  game: string;
};

type Status =
  | { kind: "idle" }
  | { kind: "running" }
  | { kind: "done"; analyzed: number; failed: number }
  | { kind: "error"; message: string };

export function AnalyzeImagesModal({ open, onClose, game }: AnalyzeImagesProps) {
  const [accountId, setAccountId] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [results, setResults] = useState<
    Array<{ accountId: number; imageUrl: string; vehicleName: string }>
  >([]);

  const run = useCallback(async () => {
    const aid = accountId ? Number(accountId) : undefined;
    if (aid !== undefined && !Number.isFinite(aid)) return;
    setStatus({ kind: "running" });
    try {
      const res = await api.fleetAnalyze({ accountId: aid, limit: 10 });
      setStatus({ kind: "done", analyzed: res.analyzed, failed: res.failed });
      setResults(res.results);
    } catch (err) {
      setStatus({ kind: "error", message: err instanceof Error ? err.message : "Analysis failed." });
    }
  }, [accountId]);

  return (
    <Modal open={open} onClose={onClose} title="Analyze account images" subtitle={game.toUpperCase()}>
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Gemini names each vehicle it sees in your account images and writes a
          vehicle log, then this chat answers "which account has X".
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run();
          }}
          className="space-y-2"
        >
          <input
            type="number"
            placeholder="Leave blank for ALL accounts"
            value={accountId}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setAccountId(e.target.value)}
            disabled={status.kind === "running"}
          />
          <Button type="submit" disabled={status.kind === "running"}>
            {status.kind === "running" ? "Analyzing…" : "Run analysis"}
          </Button>
        </form>

        {status.kind === "done" ? (
          <div className="rounded-lg border border-border bg-muted p-3 text-sm">
            <p className="whitespace-pre-wrap">
              Analyzed {status.analyzed} images{failureSuffix(status.failed)}.
              {results.length > 0 ? results.map((r) => `• Account ${r.accountId}: ${r.vehicleName}`).join("\n") : ""}
            </p>
          </div>
        ) : status.kind === "error" ? (
          <div className="rounded-lg border border-destructive bg-destructive/10 p-3 text-sm text-destructive-foreground">
            {status.message}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

function failureSuffix(failed: number): string {
  return failed > 0 ? `. ${failed} couldn't be read — their images may be missing or unreadable.` : ".";
}