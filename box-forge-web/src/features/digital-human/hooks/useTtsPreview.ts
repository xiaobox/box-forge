import { useCallback, useEffect, useRef, useState } from "react";
import { previewTtsAudio } from "../api";
import { countUnicodeCodePoints } from "../../../lib/textLength";
import type { VoiceLanguage } from "./useAvatarForm";

const TTS_TEXT_MAX = 1000;

export interface TtsPreviewParams {
  text: string;
  voiceId: string;
  voiceLanguage: VoiceLanguage;
  voiceSpeed: number;
  enabled: boolean;
}

export type TtsPreviewStatus = "idle" | "loading" | "ready" | "error";

interface Snapshot {
  text: string;
  voiceId: string;
  voiceLanguage: VoiceLanguage;
  voiceSpeed: number;
}

interface Locked extends Snapshot {
  token: string;
  audioUrl: string;
}

function snapshotEquals(a: Snapshot, b: Snapshot): boolean {
  return (
    a.text === b.text &&
    a.voiceId === b.voiceId &&
    a.voiceLanguage === b.voiceLanguage &&
    a.voiceSpeed === b.voiceSpeed
  );
}

export function useTtsPreview(params: TtsPreviewParams) {
  const [status, setStatus] = useState<TtsPreviewStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [locked, setLocked] = useState<Locked | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const inFlightRef = useRef(false);

  const current: Snapshot = {
    text: params.text.trim(),
    voiceId: params.voiceId,
    voiceLanguage: params.voiceLanguage,
    voiceSpeed: params.voiceSpeed,
  };

  const stop = useCallback(() => {
    audioRef.current?.pause();
    audioRef.current = null;
    setIsPlaying(false);
  }, []);

  // 参数一变（或切走 tts）→ 作废锁定，避免把旧音频锁进新参数
  useEffect(() => {
    if (locked && (!params.enabled || !snapshotEquals(locked, current))) {
      stop();
      setLocked(null);
      setStatus("idle");
    }
    if (status === "error") {
      setStatus("idle");
      setError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current.text, current.voiceId, current.voiceLanguage, current.voiceSpeed, params.enabled]);

  useEffect(() => () => stop(), [stop]);

  const play = useCallback((url: string) => {
    stop();
    const audio = new Audio(url);
    audio.onended = () => setIsPlaying(false);
    audioRef.current = audio;
    audio.play().catch(() => {
      // play() can reject with AbortError when paused mid-play; benign
    });
    setIsPlaying(true);
  }, [stop]);

  const canPreview =
    params.enabled &&
    Boolean(current.text) &&
    countUnicodeCodePoints(current.text) <= TTS_TEXT_MAX &&
    Boolean(current.voiceId) &&
    status !== "loading";

  const preview = useCallback(async () => {
    if (!canPreview || inFlightRef.current) return;
    inFlightRef.current = true;
    setStatus("loading");
    setError(null);
    try {
      const res = await previewTtsAudio({
        text: current.text,
        voice_id: current.voiceId,
        voice_language: current.voiceLanguage,
        voice_speed: current.voiceSpeed,
      });
      setLocked({ ...current, token: res.token, audioUrl: res.audio_url });
      setStatus("ready");
      play(res.audio_url);
    } catch {
      setStatus("error");
      setError("试听失败，请稍后重试");
    } finally {
      inFlightRef.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canPreview, current.text, current.voiceId, current.voiceLanguage, current.voiceSpeed, play]);

  const togglePlay = useCallback(() => {
    if (!locked) return;
    if (isPlaying) stop();
    else play(locked.audioUrl);
  }, [locked, isPlaying, stop, play]);

  const lockValid =
    locked !== null && params.enabled && snapshotEquals(locked, current);

  return {
    status,
    error,
    isPlaying,
    canPreview,
    isLocked: lockValid,
    reuseToken: lockValid ? locked.token : null,
    preview,
    togglePlay,
    stop,
  };
}
