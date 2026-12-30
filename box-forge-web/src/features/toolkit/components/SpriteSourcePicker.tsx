import { useEffect, useState } from "react";
import { Images } from "lucide-react";
import { LibraryAssetModal } from "../../image-to-video/components/LibraryAssetModal";
import type { SpriteSource } from "../hooks/useSpriteExtract";

const INPUT_ID = "sprite-file-input";

interface Props {
  source: SpriteSource;
  onFile: (file: File) => void;
  onAsset: (assetId: string, previewUrl: string) => void;
  onClear: () => void;
}

export function SpriteSourcePicker({ source, onFile, onAsset, onClear }: Props) {
  const [showLib, setShowLib] = useState(false);
  const [drag, setDrag] = useState(false);
  const [dims, setDims] = useState("");

  // Read intrinsic dimensions of the chosen source for the meta line.
  useEffect(() => {
    setDims("");
    if (!source) return;
    const img = new Image();
    img.onload = () => setDims(`${img.naturalWidth}×${img.naturalHeight}`);
    img.src = source.previewUrl;
  }, [source]);

  const name =
    source?.kind === "file" ? source.file.name : source ? "我的作品图片" : "";
  const sizeLabel =
    source?.kind === "file" ? `${(source.file.size / 1024 / 1024).toFixed(2)}MB` : "";
  const sub = source ? [dims, sizeLabel].filter(Boolean).join(" · ") || "—" : "";

  function pick() {
    document.getElementById(INPUT_ID)?.click();
  }

  return (
    <>
      <button
        type="button"
        className={`sp-drop${drag ? " drag" : ""}`}
        aria-label="上传精灵表图片"
        onClick={pick}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const f = e.dataTransfer.files[0];
          if (f?.type.startsWith("image/")) onFile(f);
        }}
      >
        <span className="sp-drop-thumb sp-checker">
          {source && <img src={source.previewUrl} alt="" />}
        </span>
        {source ? (
          <span className="sp-drop-meta">
            <span className="sp-drop-name">{name}</span>
            <span className="sp-drop-sub">{sub}</span>
          </span>
        ) : (
          <span className="sp-drop-empty">点击或拖拽选图</span>
        )}
        <span className="sp-drop-action">{source ? "更换" : "选择"}</span>
      </button>
      <div className="sp-drop-hint">支持 PNG / JPG / WEBP · 复制图片后在本页 ⌘V 直接粘贴</div>

      <div className="sp-source-actions">
        <button type="button" className="sp-link" onClick={() => setShowLib(true)}>
          <Images strokeWidth={1.75} />
          从我的作品选
        </button>
        {source && (
          <button type="button" className="sp-link muted" onClick={onClear}>
            清除
          </button>
        )}
      </div>

      <input
        id={INPUT_ID}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />

      {showLib && (
        <LibraryAssetModal
          mode="single"
          maxPick={1}
          onClose={() => setShowLib(false)}
          onPick={(assetIds) => {
            const id = assetIds[0];
            if (id) onAsset(id, `/api/v1/assets/${id}/card`);
            setShowLib(false);
          }}
        />
      )}
    </>
  );
}
