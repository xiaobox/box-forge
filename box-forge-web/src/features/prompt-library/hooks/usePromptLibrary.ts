import { useState } from "react";
import { type DrawerTab } from "../lib/templateFilters";

export interface SaveDialogState {
  open: boolean;
  editingId: string | null;
}

export function usePromptLibrary() {
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTabRaw] = useState<DrawerTab>("style");
  const [activeTags, setActiveTags] = useState<string[]>([]); // 多选标签筛选；空 = 全部
  const [save, setSave] = useState<SaveDialogState>({ open: false, editingId: null });

  return {
    open,
    setOpen,
    activeTab,
    setActiveTab: (t: DrawerTab) => {
      setActiveTabRaw(t);
      setActiveTags([]); // 切 tab 重置分类
    },
    activeTags,
    toggleTag: (tag: string) =>
      setActiveTags((prev) =>
        prev.includes(tag) ? prev.filter((x) => x !== tag) : [...prev, tag],
      ),
    clearTags: () => setActiveTags([]),
    save,
    openCreate: () => setSave({ open: true, editingId: null }),
    openEdit: (id: string) => setSave({ open: true, editingId: id }),
    closeSave: () => setSave({ open: false, editingId: null }),
  };
}
