import JSZip from "jszip";

export async function fetchToUint8(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`下载失败: ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 8000);
}

export async function downloadFromUrl(url: string, name: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`下载失败: ${res.status}`);
  downloadBlob(await res.blob(), name);
}

export async function zipAndDownload(
  items: { name: string; url: string }[],
  filename = "sprites.zip",
): Promise<void> {
  const zip = new JSZip();
  const folder = zip.folder("sprites");
  await Promise.all(
    items.map(async (it) => {
      folder?.file(it.name, await fetchToUint8(it.url));
    }),
  );
  downloadBlob(await zip.generateAsync({ type: "blob" }), filename);
}
