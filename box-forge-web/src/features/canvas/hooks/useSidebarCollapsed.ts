import { useCallback, useState } from "react";

const KEY = "box-forge-canvas-sidebar";

function read(): boolean {
  try {
    return window.localStorage.getItem(KEY) === "collapsed";
  } catch {
    return false;
  }
}

/** 画布侧栏收起状态（浏览器本地记忆，只是方便，读写失败当展开）。 */
export function useSidebarCollapsed(): [boolean, (collapsed: boolean) => void] {
  const [collapsed, setCollapsed] = useState(read);
  const update = useCallback((next: boolean) => {
    setCollapsed(next);
    try {
      window.localStorage.setItem(KEY, next ? "collapsed" : "open");
    } catch {
      // 忽略
    }
  }, []);
  return [collapsed, update];
}
