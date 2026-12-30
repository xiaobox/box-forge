import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Film, Hammer, Image as ImageIcon, Library, LogIn } from "lucide-react";
import { devLogin, feishuLogin, getAuthConfig, type AuthConfig } from "../api";
import { useAuthStore } from "../store";
import { Button, Input, Tag } from "../../../shared/components/forge";
import { EmberSparks } from "../../../shared/loading";

const capabilities: Array<{ icon: typeof Hammer; title: string; body: string }> = [
  { icon: ImageIcon, title: "图片生成", body: "写下描述，或用参考图探索不同风格" },
  { icon: Film, title: "视频生成", body: "从文字或画面出发，设计镜头运动" },
  { icon: Library, title: "我的作品", body: "按类型和模型查找作品，复用生成参数" },
];

export function LoginPage() {
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);
  const [config, setConfig] = useState<AuthConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showDevLogin, setShowDevLogin] = useState(false);
  const [openId, setOpenId] = useState("ou_demo_artist");
  const [name, setName] = useState("演示·美术");
  const [email, setEmail] = useState("artist@box.local");

  useEffect(() => {
    getAuthConfig()
      .then(setConfig)
      .catch(() => setError("暂时无法获取登录方式，请刷新页面重试。"));
  }, []);

  async function handleFeishu() {
    setError(null);
    try {
      const { authorize_url, state } = await feishuLogin();
      sessionStorage.setItem("box-forge-oauth-state", state);
      window.location.href = authorize_url;
    } catch {
      setError("无法启动飞书登录，请稍后重试。");
    }
  }

  async function handleDevLogin() {
    setError(null);
    try {
      const result = await devLogin({ open_id: openId, name, email });
      setSession(result.access_token, result.user);
      navigate("/");
    } catch {
      setError("登录失败，请检查账号信息后重试。");
    }
  }

  const showDevForm = Boolean(
    config?.dev_auth_enabled && (!config.feishu_enabled || showDevLogin),
  );

  return (
    <main className="relative isolate min-h-screen overflow-hidden bg-bg text-fg">
      {/* Atmospheric backdrop layers */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10"
        style={{
          backgroundImage:
            "radial-gradient(ellipse 70% 60% at 22% 32%, rgb(var(--ember-500-rgb)/0.18), transparent 65%), radial-gradient(ellipse 55% 55% at 78% 78%, rgb(var(--ember-700-rgb) / 0.12), transparent 70%)",
        }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 opacity-50 anvil-grain"
        style={{ backgroundColor: "transparent" }}
      />
      <EmberSparks count={6} className="z-0" />

      <div className="relative z-10 mx-auto grid min-h-screen max-w-[1240px] grid-cols-1 items-center gap-8 px-6 py-10 sm:gap-10 sm:py-20 lg:grid-cols-[1.15fr_0.85fr] lg:gap-20 lg:px-12">
        {/* Left column — brand panel */}
        <section className="relative">
          <div className="flex items-center gap-3">
            <span className="relative inline-flex">
              <img
                src="/logo-mark.svg"
                alt=""
                width={56}
                height={56}
                className="h-14 w-14 drop-shadow-[0_0_30px_rgb(var(--ember-500-rgb)/0.45)]"
              />
              <span
                aria-hidden
                className="absolute -inset-3 -z-10 rounded-full bg-ember-500/20 blur-2xl"
              />
            </span>
            <span className="font-display text-lg font-bold tracking-tight text-fg">
              box-forge
            </span>
          </div>

          <h1
            className="mt-10 font-display font-extrabold leading-[1.04] tracking-[-0.02em]"
            style={{ fontSize: "clamp(48px, 6vw, 88px)" }}
          >
            <span className="block text-fg">走进你的</span>
            <span
              className="block bg-clip-text text-transparent"
              style={{ backgroundImage: "var(--forge-glow)" }}
            >
              锻造工坊
            </span>
          </h1>

          <p className="mt-6 max-w-[520px] text-base leading-relaxed text-fg-muted sm:text-lg">
            在 box-forge，用文字和参考图创作图片、视频，也能为角色配音。
            <span className="text-fg">随时回到作品库，从上一次的创意继续。</span>
          </p>

          {/* Capability strip */}
          <ul className="mt-12 hidden grid-cols-3 gap-3 sm:grid">
            {capabilities.map(({ icon: Icon, title, body }) => (
              <li
                key={title}
                className="group relative overflow-hidden rounded-xl bg-surface/40 p-4 shadow-elev-1 backdrop-blur-md transition-colors duration-medium ease-move hover:bg-surface/70"
              >
                <Icon
                  size={20}
                  strokeWidth={1.5}
                  className="text-ember-text transition-transform duration-medium ease-enter group-hover:rotate-[-4deg]"
                />
                <p className="mt-3 font-display text-base font-bold text-fg">
                  {title}
                </p>
                <p className="mt-1 text-xs text-fg-muted">{body}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* Right column — login card */}
        <section className="relative">
          <div className="relative overflow-hidden rounded-2xl bg-surface/85 p-8 shadow-elev-3 backdrop-blur-md sm:p-10">
            {/* Decorative ember rim on top edge — slim and centered */}
            <span
              aria-hidden
              className="pointer-events-none absolute inset-x-12 top-0 h-px bg-gradient-to-r from-transparent via-ember-500/40 to-transparent"
            />

            <p className="text-2xs font-semibold uppercase tracking-[0.16em] text-fg-subtle">
              登录
            </p>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-fg">
              欢迎回来
            </h2>
            <p className="mt-1.5 text-sm text-fg-muted">
              登录后开始创作
            </p>

            {error && (
              <div className="mt-5">
                <Tag variant="error">{error}</Tag>
              </div>
            )}

            {config?.feishu_enabled && (
              <div className="mt-7 space-y-3">
                <Button
                  variant="forge"
                  size="lg"
                  className="w-full justify-center"
                  iconLeft={<LogIn size={16} strokeWidth={1.75} />}
                  onClick={handleFeishu}
                >
                  使用飞书账号继续
                </Button>
                <p className="flex items-center justify-center gap-1.5 text-center text-xs text-fg-subtle">
                  <span className="h-1 w-1 rounded-full bg-success" />
                  请使用已获授权的账号登录
                </p>
              </div>
            )}

            {config?.dev_auth_enabled && (
              <div className="mt-7 border-t border-border pt-6">
                {config.feishu_enabled && !showDevLogin && (
                  <button
                    type="button"
                    onClick={() => setShowDevLogin(true)}
                    className="group flex w-full items-center justify-center gap-1 text-xs text-fg-muted transition-colors duration-instant hover:text-fg"
                  >
                    或使用 Dev Login
                    <ArrowRight
                      size={12}
                      strokeWidth={1.75}
                      className="transition-transform duration-short ease-move group-hover:translate-x-0.5"
                    />
                  </button>
                )}

                {showDevForm && (
                  <div className="space-y-3">
                    <p className="text-2xs font-semibold uppercase tracking-[0.14em] text-fg-subtle">
                      本地开发专用
                    </p>
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-fg-muted">Open ID</span>
                      <Input
                        value={openId}
                        onChange={(e) => setOpenId(e.target.value)}
                        placeholder="open_id"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-fg-muted">Name</span>
                      <Input
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="name"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-fg-muted">Email</span>
                      <Input
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="email"
                      />
                    </label>
                    <Button
                      variant="forge"
                      size="md"
                      className="w-full justify-center"
                      onClick={handleDevLogin}
                    >
                      <Hammer size={14} strokeWidth={1.75} />
                      Dev Login
                    </Button>
                  </div>
                )}
              </div>
            )}

            {config && !config.feishu_enabled && !config.dev_auth_enabled && (
              <p className="mt-7 rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-warning">
                当前没有可用的登录方式，请联系管理员。
              </p>
            )}
          </div>

          <p className="mt-5 text-center text-xs text-fg-subtle">
            可用功能和模型由管理员配置
          </p>
        </section>
      </div>
    </main>
  );
}
