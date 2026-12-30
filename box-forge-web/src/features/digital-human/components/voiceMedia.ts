// Vite only records the filenames here. The static media stays optional and
// is served from public/voice, without adding samples to the JS bundle.
const assets = new Set(Object.keys(import.meta.glob("/public/voice/**/*.{webp,wav,mp3}")));

export function hasVoiceMedia(path: string): boolean {
  return assets.has("/public" + path);
}
