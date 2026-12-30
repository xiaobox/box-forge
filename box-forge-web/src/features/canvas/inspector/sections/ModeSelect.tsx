import { TriangleAlert } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger } from "../../../../shared/components/forge/Select";
import { MODE_LABEL } from "../../lib/generateNodes";
import type { VideoMode } from "../../types";

const MODE_HINT: Readonly<Record<VideoMode, string>> = {
  t2v: "只用文字描述",
  first: "从一张图开始动起来",
  first_last: "从首帧过渡到尾帧",
  reference: "参考图里的人物、风格或场景",
  edit: "修改一段现有的视频",
};

interface Props {
  value: VideoMode;
  modes: readonly VideoMode[];
  /** 当前模式系列支不支持（不支持时触发器与下拉里都是警示项）。 */
  supported: boolean;
  onChange: (mode: VideoMode) => void;
  /** 下拉打开时（清掉上一次被拦的说明）。 */
  onOpen?: () => void;
}

/** 视频输入模式（spec §6.3）：只列当前系列有的模式，每项一句说明。 */
export function ModeSelect({ value, modes, supported, onChange, onOpen }: Props) {
  return (
    <Select
      value={value}
      onOpenChange={(open) => {
        if (open) onOpen?.();
      }}
      onValueChange={(next) => {
        if (next) onChange(next as VideoMode);
      }}
    >
      <SelectTrigger size="sm" aria-label="输入模式" aria-invalid={!supported || undefined} className="w-full">
        <span className="flex min-w-0 items-center gap-2">
          {!supported && <TriangleAlert size={13} className="shrink-0 text-warning" aria-hidden />}
          <span className="truncate text-sm font-medium text-fg">{MODE_LABEL[value]}</span>
          {!supported && <span className="truncate text-2xs text-warning">当前模型不支持</span>}
        </span>
      </SelectTrigger>
      <SelectContent>
        {!supported && (
          <SelectItem value={value} disabled>
            <span className="text-warning">{`${MODE_LABEL[value]}（当前模型不支持）`}</span>
          </SelectItem>
        )}
        {modes.map((mode) => (
          <SelectItem key={mode} value={mode}>
            <span className="flex flex-col">
              <span>{MODE_LABEL[mode]}</span>
              <span className="text-2xs text-fg-muted">{MODE_HINT[mode]}</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
