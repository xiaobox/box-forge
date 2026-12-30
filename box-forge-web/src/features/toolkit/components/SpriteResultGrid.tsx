import { useState } from "react";
import { Alert, Button } from "../../../shared/components/forge";
import { useLibrarySelection } from "../../library/hooks/useLibrarySelection";
import { zipAndDownload } from "../lib/downloadSprites";
import { SpritePreviewDialog } from "./SpritePreviewDialog";
import type { SpriteItem } from "../../../lib/types";

function pad3(n: number) {
  return String(n).padStart(3, "0");
}

export function SpriteResultGrid({ sprites }: { sprites: SpriteItem[] }) {
  const sel = useLibrarySelection();
  const [preview, setPreview] = useState<SpriteItem | null>(null);
  const [dlError, setDlError] = useState<string | null>(null);
  const ids = sprites.map((s) => String(s.index));
  const selectedItems = sprites.filter((s) => sel.selectedIds.has(String(s.index)));

  async function handleZipDownload(items: { name: string; url: string }[]) {
    setDlError(null);
    try {
      await zipAndDownload(items);
    } catch {
      setDlError("下载失败，请重新提取后再试");
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {dlError && <Alert variant="error">{dlError}</Alert>}

      <div className="sp-grid-head">
        <span className="t">独立 sprite</span>
        <span className="n">{sprites.length}</span>
        <span className="gsp" />
        {sel.selectionMode ? (
          <>
            <Button variant="ghost" size="sm" onClick={() => sel.selectAllVisible(ids)}>
              全选
            </Button>
            <Button variant="ghost" size="sm" onClick={sel.exitSelectionMode}>
              完成
            </Button>
          </>
        ) : (
          <>
            <span className="h">点任意一张单独下载</span>
            <Button variant="anvil" size="sm" onClick={sel.enterSelectionMode}>
              多选
            </Button>
          </>
        )}
      </div>

      <div className="sp-grid">
        {sprites.map((s) => {
          const sid = String(s.index);
          const selected = sel.selectedIds.has(sid);
          return (
            <button
              type="button"
              key={s.index}
              aria-label={s.name}
              className={`sp-cell${selected ? " selected" : ""}`}
              onClick={() => (sel.selectionMode ? sel.toggleSelected(sid) : setPreview(s))}
            >
              <div className="sp-cell-img sp-checker">
                <img src={s.url} alt={s.name} loading="lazy" />
              </div>
              <div className="sp-cell-cap">
                <span className="num">#{pad3(s.index)}</span>
                <span className="dim">
                  {s.w}×{s.h}
                </span>
              </div>
              {sel.selectionMode && (
                <span className="sp-cell-check">{selected ? "✓" : ""}</span>
              )}
            </button>
          );
        })}
      </div>

      {sel.selectionMode && selectedItems.length > 0 && (
        <div className="sp-floatbar">
          <span className="cnt">已选 {selectedItems.length}</span>
          <Button
            variant="forge"
            size="sm"
            onClick={() => handleZipDownload(selectedItems.map((s) => ({ name: s.name, url: s.url })))}
          >
            下载选中
          </Button>
          <Button variant="ghost" size="sm" onClick={sel.exitSelectionMode}>
            取消
          </Button>
        </div>
      )}

      <SpritePreviewDialog sprite={preview} onClose={() => setPreview(null)} />
    </div>
  );
}
