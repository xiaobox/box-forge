/**
 * Save a remote asset URL to the user's local Downloads folder, with a clean
 * derived filename. Uses fetch→blob→a.download under the hood so it works
 * across origins (the asset CDN can't always be told to send
 * `Content-Disposition: attachment` for us).
 *
 * The cost: the entire file is buffered in memory. Fine for images (≤ a few
 * MB) and short videos (10–50 MB). For very large files we'd want to switch
 * to a streamed approach.
 */
export async function downloadAsset(url: string, filename: string): Promise<void> {
  const res = await fetch(url, { credentials: "omit" });
  if (!res.ok) {
    throw new Error(`下载失败：${res.status} ${res.statusText}`);
  }
  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = filename;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    // Slight delay before revoking so the click handler has time to consume.
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1_000);
  }
}

/**
 * Construct a friendly filename from generation metadata.
 * Example: `box-forge-20260507-152314-gpt-image-2-a1b2c3.png`.
 */
export function makeAssetFilename(opts: {
  modelId: string;
  isVideo: boolean;
  createdAt: string;
  assetId: string;
  /** Optional override for file extension (otherwise inferred from URL/kind). */
  url?: string;
}): string {
  const { modelId, isVideo, createdAt, assetId, url } = opts;
  const ts = new Date(createdAt);
  const yyyy = ts.getUTCFullYear();
  const mm = String(ts.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(ts.getUTCDate()).padStart(2, "0");
  const hh = String(ts.getUTCHours()).padStart(2, "0");
  const mi = String(ts.getUTCMinutes()).padStart(2, "0");
  const ss = String(ts.getUTCSeconds()).padStart(2, "0");
  const datePart = `${yyyy}${mm}${dd}-${hh}${mi}${ss}`;

  const slug = modelId
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

  const short = assetId.replace(/-/g, "").slice(0, 6);

  let ext: string;
  if (url) {
    const pathname = new URL(url, "https://box-forge.local").pathname;
    const m = pathname.match(/\.([a-zA-Z0-9]{2,5})$/);
    ext = m?.[1]?.toLowerCase() ?? (isVideo ? "mp4" : "png");
  } else {
    ext = isVideo ? "mp4" : "png";
  }

  return `box-forge-${datePart}-${slug}-${short}.${ext}`;
}
