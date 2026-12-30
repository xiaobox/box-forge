import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SpriteExtractResult, SpriteMethod } from "../../../lib/types";
import { ApiError } from "../../../lib/api";
import { extractSprites } from "../api";

export type SpriteSource =
  | { kind: "file"; file: File; previewUrl: string }
  | { kind: "asset"; assetId: string; previewUrl: string }
  | null;

export function useSpriteExtract() {
  const [method, setMethod] = useState<SpriteMethod>("auto");
  const [sensitivity, setSensitivity] = useState(1.0);
  const [minArea, setMinArea] = useState(800);
  const [pad, setPad] = useState(8);
  const [source, setSource] = useState<SpriteSource>(null);
  const [result, setResult] = useState<SpriteExtractResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const sourceRef = useRef<SpriteSource>(null);
  // 换源后旧请求仍可能完成；只有当前源的当前请求能更新界面或解除提交锁。
  const inFlight = useRef<object | null>(null);
  // Tracks the current file object URL so we can revoke it on unmount.
  const filePreviewUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      inFlight.current = null;
      if (filePreviewUrlRef.current) URL.revokeObjectURL(filePreviewUrlRef.current);
    };
  }, []);

  const setFileSource = useCallback((file: File) => {
    const previewUrl = URL.createObjectURL(file);
    const nextSource: SpriteSource = { kind: "file", file, previewUrl };
    sourceRef.current = nextSource;
    inFlight.current = null;
    setProcessing(false);
    filePreviewUrlRef.current = previewUrl;
    setSource((prev) => {
      if (prev?.kind === "file") URL.revokeObjectURL(prev.previewUrl);
      return nextSource;
    });
    setResult(null);
    setError(null);
  }, []);

  const setAssetSource = useCallback((assetId: string, previewUrl: string) => {
    const nextSource: SpriteSource = { kind: "asset", assetId, previewUrl };
    sourceRef.current = nextSource;
    inFlight.current = null;
    setProcessing(false);
    setSource((prev) => {
      if (prev?.kind === "file") URL.revokeObjectURL(prev.previewUrl);
      return nextSource;
    });
    filePreviewUrlRef.current = null;
    setResult(null);
    setError(null);
  }, []);

  const clearSource = useCallback(() => {
    sourceRef.current = null;
    inFlight.current = null;
    setProcessing(false);
    setSource((prev) => {
      if (prev?.kind === "file") URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
    filePreviewUrlRef.current = null;
    setResult(null);
    setError(null);
  }, []);

  const mutation = useMutation({
    mutationFn: extractSprites,
  });

  const submit = useCallback(async () => {
    if (inFlight.current) return;
    const currentSource = sourceRef.current;
    if (!currentSource) { setError("请先选择一张图片"); return; }
    const request = {};
    inFlight.current = request;
    setProcessing(true);
    setError(null);
    try {
      const nextResult = await mutation.mutateAsync({
        file: currentSource.kind === "file" ? currentSource.file : undefined,
        assetId: currentSource.kind === "asset" ? currentSource.assetId : undefined,
        method, sensitivity, minArea, pad,
      });
      if (inFlight.current === request) { setResult(nextResult); setError(null); }
    } catch (e) {
      if (inFlight.current === request) setError(e instanceof ApiError ? e.message : "提取失败");
    } finally {
      if (inFlight.current === request) {
        inFlight.current = null;
        setProcessing(false);
      }
    }
  }, [method, sensitivity, minArea, pad, mutation]);

  const stage: "idle" | "processing" | "done" =
    processing ? "processing" : result ? "done" : "idle";

  return {
    method, setMethod, sensitivity, setSensitivity, minArea, setMinArea, pad, setPad,
    source, setFileSource, setAssetSource, clearSource,
    result, stage, error, submit,
  };
}
