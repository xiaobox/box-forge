import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createGeneration, listModels } from "../api";
import type { Generation, ModelInfo } from "../api";
import type { GenerationCreate } from "../../../lib/types";
import { useAuthStore } from "../../auth/store";
import { modelsQueryKey } from "../../text-to-image/api";
import {
  getGenerationById,
  probeLiveAssetIds,
} from "../../reuse-generation/api";
import { countUnicodeCodePoints } from "../../../lib/textLength";
import { useTtsPreview } from "./useTtsPreview";

export type AudioSource = "upload" | "tts";
export type VoiceLanguage = "zh" | "en";

const AVATAR_MODEL_FILTER = (m: ModelInfo) => m.kind === "digital_human";
const TTS_TEXT_MAX = 1000;

export interface BuildAvatarPayloadInput {
  modelId: string;
  promptMax: number;
  prompt: string;
  audioSource: AudioSource;
  imageAssetId: string | null;
  audioAssetId: string | null;
  ttsText: string;
  voiceId: string;
  voiceLanguage: VoiceLanguage;
  voiceSpeed: number;
  selectedProjectId?: string | null;
  ttsAudioToken?: string | null;
}

export function buildAvatarPayload(
  input: BuildAvatarPayloadInput,
): GenerationCreate | string {
  const prompt = input.prompt.trim();
  if (countUnicodeCodePoints(prompt) > input.promptMax) {
    return `表演提示超过 ${input.promptMax} 字`;
  }
  if (!input.imageAssetId) return "请先上传形象参考图";

  const params: Record<string, string | number> = { audio_source: input.audioSource };
  const inputAssetIds: string[] = [input.imageAssetId];

  if (input.audioSource === "upload") {
    if (!input.audioAssetId) return "请先上传音频，或切换到「文字转语音」";
    inputAssetIds.push(input.audioAssetId);
  } else {
    const text = input.ttsText.trim();
    if (!text) return "请输入要让形象说出的文字";
    const textLength = countUnicodeCodePoints(text);
    if (textLength > TTS_TEXT_MAX) {
      return `文字超过 ${TTS_TEXT_MAX} 字（当前 ${textLength} 字）`;
    }
    if (!input.voiceId) return "请选择音色";
    params.tts_text = text;
    params.voice_id = input.voiceId;
    params.voice_language = input.voiceLanguage;
    params.voice_speed = input.voiceSpeed;
    if (input.ttsAudioToken) params.tts_audio_token = input.ttsAudioToken;
  }

  return {
    kind: "digital_human",
    model_id: input.modelId,
    prompt,
    params,
    input_asset_ids: inputAssetIds,
    project_id: input.selectedProjectId ?? null,
  };
}

interface Params {
  onCreated: (g: Generation) => void;
  isGenerating: boolean;
  reuseFromGenerationId?: string;
  reuseRequestKey?: number;
  /** 作品归属项目；省略/无效时后端兜底落默认项目。 */
  selectedProjectId?: string | null;
}

function parseAudioSource(raw: unknown): AudioSource {
  return raw === "tts" ? "tts" : "upload";
}

function parseVoiceLanguage(raw: unknown): VoiceLanguage {
  return raw === "en" ? "en" : "zh";
}

function parseVoiceSpeed(raw: unknown): number {
  let parsed: number | null = null;
  if (typeof raw === "number" && Number.isFinite(raw)) parsed = raw;
  if (typeof raw === "string" && raw.trim()) {
    const next = Number(raw);
    if (Number.isFinite(next)) parsed = next;
  }
  const speed = parsed ?? 1.0;
  return Math.min(2.0, Math.max(0.8, Math.round(speed * 10) / 10));
}

export function useAvatarForm({
  onCreated,
  isGenerating,
  reuseFromGenerationId,
  reuseRequestKey,
  selectedProjectId,
}: Params) {
  const user = useAuthStore((s) => s.user);
  const modelsQuery = useQuery({
    queryKey: modelsQueryKey(user),
    queryFn: listModels,
    staleTime: 30 * 60 * 1000,
  });
  const reuseQuery = useQuery({
    queryKey: ["avatar-reuse", reuseFromGenerationId, reuseRequestKey],
    queryFn: async () => {
      if (!reuseFromGenerationId) throw new Error("no reuse id");
      const snap = await getGenerationById(reuseFromGenerationId);
      const live = await probeLiveAssetIds(snap.input_asset_ids ?? []);
      return { snap, live };
    },
    enabled: Boolean(reuseFromGenerationId),
    staleTime: Infinity,
  });
  const avatarModels = useMemo(
    () => (modelsQuery.data ?? []).filter(AVATAR_MODEL_FILTER),
    [modelsQuery.data],
  );

  const [modelId, setModelId] = useState<string>("");
  const effectiveModelId = modelId || avatarModels[0]?.model_id || "";
  const selectedModel = avatarModels.find((model) => model.model_id === effectiveModelId);
  const promptMax = selectedModel?.prompt_max_length ?? 0;

  const [prompt, setPrompt] = useState("");
  const [audioSource, setAudioSource] = useState<AudioSource>("upload");
  const [imageAssetId, setImageAssetId] = useState<string | null>(null);
  const [audioAssetId, setAudioAssetId] = useState<string | null>(null);
  const [ttsText, setTtsText] = useState("");
  const [voiceId, setVoiceId] = useState("");
  const [voiceLanguage, setVoiceLanguage] = useState<VoiceLanguage>("zh");
  const [voiceSpeed, setVoiceSpeed] = useState(1.0);
  const ttsPreview = useTtsPreview({
    text: ttsText,
    voiceId,
    voiceLanguage,
    voiceSpeed,
    enabled: audioSource === "tts",
  });
  const [error, setError] = useState<string | null>(null);
  const lastAppliedReuseRef = useRef<{ id: string; key: number | undefined } | null>(null);

  useEffect(() => {
    if (!reuseQuery.data || !reuseFromGenerationId) return;
    if (avatarModels.length === 0) return;
    const last = lastAppliedReuseRef.current;
    if (last?.id === reuseFromGenerationId && last.key === reuseRequestKey) return;

    const { snap, live } = reuseQuery.data;
    if (snap.kind !== "digital_human") {
      setError("这条历史作品不是数字人，无法回填到数字人页面");
      lastAppliedReuseRef.current = { id: reuseFromGenerationId, key: reuseRequestKey };
      return;
    }

    const nextModel = avatarModels.some((m) => m.model_id === snap.model_id)
      ? snap.model_id
      : avatarModels[0]?.model_id;
    setModelId(nextModel ?? "");
    setPrompt(snap.prompt);
    const nextAudioSource = parseAudioSource(snap.params.audio_source);
    setAudioSource(nextAudioSource);

    const imageId = snap.input_asset_ids[0] ?? null;
    setImageAssetId(imageId && live.has(imageId) ? imageId : null);
    const audioId = snap.input_asset_ids[1] ?? null;
    setAudioAssetId(nextAudioSource === "upload" && audioId && live.has(audioId) ? audioId : null);

    setTtsText(typeof snap.params.tts_text === "string" ? snap.params.tts_text : "");
    setVoiceId(typeof snap.params.voice_id === "string" ? snap.params.voice_id : "");
    setVoiceLanguage(parseVoiceLanguage(snap.params.voice_language));
    setVoiceSpeed(parseVoiceSpeed(snap.params.voice_speed));
    setError(null);
    lastAppliedReuseRef.current = { id: reuseFromGenerationId, key: reuseRequestKey };
  }, [reuseQuery.data, reuseFromGenerationId, reuseRequestKey, avatarModels]);

  // 同步双击守卫：mutation.isPending 要等 re-render 才翻 true，双击的第二下
  // 仍看到 false，会重复提交数字人任务。镜像 useGenerationFormBase 的 inFlightRef。
  const inFlightRef = useRef(false);

  const mutation = useMutation({
    mutationFn: createGeneration,
    onSuccess: (g) => onCreated(g),
    onError: (e) => setError((e as Error).message),
    onSettled: () => {
      inFlightRef.current = false;
    },
  });

  function submit() {
    setError(null);
    if (inFlightRef.current || mutation.isPending || isGenerating) return;
    const payload = buildAvatarPayload({
      modelId: effectiveModelId,
      promptMax,
      prompt,
      audioSource,
      imageAssetId,
      audioAssetId,
      ttsText,
      voiceId,
      voiceLanguage,
      voiceSpeed,
      selectedProjectId,
      ttsAudioToken: audioSource === "tts" ? ttsPreview.reuseToken : null,
    });
    if (typeof payload === "string") {
      setError(payload);
      return;
    }
    inFlightRef.current = true;
    mutation.mutate(payload);
  }

  return {
    avatarModels,
    modelsLoading: modelsQuery.isLoading,
    modelId: effectiveModelId,
    setModelId,
    prompt,
    setPrompt,
    audioSource,
    setAudioSource,
    imageAssetId,
    setImageAssetId,
    audioAssetId,
    setAudioAssetId,
    ttsText,
    setTtsText,
    voiceId,
    setVoiceId,
    voiceLanguage,
    setVoiceLanguage,
    voiceSpeed,
    setVoiceSpeed,
    ttsPreview,
    error,
    submit,
    submitting: mutation.isPending || isGenerating,
    promptMax,
    ttsTextMax: TTS_TEXT_MAX,
  };
}
