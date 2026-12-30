type Listener = (assetId: string, generationId: string | null) => void;

const listeners = new Set<Listener>();

export function onAssetDeleted(cb: Listener): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function fireAssetDeleted(assetId: string, generationId: string | null): void {
  for (const cb of listeners) cb(assetId, generationId);
}
