import type { ReactNode } from "react";
import type { PrimaryTeamNode } from "../teams/types";
import { ToggleGroup } from "../../../shared/components/forge";

/**
 * 作用域切换：选一级团队 + 二级团队（本期仅 system_admin 可达，ADR-9）。
 * 模型权限按二级团队配置，所以必须先定位到一个二级团队才能编辑策略。
 * 收进一个面板卡片：两行 segmented 选择器 + 底部当前作用域摘要，给编辑提供定位上下文。
 */
interface Props {
  primaryTeams: PrimaryTeamNode[];
  selectedPrimaryId: string | null;
  selectedSecondaryId: string | null;
  onSelectPrimary: (id: string) => void;
  onSelectSecondary: (id: string) => void;
}

function ScopeRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="w-14 shrink-0 text-xs font-medium text-fg-subtle">{label}</span>
      {children}
    </div>
  );
}

export function TeamScopePicker({
  primaryTeams,
  selectedPrimaryId,
  selectedSecondaryId,
  onSelectPrimary,
  onSelectSecondary,
}: Props) {
  const selectedPrimary = primaryTeams.find((t) => t.id === selectedPrimaryId) ?? null;
  const secondaries = selectedPrimary?.secondary_teams ?? [];
  const selectedSecondary = secondaries.find((s) => s.id === selectedSecondaryId) ?? null;
  const primaryOptions = primaryTeams.map((p) => ({ value: p.id, label: p.name }));
  const secondaryOptions = secondaries.map((s) => ({
    value: s.id,
    label: s.name,
    count: s.member_count,
  }));

  return (
    <div className="flex flex-col gap-3.5 rounded-2xl border border-border bg-surface-1/70 p-4">
      <ScopeRow label="一级团队">
        {selectedPrimaryId && (
          <ToggleGroup
            value={selectedPrimaryId}
            onValueChange={onSelectPrimary}
            options={primaryOptions}
            ariaLabel="一级团队"
          />
        )}
      </ScopeRow>

      <ScopeRow label="二级团队">
        {secondaries.length === 0 ? (
          <span className="text-xs text-fg-subtle">该团队还没有二级团队</span>
        ) : (
          selectedSecondaryId && (
            <ToggleGroup
              value={selectedSecondaryId}
              onValueChange={onSelectSecondary}
              options={secondaryOptions}
              ariaLabel="二级团队"
            />
          )
        )}
      </ScopeRow>

      {selectedPrimary && (
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 border-t border-border/70 pt-3 text-xs text-fg-muted">
          <span className="text-fg-subtle">当前作用域</span>
          <span className="font-medium text-fg">{selectedPrimary.name}</span>
          {selectedSecondary ? (
            <>
              <span className="text-fg-subtle/70" aria-hidden>
                /
              </span>
              <span className="font-medium text-fg">{selectedSecondary.name}</span>
              <span className="text-fg-subtle/70" aria-hidden>
                ·
              </span>
              <span className="tabular-nums text-fg">{selectedSecondary.member_count} 名成员可用</span>
            </>
          ) : (
            <span className="text-fg-subtle">· 选一个二级团队开始配置</span>
          )}
        </div>
      )}
    </div>
  );
}
