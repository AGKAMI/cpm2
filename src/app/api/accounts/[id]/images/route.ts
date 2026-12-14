/** FLEET LEDGER — Account images.
 * GET    /api/accounts/[id]/images — list images for an account
 * POST   /api/accounts/[id]/images — bulk upload images (multipart/form-data, field "files")
 */

import { after } from "next/server";
import { fail, ok } from "@/lib/route";
import { resolveFleetUser } from "@/lib/fleet-identity";
import { parseId } from "@/lib/http";
import {
  addAccountImages,
  getAccount,
  listAccountImages,
} from "@/lib/service-turso";
import { fleetUploadsMaxBytes, saveFleetUploads } from "@/lib/fleet-uploads";
import { analyzeFleetImageBatch, queueFleetImageAnalysis } from "@/lib/fleet-image-analysis";

type RouteContext = { params: Promise<{ id: string }> };

export const dynamic = "force-dynamic";

/** List all images for an account. */
export async function GET(
  request: Request,
  context: RouteContext,
) {
  try {
    const identity = await resolveFleetUser(request);
    const userId = identity?.userId;
    const { id } = await context.params;
    const accountId = parseId(id);
    // Pass the identity: listAccountImages is ownership-checked and returns
    // nothing without it (it used to be called without, leaking every
    // account's images by id).
    const images = await listAccountImages(accountId, userId);
    return ok({ images });
  } catch (err) {
    return fail(err);
  }
}

/** Bulk upload images for an account. */
export async function POST(
  request: Request,
  context: RouteContext,
) {
  try {
    const identity = await resolveFleetUser(request);
    const userId = identity?.userId;
    const { id } = await context.params;
    const accountId = parseId(id);

    // Verify account exists and is owned by the user before accepting files
    await getAccount(accountId, userId);

    const formData = await request.formData();
    const files = formData.getAll("files") as File[];

    if (!files || files.length === 0) {
      return fail({
        status: 400,
        body: { error: { code: "missing_files", message: "No files provided." } },
      });
    }

    // Validate every file BEFORE writing any bytes — a rejected batch must
    // not leave half its images stored.
    const staged: { filename: string; buffer: Buffer }[] = [];
    for (const file of files) {
      if (!file.type.startsWith("image/")) {
        return fail({
          status: 400,
          body: {
            error: {
              code: "invalid_file_type",
              message: `File "${file.name}" must be an image.`,
            },
          },
        });
      }

      const ext = file.name.split(".").pop() ?? "jpg";
      const filename = `${crypto.randomUUID()}.${ext}`;

      const bytes = await file.arrayBuffer();
      const buffer = Buffer.from(bytes);
      if (buffer.byteLength > fleetUploadsMaxBytes()) {
        return fail({
          status: 400,
          body: {
            error: {
              code: "file_too_large",
              message: `Image "${file.name}" is too large (max ${Math.round(
                fleetUploadsMaxBytes() / 1048576,
              )}MB).`,
            },
          },
        });
      }
      staged.push({ filename, buffer });
    }

    // DB-backed (see lib/fleet-uploads.ts) — the old disk write crashed with
    // EROFS on serverless (read-only FS) and every upload 500'd. Written in
    // parallel: the files are independent, so the round-trips overlap.
    await saveFleetUploads(staged);

    const imageUrls = staged.map(
      (s) => `/api/accounts/${accountId}/images/${s.filename}`,
    );

    const inserted = await addAccountImages(accountId, imageUrls, userId);
    // Analysis is asynchronous via the scheduled worker. A queue-write hiccup
    // must not turn a successful image upload into a failed upload; the worker
    // also backfills any image missing a queue row.
    try {
      await queueFleetImageAnalysis(inserted.map((image) => ({ id: image.id, accountId })));
      // Next's after() is backed by the platform's post-response lifetime on
      // Vercel. Process a small slice now; the authenticated cron worker drains
      // the rest and backfills older galleries.
      after(async () => {
        try {
          await analyzeFleetImageBatch(Math.min(inserted.length, 2));
        } catch (error) {
          console.error("[fleet-image-analysis] background pass failed", error);
        }
      });
    } catch (error) {
      console.error("[fleet-image-analysis] unable to queue uploaded images", error);
    }
    return ok({ images: inserted }, 201);
  } catch (err) {
    return fail(err);
  }
}
