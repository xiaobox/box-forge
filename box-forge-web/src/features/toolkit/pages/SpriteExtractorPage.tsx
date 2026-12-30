import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Alert } from "../../../shared/components/forge";
import { extractImageFromClipboard } from "../../../lib/clipboardImage";
import { getToolkitConfig, TOOLKIT_CONFIG_QUERY_KEY } from "../api";
import { zipAndDownload } from "../lib/downloadSprites";
import { SpriteParamsPanel } from "../components/SpriteParamsPanel";
import { SpriteProcessingCard } from "../components/SpriteProcessingCard";
import { SpriteResultGrid } from "../components/SpriteResultGrid";
import { SpriteSourcePicker } from "../components/SpriteSourcePicker";
import { useSpriteExtract } from "../hooks/useSpriteExtract";
import type { SpriteMethod } from "../../../lib/types";
import "../sprite.css";

const METHOD_USED_LABEL: Record<string, string> = {
  chroma: "色键 (CV)",
  matting: "AI Matting",
};

export function SpriteExtractorPage() {
  const config = useQuery({
    queryKey: TOOLKIT_CONFIG_QUERY_KEY,
    queryFn: getToolkitConfig,
    staleTime: 30 * 60 * 1000,
  });
  const x = useSpriteExtract();
  const [view, setView] = useState<"source" | "keyed">("keyed");
  const [zipError, setZipError] = useState<string | null>(null);
  const methods: readonly SpriteMethod[] = config.data?.methods ?? ["auto", "chroma"];

  // 全局粘贴：复制图片后在本页任意位置 ⌘V 即可作为源图（无需先聚焦上传卡）。
  const setFileSource = x.setFileSource;
  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      if (!e.clipboardData) return;
      const f = extractImageFromClipboard(e.clipboardData);
      if (f) {
        e.preventDefault();
        setFileSource(f);
      }
    }
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [setFileSource]);

  async function downloadAll() {
    setZipError(null);
    try {
      await zipAndDownload((x.result?.sprites ?? []).map((s) => ({ name: s.name, url: s.url })));
    } catch {
      setZipError("下载失败，请重新提取后再试");
    }
  }

  const info = x.result?.info;
  const showKeyed = x.stage === "done" && view === "keyed";
  const baseSrc =
    x.stage === "done" ? x.result?.source_url : x.source?.previewUrl;
  const bg = info ? info.bg.map((v) => Math.round(v)) : [0, 0, 0];

  return (
    <div className="sp-layout">
      {/* ── 左：源文件 + 参数（sticky 面板）── */}
      <div className="sp-panel">
        <div className="sp-sec">
          <div className="sp-sec-label">
            <span className="idx">01</span>
            <span className="rule" />
            <span className="lbl">SOURCE · 源文件</span>
          </div>
          <SpriteSourcePicker
            source={x.source}
            onFile={x.setFileSource}
            onAsset={x.setAssetSource}
            onClear={x.clearSource}
          />
        </div>
        <div className="sp-sec">
          <div className="sp-sec-label">
            <span className="idx">02</span>
            <span className="rule" />
            <span className="lbl">PARAMS · 参数</span>
          </div>
          <SpriteParamsPanel
            method={x.method}
            setMethod={x.setMethod}
            sensitivity={x.sensitivity}
            setSensitivity={x.setSensitivity}
            minArea={x.minArea}
            setMinArea={x.setMinArea}
            pad={x.pad}
            setPad={x.setPad}
            availableMethods={methods}
            onRun={x.submit}
            running={x.stage === "processing"}
            canRun={!!x.source}
          />
          {x.error && (
            <div className="mt-3">
              <Alert variant="error">{x.error}</Alert>
            </div>
          )}
        </div>
      </div>

      {/* ── 右：结果 ── */}
      <div className="sp-results">
        {x.stage === "done" && info && (
          <div className="sp-chips">
            <span className="sp-chip accent">
              方式 <b>{METHOD_USED_LABEL[info.method_used] ?? info.method_used}</b>
            </span>
            <span className="sp-chip">
              物件 <b>{info.count}</b>
            </span>
            <span className="sp-chip">
              尺寸 <b>{info.size[0]}×{info.size[1]}</b>
            </span>
            <span className="sp-chip swatch">
              背景 <i style={{ background: `rgb(${bg.join(",")})` }} />
              <b>{bg.join(" ")}</b>
            </span>
            <span className="sp-chip">
              耗时 <b>{info.elapsed_ms >= 1000 ? `${(info.elapsed_ms / 1000).toFixed(2)}s` : `${info.elapsed_ms}ms`}</b>
            </span>
            <span className="sp-chip-spacer" />
            <button type="button" className="sp-zip" onClick={downloadAll}>
              <Download strokeWidth={1.8} />
              打包下载全部 ZIP
            </button>
          </div>
        )}

        {x.stage === "done" && info?.matting_fallback && (
          <Alert variant="warning">该图背景较复杂，已用色键处理，效果可能有限。</Alert>
        )}
        {zipError && <Alert variant="error">{zipError}</Alert>}

        <div className="sp-preview-card">
          <div className="sp-stage sp-checker">
            {baseSrc && (
              <img src={baseSrc} alt="源图" style={{ opacity: showKeyed ? 0 : 1 }} />
            )}
            {x.stage === "done" && x.result && (
              <img src={x.result.preview_url} alt="去背预览" style={{ opacity: showKeyed ? 1 : 0 }} />
            )}

            {x.stage === "processing" && <SpriteProcessingCard />}

            {x.stage === "idle" && (
              <div className="sp-idle">
                <i />
                <span>{x.source ? "源图已就绪 · 点「开始提取」拆分" : "选择或上传一张图片开始"}</span>
              </div>
            )}

            {x.stage === "done" && (
              <div className="sp-view-toggle">
                <button
                  type="button"
                  className={view === "source" ? "active" : ""}
                  onClick={() => setView("source")}
                >
                  源图
                </button>
                <button
                  type="button"
                  className={view === "keyed" ? "active" : ""}
                  onClick={() => setView("keyed")}
                >
                  去背
                </button>
              </div>
            )}
          </div>
        </div>

        {x.stage === "idle" && (
          <div className="sp-empty">
            调好左侧参数 → 点 <b>开始提取</b>，整图将自动去背并拆分为独立透明 PNG。
          </div>
        )}

        {x.stage === "done" && x.result && <SpriteResultGrid sprites={x.result.sprites} />}
      </div>
    </div>
  );
}
