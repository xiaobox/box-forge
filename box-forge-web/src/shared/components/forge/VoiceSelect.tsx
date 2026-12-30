import { memo, useMemo } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { ChevronDown, Info } from "lucide-react";
import { VIDU_VOICES, type ViduVoice } from "../../../data/viduVoices";

interface Props {
  /** 当前选中的 voice_id；required=true 时 "" 表示尚未选择。 */
  value: string;
  onChange: (voiceId: string) => void;
  required?: boolean;
  /** page = 生成页（左侧 w-20 标签列）；compact = 画布浮层（标签上置、下拉 h-9、不带 ⓘ）。 */
  variant?: "page" | "compact";
}

/**
 * Vidu 音色选择器：按语言分组的下拉。302 个音色用 chip 渲染会爆屏，
 * native select + optgroup 是最干净的方案——浏览器原生支持大列表 + 键盘搜索。
 *
 * required=true 时占位项不可提交；用于 Vidu/LipSync 文本驱动。
 */
export const VoiceSelect = memo(function VoiceSelect({
  value,
  onChange,
  required = false,
  variant = "page",
}: Props) {
  // 按语言分组（中文普通话最常用，放最前）
  const groups = useMemo(() => {
    const map = new Map<string, ViduVoice[]>();
    for (const voice of VIDU_VOICES) {
      const list = map.get(voice.language) ?? [];
      list.push(voice);
      map.set(voice.language, list);
    }
    // 自定义语言顺序：中文系列优先，其它按使用频率
    const order = [
      "中文 (普通话)",
      "中文 (粤语)",
      "英文",
      "日文",
      "韩文",
      "西班牙文",
      "葡萄牙文",
      "法文",
      "德文",
      "意大利文",
      "俄文",
      "印尼文",
      "土耳其文",
      "阿拉伯文",
      "荷兰文",
      "乌克兰文",
      "越南文",
    ];
    const sorted: Array<[string, ViduVoice[]]> = [];
    for (const lang of order) {
      const list = map.get(lang);
      if (list) sorted.push([lang, list]);
    }
    // 兜底：order 未列的语言追加（防止数据更新后漏渲染）
    for (const [lang, list] of map.entries()) {
      if (!order.includes(lang)) sorted.push([lang, list]);
    }
    return sorted;
  }, []);

  const compact = variant === "compact";
  const info = (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>
        <button
          type="button"
          aria-label="查看原始字段名：voice_id"
          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-fg-subtle/70 outline-none transition-colors duration-instant hover:bg-surface-2 hover:text-fg-muted focus-visible:ring-2 focus-visible:ring-ember-500/40"
        >
          <Info size={11} strokeWidth={1.75} />
        </button>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          side="top"
          align="start"
          sideOffset={6}
          className="z-50 max-w-[280px] rounded-md bg-surface-3 px-3 py-2.5 text-2xs leading-relaxed text-fg shadow-elev-3"
        >
          <div className="flex items-center gap-1.5">
            <span className="text-fg-subtle">API 字段</span>
            <code className="rounded bg-bg/60 px-1.5 py-0.5 font-mono text-[10px] text-ember-text">
              voice_id
            </code>
          </div>
          <div className="mt-1.5 text-2xs leading-snug text-fg-subtle">
            共 {VIDU_VOICES.length} 个音色，按语言分组
          </div>
          <Tooltip.Arrow className="fill-surface-3" />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
  const select = (
    <select
      aria-label="选择音色"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      required={required}
      aria-invalid={required && !value ? true : undefined}
      className={
        compact
          ? "h-9 w-full appearance-none rounded-md border border-border bg-surface-2/70 pl-3 pr-9 text-sm text-fg outline-none transition-colors duration-instant hover:border-border-strong/70 hover:bg-surface-2 focus-visible:border-ember-500/60 focus-visible:ring-2 focus-visible:ring-ember-500/30"
          : "h-10 w-full appearance-none rounded-md border border-border bg-surface-2/70 pl-3 pr-9 text-sm text-fg outline-none transition-colors duration-instant hover:border-border-strong/70 hover:bg-surface-2 focus-visible:border-ember-500/60 focus-visible:ring-2 focus-visible:ring-ember-500/30"
      }
    >
      <option value="" disabled={required}>
        {required ? "请选择音色" : "不指定"}
      </option>
      {groups.map(([lang, voices]) => (
        <optgroup key={lang} label={lang}>
          {voices.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name} · {v.id}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
  const chevron = (
    <ChevronDown
      size={16}
      strokeWidth={1.75}
      className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-fg-muted"
    />
  );

  if (compact) {
    return (
      <div className="flex flex-col gap-1.5" data-param-variant="compact">
        <div className="flex items-center gap-1">
          <p className="text-xs font-medium text-fg-muted">音色</p>
          <span className="text-2xs text-fg-subtle">{required ? "必选" : "可选"}</span>
        </div>
        <div className="relative min-w-0">
          {select}
          {chevron}
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-3">
      <div className="w-20 shrink-0 pt-1.5">
        <div className="flex items-center gap-1">
          <p className="text-sm font-medium text-fg">音色</p>
          {info}
        </div>
        <p className="mt-0.5 text-2xs leading-tight text-fg-subtle">
          {required ? "必选" : "可选"}
        </p>
      </div>
      <div className="relative min-w-0 max-w-[360px] flex-1">
        {select}
        {chevron}
      </div>
    </div>
  );
});
