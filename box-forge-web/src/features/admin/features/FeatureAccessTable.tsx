import { useId } from "react";
import { Table, TableBody, TableContainer, TableHead, TableHeaderCell, TableHeaderRow } from "../../../shared/components/forge";
import { FeatureAccessRow } from "../feature-access/FeatureAccessRow";
import type { FeatureAccessRow as AccessRow, FeatureCatalogItem } from "../feature-access/types";
import "./feature-access.css";

export function FeatureAccessTable({ feature, rows, subjectType, teamDescriptionId }: { feature: FeatureCatalogItem; rows: AccessRow[]; subjectType: AccessRow["subject_type"]; teamDescriptionId?: string }) {
  const tableId = useId();
  const columns = subjectType === "user" ? ["成员", "团队", "使用状态", "授权操作"] : ["团队", "归属", "团队开通"];
  const headerIds = columns.map((_, index) => `${tableId}-${index}`);
  return <TableContainer className="feature-access-table-container"><Table aria-label={`${feature.name}开放范围`} className={`feature-access-table feature-access-table--${subjectType} table-fixed`}>
    <TableHead className="feature-access-table-head"><TableHeaderRow>
      {columns.map((label, index) => <TableHeaderCell key={label} id={headerIds[index]} scope="col" className="normal-case tracking-normal text-fg-muted">{label}</TableHeaderCell>)}
    </TableHeaderRow></TableHead>
    <TableBody>{rows.map(row => <FeatureAccessRow key={`${row.subject_type}-${row.subject.id}-${feature.key}`} feature={feature} row={row} mode="manage" showSubject presentation="table" tableHeaderIds={headerIds} teamDescriptionId={teamDescriptionId} />)}</TableBody>
  </Table></TableContainer>;
}
