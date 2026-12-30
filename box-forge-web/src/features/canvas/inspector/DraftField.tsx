import type { ChangeEvent, InputHTMLAttributes, KeyboardEvent } from "react";
import { Input, Textarea } from "../../../shared/components/forge";
import { cx } from "../../../shared/components/forge/utils";
import { READONLY_FOCUS_CLASS } from "./fieldStyles";
import { useDraftCommit } from "./useDraftCommit";

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "defaultValue"> {
  value: string;
  /**
   * 离开输入框（或回车）时才提交，且只在改过时提交：一次修改 = 一步撤销。
   * 返回 false = 没收下（如名称不合格）：输入框留着用户打的内容，再次聚焦接着改，Esc 才回到原值。
   */
  onCommit: (value: string) => boolean | void;
  /** Esc 放弃了这次编辑（调用方清掉当场说明之类）。 */
  onDiscard?: () => void;
  /** 多行（长文字）：回车换行，只有离开时提交。 */
  multiline?: boolean;
  rows?: number;
  /** 给了就在停止输入这么久后先存一次（每次停顿一步撤销），不必等离开输入框。 */
  idleCommitMs?: number;
  /** 单行、不带表单外观（浮层头部的名称这类「看起来是标题、点了能改」的字段）；外观全由 className 给。 */
  bare?: boolean;
}

/**
 * 画布浮层里的输入框（自 growth editors/DraftField 搬来，加「停顿即存」）。规则：
 * - 打字只改本地草稿；离开输入框（单行回车）时存；Esc 放弃还没存的这一段（已经停顿存上的不动）。
 * - 输入法组字中的 Esc / 回车只作用于候选（isComposing 或 Safari 的 keyCode 229），不放弃也不提交。
 * - 提交没被收下（onCommit 返回 false）：留着用户打的内容，再聚焦接着改。
 * - 给了 idleCommitMs：停止输入这么久先存一次，每次停顿一步撤销；输入法组字中不存，组字中的回车不提交。
 * - 没有还没存的输入时跟随外部的值（撤销 / 重做 / 别的页签）；有的时候显示自己的，外部改动不覆盖正在打的内容。
 * - 输入框被摘掉（浮层关闭、换选节点）时浏览器不补发失焦：还没存的在卸载前存上。
 * 规则的实现在 useDraftCommit（提示词编辑器共用）。
 */
export function DraftField({
  value,
  onCommit,
  multiline = false,
  rows = 3,
  idleCommitMs,
  bare = false,
  onDiscard,
  onKeyDown,
  className,
  ...rest
}: Props) {
  const draft = useDraftCommit(value, onCommit, { idleCommitMs, onDiscard });

  function handleKey(event: KeyboardEvent<HTMLInputElement & HTMLTextAreaElement>) {
    // 输入法组字中（Safari 确认候选时 keyCode 是 229）：Esc 只取消候选、回车只确认候选，都不动这次编辑
    const composing = event.nativeEvent.isComposing || event.keyCode === 229 || draft.isComposing();
    if (event.key === "Escape" && !composing) {
      draft.cancel();
      event.currentTarget.blur();
    } else if (event.key === "Enter" && !multiline && !composing) {
      event.currentTarget.blur();
    }
    onKeyDown?.(event);
  }

  const shared = {
    value: draft.shown,
    onFocus: draft.onFocus,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => draft.change(event.target.value),
    onCompositionStart: draft.onCompositionStart,
    onCompositionEnd: draft.onCompositionEnd,
    onBlur: draft.finish,
    onKeyDown: handleKey,
  };
  if (multiline) {
    return (
      <Textarea
        {...shared}
        compact
        rows={rows}
        aria-label={rest["aria-label"]}
        placeholder={rest.placeholder}
        disabled={rest.disabled}
        readOnly={rest.readOnly}
        aria-readonly={rest["aria-readonly"]}
        maxLength={rest.maxLength}
        className={cx(className, rest.readOnly && READONLY_FOCUS_CLASS)}
      />
    );
  }
  if (bare) return <input {...rest} {...shared} className={className} />;
  return <Input dense {...rest} {...shared} className={className} />;
}
