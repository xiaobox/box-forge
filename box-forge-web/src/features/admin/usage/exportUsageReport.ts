import type { UsageDimension, UsagePeriodCount, UsageRow, UsageStats } from "./types";

const DIMENSION_LABEL: Record<UsageDimension, string> = {
  project: "按项目",
  team: "按团队",
  user: "按个人",
};

const SUMMARY_ROWS: Array<{ key: keyof UsageStats["summary"]; label: string }> = [
  { key: "day", label: "今日" },
  { key: "week", label: "本周" },
  { key: "month", label: "本月" },
];

interface UsageReportInput {
  stats: UsageStats;
  dimension: UsageDimension;
  rows: UsageRow[];
  scopeLabel: string;
  search?: string;
  exportedAt: Date;
}

function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? "" : String(value);
  if (!/[",\r\n]/.test(text)) return text;
  return `"${text.replaceAll('"', '""')}"`;
}

function csvLine(values: Array<string | number | null | undefined>): string {
  return values.map(csvCell).join(",");
}

function shanghaiParts(date: Date): Record<string, string> {
  const formatter = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  return Object.fromEntries(formatter.formatToParts(date).map((p) => [p.type, p.value]));
}

function formatExportedAt(date: Date): string {
  const p = shanghaiParts(date);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second} Asia/Shanghai`;
}

export function buildUsageReportFilename(dimension: UsageDimension, exportedAt: Date): string {
  const p = shanghaiParts(exportedAt);
  return `box-forge-usage-${dimension}-${p.year}${p.month}${p.day}-${p.hour}${p.minute}${p.second}.csv`;
}

function summaryValues(task: UsagePeriodCount, asset: UsagePeriodCount): Array<string | number> {
  return [
    task.total,
    task.image,
    task.video,
    task.digital_human,
    task.audio,
    task.text,
    asset.total,
    asset.image,
    asset.video,
    asset.digital_human,
    asset.audio,
    asset.text,
  ];
}

export function buildUsageReportCsv({
  stats,
  dimension,
  rows,
  scopeLabel,
  search,
  exportedAt,
}: UsageReportInput): string {
  const lines = [
    csvLine(["box-forge 使用统计报表"]),
    csvLine(["导出时间", formatExportedAt(exportedAt)]),
    csvLine(["统计范围", scopeLabel]),
    csvLine(["统计维度", DIMENSION_LABEL[dimension]]),
  ];

  if (dimension === "user") {
    lines.push(csvLine(["姓名筛选", search?.trim() || "全部"]));
  }

  lines.push(
    "",
    csvLine([
      "汇总（当前时间窗）",
      "任务合计",
      "任务图像",
      "任务视频",
      "任务数字人",
      "任务语音",
      "任务文本",
      "作品合计",
      "作品图像",
      "作品视频",
      "作品数字人",
      "作品语音",
      "作品文本",
    ]),
    ...SUMMARY_ROWS.map(({ key, label }) =>
      csvLine([label, ...summaryValues(stats.summary[key], stats.asset_summary[key])]),
    ),
    "",
    csvLine([
      "明细（当前维度）",
      "",
      "任务时间窗",
      "",
      "",
      "作品时间窗",
      "",
      "",
      "累计任务类型",
      "",
      "",
      "",
      "",
      "",
      "累计作品类型",
    ]),
    csvLine([
      "维度",
      "说明",
      "任务今日",
      "任务本周",
      "任务本月",
      "作品今日",
      "作品本周",
      "作品本月",
      "任务累计图像",
      "任务累计视频",
      "任务累计数字人",
      "任务累计语音",
      "任务累计文本",
      "任务累计全部",
      "作品累计图像",
      "作品累计视频",
      "作品累计数字人",
      "作品累计语音",
      "作品累计文本",
      "作品累计全部",
      "维度ID",
    ]),
    ...rows.map((row) =>
      csvLine([
        row.label,
        row.sublabel,
        row.day,
        row.week,
        row.month,
        row.asset_day,
        row.asset_week,
        row.asset_month,
        row.image,
        row.video,
        row.digital_human,
        row.audio,
        row.text,
        row.total,
        row.asset_image,
        row.asset_video,
        row.asset_digital_human,
        row.asset_audio,
        row.asset_text,
        row.asset_total,
        row.key,
      ]),
    ),
  );

  return lines.join("\r\n");
}

export function downloadUsageReport(input: UsageReportInput): void {
  const csv = `\ufeff${buildUsageReportCsv(input)}`;
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = buildUsageReportFilename(input.dimension, input.exportedAt);
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
