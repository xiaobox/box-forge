import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { feishuCallback } from "../api";
import { useAuthStore } from "../store";
import { Button, Tag } from "../../../shared/components/forge";

export function CallbackPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);
  const [error, setError] = useState<string | null>(null);
  // OAuth code 一次性使用：StrictMode 下 effect 会跑两次，第二次拿已消费的 code 会 400。
  const exchangedRef = useRef(false);

  useEffect(() => {
    if (exchangedRef.current) return;
    exchangedRef.current = true;

    const code = params.get("code");
    const state = params.get("state");
    const expected = sessionStorage.getItem("box-forge-oauth-state");

    if (!code || !state) {
      setError("missing code or state in callback URL");
      return;
    }
    if (!expected || state !== expected) {
      setError("state mismatch — possible CSRF");
      return;
    }
    sessionStorage.removeItem("box-forge-oauth-state");

    feishuCallback({ code, state })
      .then((result) => {
        setSession(result.access_token, result.user);
        navigate("/");
      })
      .catch((e: Error) => setError(`callback failed: ${e.message}`));
  }, [params, navigate, setSession]);

  return (
    <main className="min-h-screen flex items-center justify-center bg-bg">
      <div className="flex flex-col items-center gap-6 text-center px-4">
        {error ? (
          <>
            <Tag variant="error">{error}</Tag>
            <Button variant="anvil" size="sm" onClick={() => navigate("/login")}>
              返回登录
            </Button>
          </>
        ) : (
          <>
            {/* Simple forge-styled spinner */}
            <div
              style={{
                width: 48,
                height: 48,
                borderRadius: "50%",
                border: "3px solid var(--surface-3)",
                borderTopColor: "var(--ember-500)",
                animation: "spin 0.8s linear infinite",
              }}
            />
            <p className="text-sm text-fg-muted">登录中…</p>
          </>
        )}
      </div>
    </main>
  );
}
