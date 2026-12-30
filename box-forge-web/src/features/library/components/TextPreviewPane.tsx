import { AlertCircle, Check, Copy, RotateCw } from "lucide-react";
import { useMemo } from "react";
import { Alert, Button, Tag } from "../../../shared/components/forge";
import { ForgeShimmer } from "../../../shared/loading";
import { useAssetText, useCopyAssetText, type AssetTextSource, type CopyState } from "../hooks/useAssetText";
import {
  parseLightMarkdown,
  toPlainText,
  type InlinePart,
  type ListItem,
  type SubList,
  type TextBlock,
} from "../lib/lightMarkdown";

interface Props {
  assetId: string;
  /** 列表已带的摘要：全文到达前先占位，避免空白闪烁。 */
  excerpt?: string | null;
  charCount?: number | null;
  /** 默认 true。只看（画布只读查看）传 false：复制全文就是把作品带走，收起。 */
  copyable?: boolean;
  /** 全文从哪读（画布模版示例，C48）；不给时读作品全文接口。「复制全文」同样按它取。 */
  textSource?: AssetTextSource | null;
}

const COPY_LABELS: Record<CopyState, string> = {
  idle: "复制全文",
  copying: "正在复制",
  copied: "已复制",
  error: "复制失败，再试一次",
};

function Inline({ parts }: { parts: InlinePart[] }) {
  return (
    <>
      {parts.map((part, i) =>
        part.bold ? (
          <strong key={i} className="font-semibold text-fg">
            {part.text}
          </strong>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </>
  );
}

/** 挂在某一项下面的子列表：有序同样写原文序号，无序用空心圆点与父级区分。 */
function SubListView({ list }: { list: SubList }) {
  if (list.ordered) {
    return (
      <ol start={list.numbers[0]} className="mt-1 list-decimal space-y-1 pl-5">
        {list.items.map((parts, i) => (
          <li key={i} value={list.numbers[i]}>
            <Inline parts={parts} />
          </li>
        ))}
      </ol>
    );
  }
  return (
    <ul className="mt-1 list-[circle] space-y-1 pl-5">
      {list.items.map((parts, i) => (
        <li key={i}>
          <Inline parts={parts} />
        </li>
      ))}
    </ul>
  );
}

function ItemBody({ item }: { item: ListItem }) {
  return (
    <>
      <Inline parts={item.parts} />
      {item.sub?.map((sub, j) => <SubListView key={j} list={sub} />)}
    </>
  );
}

function Block({ block }: { block: TextBlock }) {
  if (block.type === "heading") {
    // display 字体只用于 xl 及以上（接口约定 Typography），正文标题走 sans。
    const className =
      block.level === 1 ? "text-lg font-semibold text-fg" : "text-base font-semibold text-fg";
    return block.level === 1 ? (
      <h3 className={className}>
        <Inline parts={block.parts} />
      </h3>
    ) : (
      <h4 className={className}>
        <Inline parts={block.parts} />
      </h4>
    );
  }
  if (block.type === "list" && block.ordered) {
    // 每项带原文序号：空行隔开的松散列表、带子要点的编号小节、从 3 起的列表都不重编号。
    return (
      <ol start={block.numbers[0]} className="list-decimal space-y-1 pl-5">
        {block.items.map((item, i) => (
          <li key={i} value={block.numbers[i]}>
            <ItemBody item={item} />
          </li>
        ))}
      </ol>
    );
  }
  if (block.type === "list") {
    return (
      <ul className="list-disc space-y-1 pl-5">
        {block.items.map((item, i) => (
          <li key={i}>
            <ItemBody item={item} />
          </li>
        ))}
      </ul>
    );
  }
  return (
    <p>
      {block.lines.map((line, i) => (
        <span key={i}>
          {i > 0 && <br />}
          <Inline parts={line} />
        </span>
      ))}
    </p>
  );
}

function CopyIcon({ state }: { state: CopyState }) {
  if (state === "copying") {
    return (
      <span className="forge-dots" aria-hidden>
        <span />
        <span />
        <span />
      </span>
    );
  }
  if (state === "copied") return <Check size={14} strokeWidth={2} className="text-success" />;
  if (state === "error") return <AlertCircle size={14} strokeWidth={1.75} className="text-error" />;
  return <Copy size={14} strokeWidth={1.75} />;
}

/** 详情弹层左侧：文本作品全文（经 GET /assets/{id}/text，保留换行 + 轻渲染）。 */
export function TextPreviewPane({ assetId, excerpt, charCount, copyable = true, textSource = null }: Props) {
  const { data, isLoading, isError, refetch } = useAssetText(assetId, true, textSource);
  const { copy, prefetch, state } = useCopyAssetText(assetId, textSource);
  const blocks = useMemo(() => parseLightMarkdown(data?.text ?? ""), [data?.text]);
  const plainExcerpt = useMemo(() => (excerpt ? toPlainText(excerpt) : ""), [excerpt]);
  const count = data?.char_count ?? charCount ?? null;
  const copyLabel = COPY_LABELS[state];

  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border/40 px-6 py-3">
        <div className="flex items-center gap-2">
          <Tag variant="neutral">文本</Tag>
          {count !== null && (
            <span className="text-xs tabular-nums text-fg-subtle">
              全文 · {count.toLocaleString("zh-CN")} 字
            </span>
          )}
        </div>
        {/* 进行中不用 disabled（会让键盘焦点丢失），重复点击由 hook 直接忽略。 */}
        {copyable && (
          <Button
            variant="anvil"
            size="sm"
            onClick={() => void copy()}
            onPointerEnter={prefetch}
            onFocus={prefetch}
            disabled={!data}
            aria-busy={state === "copying"}
            title={copyLabel}
            iconLeft={<CopyIcon state={state} />}
            className={state === "copying" ? "cursor-progress" : undefined}
          >
            {copyLabel}
          </Button>
        )}
      </div>
      {data?.truncated && (
        <div className="shrink-0 px-6 pt-4">
          <Alert variant="warning">内容已达到长度上限，结尾可能不完整</Alert>
        </div>
      )}
      <div
        data-testid="text-preview-body"
        role="region"
        aria-label="全文"
        tabIndex={0}
        className="forge-scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ember-500/40"
      >
        {isLoading ? (
          <div className="max-w-[68ch] space-y-3">
            {plainExcerpt && (
              <p className="whitespace-pre-wrap text-sm leading-7 text-fg-muted">{plainExcerpt}</p>
            )}
            <ForgeShimmer className="h-4 w-4/5" />
            <ForgeShimmer className="h-4 w-3/5" />
          </div>
        ) : isError ? (
          <div className="flex flex-col items-start gap-3">
            <p className="text-sm text-fg-muted">全文加载失败，稍后再试一次。</p>
            <Button
              variant="anvil"
              size="sm"
              onClick={() => void refetch()}
              iconLeft={<RotateCw size={14} strokeWidth={1.75} />}
            >
              重新加载
            </Button>
          </div>
        ) : (
          <article className="max-w-[68ch] space-y-4 text-sm leading-7 text-fg">
            {blocks.map((block, i) => (
              <Block key={i} block={block} />
            ))}
          </article>
        )}
      </div>
    </div>
  );
}
