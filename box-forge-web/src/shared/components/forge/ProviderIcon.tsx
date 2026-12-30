import { memo } from "react";
import type { CSSProperties } from "react";

/**
 * ProviderIcon — brand mark resolved from a model_id.
 *
 * Recognizable AI-vendor monograms drawn from simple-icons (CC0 / MIT) where
 * available, plus tasteful in-house glyphs for vendors not yet upstream.
 * Each icon is a single 24x24 path with a brand color so it tints cleanly on
 * either theme. Wrapped in a small surface-tinted chip via <ProviderChip>
 * for use next to model_id strings.
 */

type ProviderKey =
  | "openai"
  | "openai_compatible"
  | "gemini"
  | "alibaba"
  | "bytedance"
  | "kuaishou"
  | "minimax"
  | "vidu"
  | "happyhorse"
  | "flux"
  | "stepfun"
  | "indextts"
  | "mock";

interface ProviderMeta {
  label: string;
  /** Native brand color, used both for fill and tinted chip bg. */
  color: string;
  /** SVG path data on a 24×24 viewBox. */
  path: string;
}

const PROVIDERS: Record<ProviderKey, ProviderMeta> = {
  openai_compatible: {
    label: "OpenAI 兼容",
    color: "#4A8DFF",
    path: "M7 2h2.5v5h5V2H17v5h3v3h-1v2a7 7 0 0 1-5.5 6.84V22h-3v-3.16A7 7 0 0 1 5 12v-2H4V7h3Z",
  },
  openai: {
    label: "OpenAI",
    color: "#10A37F",
    path:
      "M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z",
  },
  gemini: {
    label: "Google",
    color: "#4285F4",
    path:
      "M11.04 19.32Q12 21.51 12 24q0-2.49.93-4.68.96-2.19 2.58-3.81t3.81-2.55Q21.51 12 24 12q-2.49 0-4.68-.93a12.3 12.3 0 0 1-3.81-2.58 12.3 12.3 0 0 1-2.58-3.81Q12 2.49 12 0q0 2.49-.96 4.68-.93 2.19-2.55 3.81a12.3 12.3 0 0 1-3.81 2.58Q2.49 12 0 12q2.49 0 4.68.96 2.19.93 3.81 2.55t2.55 3.81",
  },
  alibaba: {
    label: "Alibaba",
    color: "#FF6A00",
    path:
      "M3.996 4.517h5.291L8.01 6.324 4.153 7.506a1.668 1.668 0 0 0-1.165 1.601v5.786a1.668 1.668 0 0 0 1.165 1.6l3.857 1.183 1.277 1.807H3.996A3.996 3.996 0 0 1 0 15.487V8.513a3.996 3.996 0 0 1 3.996-3.996m16.008 0h-5.291l1.277 1.807 3.857 1.182c.715.227 1.17.889 1.165 1.601v5.786a1.668 1.668 0 0 1-1.165 1.6l-3.857 1.183-1.277 1.807h5.291A3.996 3.996 0 0 0 24 15.487V8.513a3.996 3.996 0 0 0-3.996-3.996m-4.007 8.345H8.002v-1.804h7.995Z",
  },
  bytedance: {
    label: "ByteDance",
    color: "#4B71F2",
    path:
      "M19.8772 1.4685L24 2.5326v18.9426l-4.1228 1.0563V1.4685zm-13.3481 9.428l4.115 1.0641v8.9786l-4.115 1.0642v-11.107zM0 2.572l4.115 1.0642v16.7354L0 21.428V2.572zm17.4553 5.6205v11.107l-4.1228-1.0642V9.2568l4.1228-1.0642z",
  },
  kuaishou: {
    label: "Kuaishou",
    color: "#FF4906",
    path:
      "M18.315 12.264c2.33 0 4.218 1.88 4.218 4.2V19.8c0 2.32-1.888 4.2-4.218 4.2h-6.202a4.218 4.218 0 0 1-4.023-2.938l-3.676 1.833a2.04 2.04 0 0 1-2.731-.903 2.015 2.015 0 0 1-.216-.907v-5.94a2.03 2.03 0 0 1 2.035-2.024 2.044 2.044 0 0 1 .919.218l3.673 1.85a4.218 4.218 0 0 1 4.02-2.925zm-.062 2.162h-6.078c-1.153 0-2.09.921-2.108 2.065v3.247c0 1.148.925 2.081 2.073 2.1h6.113c1.153 0 2.09-.922 2.109-2.065v-3.247a2.104 2.104 0 0 0-2.074-2.1zM4.18 15.72a.554.554 0 0 0-.555.542v3.734a.556.556 0 0 0 .798.496l.01-.004 3.463-1.756V17.51l-3.467-1.73a.557.557 0 0 0-.249-.06zM9.28 0a5.667 5.667 0 0 1 4.98 2.965 4.921 4.921 0 0 1 3.36-1.317c2.714 0 4.913 2.177 4.913 4.863 0 2.686-2.2 4.863-4.912 4.863a4.921 4.921 0 0 1-3.996-2.034 5.651 5.651 0 0 1-4.345 2.034c-3.131 0-5.67-2.546-5.67-5.687C3.61 2.546 6.149 0 9.28 0Zm8.34 3.926c-1.441 0-2.61 1.157-2.61 2.585s1.169 2.585 2.61 2.585c1.443 0 2.612-1.157 2.612-2.585s-1.169-2.585-2.611-2.585zM9.28 2.287a3.395 3.395 0 0 0-3.39 3.4c0 1.877 1.518 3.4 3.39 3.4a3.395 3.395 0 0 0 3.39-3.4c0-1.878-1.518-3.4-3.39-3.4z",
  },
  // Custom monograms for vendors not in simple-icons.
  minimax: {
    label: "MiniMax",
    color: "#7B5BFF",
    // Stylized "M" with two crisp peaks.
    path:
      "M3 4 L3 20 L6.6 20 L6.6 11.4 L10.4 17.6 L13.6 17.6 L17.4 11.4 L17.4 20 L21 20 L21 4 L17.6 4 L12 13.4 L6.4 4 Z",
  },
  vidu: {
    label: "Vidu",
    color: "#FF6B47",
    // V with rounded vertex.
    path:
      "M3.4 4 L7.6 4 L12 16.8 L16.4 4 L20.6 4 L13.4 22 L10.6 22 Z",
  },
  happyhorse: {
    label: "HappyHorse",
    color: "#A06CD5",
    // 4-pointed sparkle.
    path:
      "M12 2 L13.6 9 L20.6 10.6 L13.6 12.2 L12 19.2 L10.4 12.2 L3.4 10.6 L10.4 9 Z",
  },
  flux: {
    label: "Black Forest Labs",
    color: "#1E1E1E",
    // Hexagon —— BFL 简形商标。
    path:
      "M12 2.5 L20.6 7.5 L20.6 16.5 L12 21.5 L3.4 16.5 L3.4 7.5 Z",
  },
  stepfun: {
    label: "StepFun",
    color: "#3D7BFF",
    // Stylized step / staircase glyph.
    path:
      "M3 19 L8 19 L8 14 L13 14 L13 9 L18 9 L18 4 L21 4 L21 22 L3 22 Z",
  },
  indextts: {
    label: "IndexTTS",
    // 无已知第三方官方品牌色；复用设计系统既有 --iris token（接口约定 / ProjectColor），
    // 不发明新 hex（兼容性约束 附带纪律）。
    color: "#FF5BC2",
    // "iT" 字母标：i 的点+竖、T 的横+竖，纯直线拼接（与同组自定义 monogram 同范式）。
    path:
      "M3 3 L6 3 L6 6 L3 6 Z M3 8 L6 8 L6 20 L3 20 Z M9 3 L21 3 L21 6 L9 6 Z M13.5 6 L16.5 6 L16.5 20 L13.5 20 Z",
  },
  mock: {
    label: "Mock",
    color: "#8A8278",
    // Simple workshop hammer profile.
    path:
      "M14.2 3 L21 9.8 L18.4 12.4 L15.4 9.4 L11.6 13.2 L13.6 15.2 L11.4 17.4 L4.4 10.4 L6.6 8.2 L8.6 10.2 L12.4 6.4 L9.4 3.4 Z",
  },
};

/**
 * classifyModel — logical_id → 品牌 key（fallback "mock"）。
 *
 * 逐字镜像后端 `app/providers/ucloud/_common.py::derive_vendor`，两份必须永久同步——
 * 新模型前缀不规范两处都漏会被当 mock **静默过滤掉**（兼容性约束）。
 * 后端据此填 ModelInfoOut.vendor（F7 策略树厂商批量分组复用同一 key）；前端这份只为本地上色 +
 * isMockModel 选择器过滤。kling / hailuo 用 includes（substring）而非 startsWith 是载重的：
 * 大写厂商名前缀不在词首。
 */
export function classifyModel(modelId: string): ProviderKey {
  const id = modelId.toLowerCase();
  if (id.startsWith("openai/text/") || id.startsWith("openai/image/")) return "openai_compatible";
  if (id.startsWith("openai/") || id.startsWith("gpt-")) return "openai";
  if (id.startsWith("veo") || id.startsWith("gemini")) return "gemini";
  if (id.startsWith("doubao")) return "bytedance";
  if (id.startsWith("wan-ai") || id.startsWith("wan2") || id.startsWith("wan3") || id.startsWith("qwen"))
    return "alibaba";
  if (id.includes("kling")) return "kuaishou";
  if (id.startsWith("minimax") || id.includes("hailuo")) return "minimax";
  if (id.startsWith("vidu")) return "vidu";
  if (id.startsWith("happyhorse")) return "happyhorse";
  if (id.startsWith("flux") || id.startsWith("black-forest-labs"))
    return "flux";
  if (id.startsWith("stepfun")) return "stepfun";
  // TTS 前缀映射 —— 逐字镜像后端 derive_vendor（app/providers/ucloud/_common.py）。
  if (id.startsWith("speech-")) return "minimax";
  if (id.startsWith("indexteam")) return "indextts";
  if (id.startsWith("mock")) return "mock";
  return "mock";
}

export function getProviderMeta(modelId: string) {
  return PROVIDERS[classifyModel(modelId)];
}

/** Unknown vendors currently share the mock fallback. */
export function isMockModel(modelId: string): boolean {
  return classifyModel(modelId) === "mock";
}

interface IconProps {
  modelId: string;
  size?: number;
  className?: string;
  /** Override fill; defaults to brand color. */
  fill?: string;
  title?: string;
}

export const ProviderIcon = memo(function ProviderIcon({
  modelId,
  size = 14,
  className,
  fill,
  title,
}: IconProps) {
  const meta = getProviderMeta(modelId);
  return (
    <svg
      role="img"
      aria-label={title ?? meta.label}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={className}
      fill={fill ?? meta.color}
    >
      <title>{title ?? meta.label}</title>
      <path d={meta.path} />
    </svg>
  );
});

interface ChipProps {
  modelId: string;
  /** Inner icon size in px. Chip pads ~6px around it. Default 14. */
  size?: number;
  className?: string;
  style?: CSSProperties;
}

/**
 * ProviderChip — brand icon nested in a brand-tinted square chip.
 * Use next to model_id labels in selectors and result strips.
 */
export const ProviderChip = memo(function ProviderChip({
  modelId,
  size = 14,
  className,
  style,
}: ChipProps) {
  const meta = getProviderMeta(modelId);
  const dim = size + 12;
  return (
    <span
      aria-hidden
      className={
        "inline-flex shrink-0 items-center justify-center rounded-md " +
        (className ?? "")
      }
      style={{
        width: dim,
        height: dim,
        backgroundColor: `${meta.color}1A`,
        color: meta.color,
        ...style,
      }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="currentColor"
      >
        <path d={meta.path} />
      </svg>
    </span>
  );
});
