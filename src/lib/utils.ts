export function cn(...inputs: (string | undefined | null | false)[]) {
  return inputs.filter(Boolean).join(" ");
}

/**
 * Save a same-origin resource to disk with the given filename. A bare
 * <a download href> is ignored by in-app webviews (the Telegram Mini App
 * and many mobile browsers), which is why image "download" buttons did
 * nothing there. Fetching to a blob and clicking a temporary anchor works
 * across those webviews. Call only from client event handlers.
 */
export type DownloadOutcome = "saved" | "shared" | "cancelled";

export async function downloadImage(url: string, filename: string): Promise<DownloadOutcome> {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
  const blob = await res.blob();
  const file = new File([blob], filename, { type: blob.type || "image/jpeg" });

  // Phone / in-app webviews (iOS + Android) silently drop an anchor's download
  // attribute, so the file never lands. The Web Share API hands a real File to
  // the OS share sheet, where "Save to Files" / "Save Image" actually saves it.
  const nav = navigator as Navigator & {
    canShare?: (data?: { files?: File[] }) => boolean;
    share?: (data?: { files?: File[]; title?: string }) => Promise<void>;
  };
  if (nav.canShare?.({ files: [file] }) && typeof nav.share === "function") {
    try {
      await nav.share({ files: [file], title: filename });
      return "shared";
    } catch (err) {
      // Dismissed the sheet: nothing failed, nothing saved.
      if (err instanceof DOMException && err.name === "AbortError") return "cancelled";
      // Any other share failure: fall through to the anchor below.
    }
  }

  // Desktop fallback: object-URL anchor download.
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(href);
  return "saved";
}
