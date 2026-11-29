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
export async function downloadImage(url: string, filename: string): Promise<void> {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
  const blob = await res.blob();
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(href);
}
