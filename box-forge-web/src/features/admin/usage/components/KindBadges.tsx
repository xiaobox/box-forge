import { ImageIcon, Film, UserRound, AudioLines, FileText } from "lucide-react";
import { Badge } from "../../../../shared/components/forge";

interface Props {
  image: number;
  video: number;
  digitalHuman: number;
  audio: number;
  text: number;
  testIdPrefix?: string;
}

const ENTRIES: Array<{
  key: "image" | "video" | "digital_human" | "audio" | "text";
  Icon: typeof ImageIcon;
  tint: string;
  label: string;
}> = [
  { key: "image", label: "图片", Icon: ImageIcon, tint: "text-ember-text" },
  { key: "video", label: "视频", Icon: Film, tint: "text-spark-text" },
  { key: "digital_human", label: "数字人", Icon: UserRound, tint: "text-fg-muted" },
  { key: "audio", label: "语音", Icon: AudioLines, tint: "text-fg-muted" },
  { key: "text", label: "文本", Icon: FileText, tint: "text-fg-muted" },
];

/**
 * 明细行的类型分布：图 / 视频 / 数字人 / 语音 / 文本 计数 badge。
 * 计数为 0 的类型不渲染（表格保持稀疏）；只有一种类型时写「全是图片」——
 * 这时计数等于旁边的总数，不再写一遍；全 0 不渲染。
 */
export function KindBadges({
  image,
  video,
  digitalHuman,
  audio,
  text,
  testIdPrefix = "kind",
}: Props) {
  const counts = { image, video, digital_human: digitalHuman, audio, text };
  const visible = ENTRIES.filter(({ key }) => counts[key] > 0);

  if (visible.length === 0) return null;
  const single = visible.length === 1;

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {visible.map(({ key, label, Icon, tint }) => (
        <Badge
          key={key}
          data-testid={`${testIdPrefix}-badge-${key}`}
          variant="neutral"
          className="gap-1.5 whitespace-nowrap rounded-md border-transparent bg-surface-2 px-2 py-1 text-[11px] leading-none tracking-normal"
        >
          <Icon size={12} strokeWidth={2} className={tint} aria-hidden />
          {single ? (
            <span>全是{label}</span>
          ) : (
            <>
              <span>{label}{" "}</span>
              <span className="tabular-nums font-medium text-fg-muted">
                {counts[key].toLocaleString("en-US")}
              </span>
            </>
          )}
        </Badge>
      ))}
    </span>
  );
}
