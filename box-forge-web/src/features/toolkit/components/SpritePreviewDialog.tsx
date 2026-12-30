import { useState } from "react";
import { Download } from "lucide-react";
import {
  Alert,
  ForgeDialogClose,
  ForgeDialogCloseButton,
  ForgeDialogContent,
  ForgeDialogRoot,
  ForgeDialogTitle,
} from "../../../shared/components/forge";
import { downloadFromUrl } from "../lib/downloadSprites";
import type { SpriteItem } from "../../../lib/types";

interface Props {
  sprite: SpriteItem | null;
  onClose: () => void;
}

export function SpritePreviewDialog({ sprite, onClose }: Props) {
  const [dlError, setDlError] = useState<string | null>(null);

  async function handleDownload(url: string, name: string) {
    setDlError(null);
    try {
      await downloadFromUrl(url, name);
    } catch {
      setDlError("下载失败，请重新提取后再试");
    }
  }

  return (
    <ForgeDialogRoot
      open={!!sprite}
      onOpenChange={(o) => {
        if (!o) {
          setDlError(null);
          onClose();
        }
      }}
    >
      <ForgeDialogContent size="sm" hideClose>
        {sprite && (
          <div className="sp-modal">
            <ForgeDialogTitle className="sr-only">{sprite.name}</ForgeDialogTitle>
            <ForgeDialogClose asChild>
              <ForgeDialogCloseButton className="absolute right-4 top-4 z-10" />
            </ForgeDialogClose>
            <div className="sp-modal-preview">
              <img src={sprite.url} alt={sprite.name} />
            </div>
            <div className="sp-modal-meta">
              <span className="sp-modal-name">{sprite.name}</span>
              <span className="sp-modal-dim">
                {sprite.w}×{sprite.h}
              </span>
            </div>
            {dlError && <Alert variant="error">{dlError}</Alert>}
            <button
              type="button"
              className="sp-modal-dl"
              onClick={() => handleDownload(sprite.url, sprite.name)}
            >
              <Download strokeWidth={1.9} />
              下载
            </button>
          </div>
        )}
      </ForgeDialogContent>
    </ForgeDialogRoot>
  );
}
