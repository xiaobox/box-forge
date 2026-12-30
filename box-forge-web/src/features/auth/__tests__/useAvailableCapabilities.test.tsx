import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { ModelCapability, ModelInfo } from "../../../lib/types";
import type { Role } from "../roles";

type UserStub = {
  id: string;
  role: Role;
  secondary_team_id: string | null;
};

const testModelsQueryKey = vi.hoisted(
  () => (user: UserStub | null | undefined) => [
    "models",
    user?.id ?? "anonymous",
    user?.role ?? "anonymous",
    user?.secondary_team_id ?? "no-team",
  ] as const,
);

// 数据驱动：直接往当前用户的 models 缓存里塞过滤后的列表，验证 hook 仅把出现过的
// capability 收进 Set。listModels 不应被调用（缓存命中），但仍 mock 防 jsdom 真发请求。
const store = vi.hoisted(() => ({
  user: null as UserStub | null,
}));
vi.mock("../store", () => ({
  useAuthStore: (sel: (s: { user: UserStub | null }) => unknown) =>
    sel({ user: store.user }),
}));

const listModels = vi.hoisted(() => vi.fn(() => Promise.resolve([] as ModelInfo[])));
vi.mock("../../text-to-image/api", () => ({
  listModels,
  modelsQueryKey: testModelsQueryKey,
}));

import { useAvailableCapabilities } from "../useAvailableCapabilities";

function model(capability: ModelCapability): ModelInfo {
  return {
    model_id: `m-${capability}-${Math.random()}`,
    kind: capability === "image" ? "text_to_image" : "text_to_video",
    provider_name: "x",
    vendor: "x",
    capability,
    display_name: "X",
    description: "",
    supported_params: {},
    default_params: {},
    image_input_slots: [],
    prompt_max_length: 4000,
    negative_prompt_max_length: 4000,
  };
}

function makeWrapper(models: ModelInfo[] | undefined) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  if (models !== undefined) {
    client.setQueryData(testModelsQueryKey(store.user), models);
  }
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

describe("useAvailableCapabilities", () => {
  it("returns only capabilities present in the model list", () => {
    store.user = { id: "member-1", role: "member", secondary_team_id: "team-1" };
    const { result } = renderHook(() => useAvailableCapabilities(), {
      wrapper: makeWrapper([model("image"), model("image")]),
    });
    expect(result.current.has("image")).toBe(true);
    expect(result.current.has("video")).toBe(false);
    expect(result.current.has("digital_human")).toBe(false);
  });

  it("returns an empty set for an empty list (no-team user)", () => {
    store.user = { id: "member-1", role: "member", secondary_team_id: null };
    const { result } = renderHook(() => useAvailableCapabilities(), {
      wrapper: makeWrapper([]),
    });
    expect(result.current.size).toBe(0);
  });

  it("includes video when a video model is present", () => {
    store.user = { id: "member-1", role: "member", secondary_team_id: "team-1" };
    const { result } = renderHook(() => useAvailableCapabilities(), {
      wrapper: makeWrapper([model("image"), model("video")]),
    });
    expect(result.current.has("video")).toBe(true);
    expect(result.current.has("image")).toBe(true);
    expect(result.current.has("digital_human")).toBe(false);
  });

  it("collapses t2v + i2v into a single video capability via the backend-derived field", () => {
    store.user = { id: "member-1", role: "member", secondary_team_id: "team-1" };
    const i2v: ModelInfo = { ...model("video"), kind: "image_to_video" };
    const { result } = renderHook(() => useAvailableCapabilities(), {
      wrapper: makeWrapper([i2v]),
    });
    expect(result.current.has("video")).toBe(true);
  });

  it("recognises the digital_human capability", () => {
    store.user = { id: "member-1", role: "member", secondary_team_id: "team-1" };
    const { result } = renderHook(() => useAvailableCapabilities(), {
      wrapper: makeWrapper([model("digital_human")]),
    });
    expect(result.current.has("digital_human")).toBe(true);
    expect(result.current.has("image")).toBe(false);
  });

  it("recognises the audio capability (text_to_speech, Task 9)", () => {
    store.user = { id: "member-1", role: "member", secondary_team_id: "team-1" };
    const { result } = renderHook(() => useAvailableCapabilities(), {
      wrapper: makeWrapper([model("audio")]),
    });
    expect(result.current.has("audio")).toBe(true);
    expect(result.current.has("image")).toBe(false);
    expect(result.current.has("digital_human")).toBe(false);
  });

  it("returns an empty set while the query has no data yet", () => {
    store.user = { id: "member-1", role: "member", secondary_team_id: "team-1" };
    const { result } = renderHook(() => useAvailableCapabilities(), {
      wrapper: makeWrapper(undefined),
    });
    expect(result.current.size).toBe(0);
  });

  it("does not reuse an admin all-model cache for a member in another scope", () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const admin: UserStub = {
      id: "admin-1",
      role: "system_admin",
      secondary_team_id: null,
    };
    store.user = {
      id: "member-1",
      role: "member",
      secondary_team_id: "team-1",
    };
    client.setQueryData(testModelsQueryKey(admin), [
      model("image"),
      model("video"),
      model("digital_human"),
    ]);
    client.setQueryData(testModelsQueryKey(store.user), [model("image")]);
    const Wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useAvailableCapabilities(), {
      wrapper: Wrapper,
    });

    expect(result.current.has("image")).toBe(true);
    expect(result.current.has("video")).toBe(false);
    expect(result.current.has("digital_human")).toBe(false);
  });

  it("returns an empty set when there is no logged-in user", () => {
    store.user = null;
    const { result } = renderHook(() => useAvailableCapabilities(), {
      wrapper: makeWrapper([model("image")]),
    });
    expect(result.current.size).toBe(0);
  });
});
