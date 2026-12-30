/** 管理中心「画布模版」—— mirror `box-forge-api/app/schemas/canvas_templates.py` 的管理中心一节（计划 C42）。 */

export type AdminTemplateScope = "all" | "manageable";

export interface AdminTemplateOwner {
  id: string;
  name: string;
  primary_team_label: string | null;
  secondary_team_label: string | null;
}

export interface AdminTemplateEditor {
  id: string;
  name: string;
}

export interface AdminCanvasTemplateItem {
  id: string;
  title: string;
  is_system: boolean;
  is_example: boolean;
  owner: AdminTemplateOwner | null;
  version: number;
  updated_at: string;
  last_editor: AdminTemplateEditor | null;
  can_maintain: boolean;
}

export interface AdminCanvasTemplatePage {
  items: AdminCanvasTemplateItem[];
  next_cursor: string | null;
}
