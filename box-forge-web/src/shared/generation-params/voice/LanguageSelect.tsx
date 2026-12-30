import { Languages } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger } from "../../components/forge";
import { isAutoLanguage, languageLabel } from "../../../features/text-to-speech/lib/languageLabels";

export function LanguageSelect({
  languages,
  value,
  onChange,
  variant = "page",
}: {
  languages: string[];
  value: string;
  onChange: (v: string) => void;
  /** compact = 画布浮层：触发器 36px。 */
  variant?: "page" | "compact";
}) {
  const autoValue = languages.find((l) => isAutoLanguage(l)) ?? languages[0];
  const effectiveValue = value || autoValue;
  const orderedLanguages = orderLanguagesWithAutoFirst(languages);

  return (
    <div>
      <Select value={effectiveValue} onValueChange={onChange}>
        {/* 「语种」标签内嵌进 trigger（左 muted 标签 + 右选中值），不再单占一行 */}
        <SelectTrigger aria-label="选择语种" size={variant === "compact" ? "sm" : "md"}>
          <span className="shrink-0 text-xs font-medium text-fg-muted">语种</span>
          <span className="ml-auto truncate text-fg">{languageLabel(effectiveValue)}</span>
        </SelectTrigger>
        <SelectContent>
          {orderedLanguages.map((l) => (
            <SelectItem key={l} value={l}>
              <span className="inline-flex min-w-0 items-center gap-2">
                <Languages size={14} strokeWidth={1.8} className="shrink-0 text-fg-subtle" />
                <span className="truncate">{languageLabel(l)}</span>
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {!isAutoLanguage(effectiveValue) && (
        <p className={variant === "compact" ? "mt-1 text-2xs text-fg-subtle" : "mt-1.5 text-2xs text-fg-subtle"}>
          已指定语种，可提升该语种发音质量
        </p>
      )}
    </div>
  );
}

function orderLanguagesWithAutoFirst(languages: string[]): string[] {
  const auto = languages.find((l) => isAutoLanguage(l));
  if (!auto) return languages;
  return [auto, ...languages.filter((l) => !isAutoLanguage(l))];
}
