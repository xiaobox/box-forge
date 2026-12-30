import { useCallback, useEffect, useRef, useState } from "react";
import { fetchVoicePreview } from "../api";

export interface UseVoicePreviewResult {
  play: (voiceId: string) => void;
  prefetch: (voiceIds: string[]) => void;
  stop: () => void;
  playingVoiceId: string | null;
  loadingVoiceId: string | null;
  error: string | null;
}

const PREVIEW_FAILED_MESSAGE = "试听失败，请稍后再试";
const PREFETCH_LIMIT = 6;

/**
 * 音色试听：POST /tts/voice-preview 全局缓存端点接入。同 (modelId, voiceId) 只发一次
 * 请求（Map<voiceId,url> ref 缓存）；弹窗打开/hover 时可后台预热首屏音色，play 会复用
 * 飞行中的预热请求；单例 `<audio>` ref，播 B 自动停 A；modelId 切换时缓存与播放态一并
 * 作废（不同模型 voice_id 可能撞名）。
 */
export function useVoicePreview(modelId: string): UseVoicePreviewResult {
  const modelIdRef = useRef(modelId);
  const cacheRef = useRef<Map<string, string>>(new Map());
  const inflightRef = useRef<Map<string, Promise<string>>>(new Map());
  const preloadedAudioRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const requestSeqRef = useRef(0);
  const loadingVoiceIdRef = useRef<string | null>(null);

  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
  const [loadingVoiceId, setLoadingVoiceId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const stop = useCallback(() => {
    requestSeqRef.current += 1; // 作废任何还在飞的请求
    loadingVoiceIdRef.current = null;
    audioRef.current?.pause();
    audioRef.current = null;
    setPlayingVoiceId(null);
    setLoadingVoiceId(null);
  }, []);

  const fetchPreviewUrl = useCallback(
    (voiceId: string) => {
      const requestModelId = modelId;
      const cached = cacheRef.current.get(voiceId);
      if (cached) return Promise.resolve(cached);

      const inflight = inflightRef.current.get(voiceId);
      if (inflight) return inflight;

      const promise = fetchVoicePreview(modelId, voiceId)
        .then((res) => {
          if (modelIdRef.current !== requestModelId) {
            throw new Error("stale_voice_preview");
          }
          cacheRef.current.set(voiceId, res.audio_url);
          return res.audio_url;
        })
        .finally(() => {
          inflightRef.current.delete(voiceId);
        });
      inflightRef.current.set(voiceId, promise);
      return promise;
    },
    [modelId],
  );

  const warmAudio = useCallback((voiceId: string, url: string) => {
    if (preloadedAudioRef.current.has(voiceId)) return;
    try {
      const audio = new Audio(url);
      audio.preload = "auto";
      audio.load();
      preloadedAudioRef.current.set(voiceId, audio);
    } catch {
      // 浏览器不允许预加载时，URL 缓存仍能省掉最慢的合成请求。
    }
  }, []);

  // 切模型：不同模型的 voice_id 可能撞名，缓存与播放态一并作废，重新来过。
  useEffect(() => {
    modelIdRef.current = modelId;
    cacheRef.current = new Map();
    inflightRef.current = new Map();
    preloadedAudioRef.current = new Map();
    stop();
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelId]);

  useEffect(() => () => stop(), [stop]);

  const playUrl = useCallback(
    (voiceId: string, url: string) => {
      audioRef.current?.pause();
      const audio = preloadedAudioRef.current.get(voiceId) ?? new Audio(url);
      audio.onended = () => setPlayingVoiceId((cur) => (cur === voiceId ? null : cur));
      try {
        audio.currentTime = 0;
      } catch {
        // 部分浏览器在 metadata 未就绪时不允许 seek；直接播放即可。
      }
      audioRef.current = audio;
      void audio.play().catch(() => {
        setPlayingVoiceId((cur) => (cur === voiceId ? null : cur));
        setError(PREVIEW_FAILED_MESSAGE);
      });
      setPlayingVoiceId(voiceId);
    },
    [],
  );

  const prefetch = useCallback(
    (voiceIds: string[]) => {
      const ids = Array.from(new Set(voiceIds)).slice(0, PREFETCH_LIMIT);
      for (const voiceId of ids) {
        if (cacheRef.current.has(voiceId) && preloadedAudioRef.current.has(voiceId)) continue;
        void fetchPreviewUrl(voiceId)
          .then((url) => warmAudio(voiceId, url))
          .catch(() => {
            // 预热失败不打扰用户；真正点击试听时会走可见错误提示。
          });
      }
    },
    [fetchPreviewUrl, warmAudio],
  );

  const play = useCallback(
    (voiceId: string) => {
      setError(null);
      const cached = cacheRef.current.get(voiceId);
      if (cached) {
        warmAudio(voiceId, cached);
        playUrl(voiceId, cached);
        return;
      }
      if (loadingVoiceIdRef.current === voiceId) return; // 已在飞，防重复请求
      const seq = ++requestSeqRef.current;
      loadingVoiceIdRef.current = voiceId;
      setLoadingVoiceId(voiceId);
      fetchPreviewUrl(voiceId)
        .then((res) => {
          if (requestSeqRef.current !== seq) return; // 已被 stop/切模型作废
          loadingVoiceIdRef.current = null;
          setLoadingVoiceId(null);
          warmAudio(voiceId, res);
          playUrl(voiceId, res);
        })
        .catch(() => {
          if (requestSeqRef.current !== seq) return;
          loadingVoiceIdRef.current = null;
          setLoadingVoiceId(null);
          setError(PREVIEW_FAILED_MESSAGE);
        });
    },
    [fetchPreviewUrl, playUrl, warmAudio],
  );

  return { play, prefetch, stop, playingVoiceId, loadingVoiceId, error };
}
