import { describe, expect, it } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { MAX_SELECTED_TAGS, MAX_TAGS_PER_AXIS, useDiscoverFilters } from "../useDiscoverFilters";
import type { DiscoverStats } from "../../types";

const STATS: DiscoverStats = {
  total: 4,
  image_count: 3,
  video_count: 1,
  digital_human_count: 0,
  models: [
    { model_id: "gpt-image-2", kind: "image", count: 2 },
    { model_id: "flux-pro-1.1", kind: "image", count: 1 },
    { model_id: "veo3", kind: "video", count: 1 },
  ],
};

const TEAM_A = "11111111-1111-1111-1111-111111111111";
const TEAM_B = "22222222-2222-2222-2222-222222222222";
const SUBTEAM_A = "33333333-3333-3333-3333-333333333333";
const SUBTEAM_B = "44444444-4444-4444-4444-444444444444";
const PROJECT_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const PROJECT_B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

function wrap(initialPath: string) {
  let captured: { search: string } | null = null;
  function Capture() {
    captured = useLocation();
    return null;
  }
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[initialPath]}>
      <Capture />
      {children}
    </MemoryRouter>
  );
  return {
    Wrapper,
    getSearch: () => captured?.search ?? "",
  };
}

describe("useDiscoverFilters", () => {
  it("默认值 kind=all, modelIds=[], teamIds=[], secondaryTeamIds=[], projectIds=[]", () => {
    const { Wrapper } = wrap("/discover");
    const { result } = renderHook(
      () => useDiscoverFilters({ availableModelIds: new Set(STATS.models.map((m) => m.model_id)) }),
      { wrapper: Wrapper },
    );
    expect(result.current.kind).toBe("all");
    expect(result.current.modelIds).toEqual([]);
    expect(result.current.selectedSet.size).toBe(0);
    expect(result.current.teamIds).toEqual([]);
    expect(result.current.secondaryTeamIds).toEqual([]);
    expect(result.current.projectIds).toEqual([]);
  });

  it("URL ?kind=video&model=veo3 解析为 modelIds=['veo3']", () => {
    const { Wrapper } = wrap("/discover?kind=video&model=veo3");
    const { result } = renderHook(
      () => useDiscoverFilters({ availableModelIds: new Set(STATS.models.map((m) => m.model_id)) }),
      { wrapper: Wrapper },
    );
    expect(result.current.kind).toBe("video");
    expect(result.current.modelIds).toEqual(["veo3"]);
  });

  it("保留兼容网关模型名中的路径和版本号", () => {
    const modelId = "openai/image/org/studio:1";
    const { Wrapper } = wrap(`/discover?model=${encodeURIComponent(modelId)}`);
    const { result } = renderHook(
      () => useDiscoverFilters({ availableModelIds: new Set([modelId]) }),
      { wrapper: Wrapper },
    );
    expect(result.current.modelIds).toEqual([modelId]);
  });

  it("URL ?model=a,b,c 解析多选,顺序保留", () => {
    const { Wrapper } = wrap("/discover?model=gpt-image-2,flux-pro-1.1,veo3");
    const { result } = renderHook(
      () => useDiscoverFilters({ availableModelIds: new Set(STATS.models.map((m) => m.model_id)) }),
      { wrapper: Wrapper },
    );
    expect(result.current.modelIds).toEqual([
      "gpt-image-2",
      "flux-pro-1.1",
      "veo3",
    ]);
  });

  it("URL 非法值 kind=foo / model=BAD! → fallback 并清 URL", () => {
    const { Wrapper, getSearch } = wrap("/discover?kind=foo&model=BAD!");
    const { result } = renderHook(
      () => useDiscoverFilters({ availableModelIds: new Set(STATS.models.map((m) => m.model_id)) }),
      { wrapper: Wrapper },
    );
    expect(result.current.kind).toBe("all");
    expect(result.current.modelIds).toEqual([]);
    expect(getSearch()).not.toContain("kind=foo");
    expect(getSearch()).not.toContain("model=BAD");
  });

  it("URL 部分非法 model=ok,BAD!,ok2 → 保留合法,清 URL 重写规范值", () => {
    const { Wrapper, getSearch } = wrap("/discover?model=gpt-image-2,BAD!,flux-pro-1.1");
    const { result } = renderHook(
      () => useDiscoverFilters({ availableModelIds: new Set(STATS.models.map((m) => m.model_id)) }),
      { wrapper: Wrapper },
    );
    expect(result.current.modelIds).toEqual(["gpt-image-2", "flux-pro-1.1"]);
    expect(getSearch()).toContain("model=gpt-image-2%2Cflux-pro-1.1");
  });

  it("toggleModelId 添加和移除", () => {
    const { Wrapper } = wrap("/discover");
    const { result } = renderHook(
      () => useDiscoverFilters({ availableModelIds: new Set(STATS.models.map((m) => m.model_id)) }),
      { wrapper: Wrapper },
    );
    act(() => result.current.toggleModelId("veo3"));
    expect(result.current.modelIds).toEqual(["veo3"]);
    act(() => result.current.toggleModelId("gpt-image-2"));
    expect(result.current.modelIds).toEqual(["veo3", "gpt-image-2"]);
    act(() => result.current.toggleModelId("veo3"));
    expect(result.current.modelIds).toEqual(["gpt-image-2"]);
  });

  it("toggleModelId 在 10 上限时静默忽略 add", () => {
    const startIds = Array.from({ length: 10 }, (_, i) => `m${i}`).join(",");
    const { Wrapper } = wrap(`/discover?model=${startIds}`);
    const { result } = renderHook(() => useDiscoverFilters({}), {
      wrapper: Wrapper,
    });
    expect(result.current.modelIds).toHaveLength(10);
    act(() => result.current.toggleModelId("m99"));
    expect(result.current.modelIds).toHaveLength(10);
    expect(result.current.modelIds).not.toContain("m99");
  });

  it("setKind 切大类时不主动 drop modelIds(校准 effect 负责)", () => {
    const { Wrapper } = wrap("/discover?kind=all&model=veo3,gpt-image-2");
    const { result } = renderHook(
      () => useDiscoverFilters({ availableModelIds: new Set(STATS.models.map((m) => m.model_id)) }),
      { wrapper: Wrapper },
    );
    act(() => result.current.setKind("image"));
    expect(result.current.kind).toBe("image");
    // setKind 自身不再 drop；由调用方传入 kind-filtered availableModelIds 驱动校准 effect drop
    expect(result.current.modelIds).toContain("gpt-image-2");
  });

  it("setKind 切到同 kind 保留全部 modelIds", () => {
    const { Wrapper } = wrap("/discover?kind=image&model=gpt-image-2,flux-pro-1.1");
    const { result } = renderHook(
      () => useDiscoverFilters({ availableModelIds: new Set(STATS.models.map((m) => m.model_id)) }),
      { wrapper: Wrapper },
    );
    act(() => result.current.setKind("all"));
    expect(result.current.modelIds).toEqual(["gpt-image-2", "flux-pro-1.1"]);
    act(() => result.current.setKind("image"));
    expect(result.current.modelIds).toEqual(["gpt-image-2", "flux-pro-1.1"]);
  });

  it("setKind('all') 总保留 modelIds", () => {
    const { Wrapper } = wrap("/discover?kind=video&model=veo3,gpt-image-2");
    const { result } = renderHook(() => useDiscoverFilters({}), {
      wrapper: Wrapper,
    });
    act(() => result.current.setKind("all"));
    expect(result.current.kind).toBe("all");
    expect(result.current.modelIds).toEqual(["veo3", "gpt-image-2"]);
  });

  it("clearModelIds 清空全部多选", () => {
    const { Wrapper } = wrap("/discover?model=veo3,gpt-image-2");
    const { result } = renderHook(
      () => useDiscoverFilters({ availableModelIds: new Set(STATS.models.map((m) => m.model_id)) }),
      { wrapper: Wrapper },
    );
    act(() => result.current.clearModelIds());
    expect(result.current.modelIds).toEqual([]);
  });

  it("校准 effect:model id 不在 availableModelIds 时自动从 URL 剥离", async () => {
    const { Wrapper, getSearch } = wrap("/discover?model=ghost-model");
    const { result } = renderHook(
      () => useDiscoverFilters({ availableModelIds: new Set(STATS.models.map((m) => m.model_id)) }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.modelIds).toEqual([]));
    expect(getSearch()).not.toContain("model");
  });

  it("校准 effect:availableModelIds 不含 veo3(模拟 kind=image 过滤后)→ veo3 从 URL 剥离", async () => {
    // 模拟 DiscoverPage 传入 kind-filtered availableModelIds(kind=image,veo3 不在集合里)
    const imageOnlyIds = new Set(
      STATS.models.filter((m) => m.kind === "image").map((m) => m.model_id),
    );
    const { Wrapper, getSearch } = wrap("/discover?kind=image&model=gpt-image-2,veo3");
    const { result } = renderHook(
      () => useDiscoverFilters({ availableModelIds: imageOnlyIds }),
      { wrapper: Wrapper },
    );
    // veo3 不在 imageOnlyIds → 校准 effect 剥离
    await waitFor(() => expect(result.current.modelIds).toEqual(["gpt-image-2"]));
    expect(getSearch()).not.toContain("veo3");
  });

  it("校准 effect:混合有效/无效 model 时只剥离无效,重写 URL 为规范值", async () => {
    const { Wrapper, getSearch } = wrap("/discover?model=gpt-image-2,ghost-model");
    const { result } = renderHook(
      () => useDiscoverFilters({ availableModelIds: new Set(STATS.models.map((m) => m.model_id)) }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.modelIds).toEqual(["gpt-image-2"]));
    expect(getSearch()).toContain("model=gpt-image-2");
    expect(getSearch()).not.toContain("ghost-model");
  });

  // --- team/project 维度 ---

  it("URL ?team=<uuid> 解析 teamIds", () => {
    const { Wrapper } = wrap(`/discover?team=${TEAM_A}`);
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    expect(result.current.teamIds).toEqual([TEAM_A]);
  });

  it("URL ?team=<uuid1>,<uuid2> 只保留第一个一级团队", () => {
    const { Wrapper } = wrap(`/discover?team=${TEAM_A},${TEAM_B}`);
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    expect(result.current.teamIds).toEqual([TEAM_A]);
  });

  it("非 UUID team 值 silently drop", () => {
    const { Wrapper } = wrap("/discover?team=not-a-uuid");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    expect(result.current.teamIds).toEqual([]);
  });

  it("URL ?subteam=<uuid> 解析 secondaryTeamIds", () => {
    const { Wrapper } = wrap(`/discover?subteam=${SUBTEAM_A}`);
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    expect(result.current.secondaryTeamIds).toEqual([SUBTEAM_A]);
  });

  it("URL 同时有一级和有效二级团队时以二级为准并移除冗余一级", async () => {
    const { Wrapper, getSearch } = wrap(
      `/discover?team=${TEAM_A}&subteam=${SUBTEAM_A}`,
    );
    const { result } = renderHook(
      () =>
        useDiscoverFilters({
          availableTeamIds: new Set([TEAM_A]),
          availableSecondaryTeamIds: new Set([SUBTEAM_A]),
        }),
      { wrapper: Wrapper },
    );

    await waitFor(() => expect(result.current.teamIds).toEqual([]));
    expect(result.current.secondaryTeamIds).toEqual([SUBTEAM_A]);
    const search = new URLSearchParams(getSearch());
    expect(search.has("team")).toBe(false);
    expect(search.get("subteam")).toBe(SUBTEAM_A);
  });

  it("URL 二级团队无效时移除二级并保留有效一级", async () => {
    const { Wrapper, getSearch } = wrap(
      `/discover?team=${TEAM_A}&subteam=${SUBTEAM_A}`,
    );
    const { result } = renderHook(
      () =>
        useDiscoverFilters({
          availableTeamIds: new Set([TEAM_A]),
          availableSecondaryTeamIds: new Set([SUBTEAM_B]),
        }),
      { wrapper: Wrapper },
    );

    await waitFor(() => expect(result.current.secondaryTeamIds).toEqual([]));
    expect(result.current.teamIds).toEqual([TEAM_A]);
    const search = new URLSearchParams(getSearch());
    expect(search.get("team")).toBe(TEAM_A);
    expect(search.has("subteam")).toBe(false);
  });

  it("URL ?project=<uuid> 解析 projectIds", () => {
    const { Wrapper } = wrap(`/discover?project=${PROJECT_A}`);
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    expect(result.current.projectIds).toEqual([PROJECT_A]);
  });

  it("toggleTeamId 添加和移除", () => {
    const { Wrapper } = wrap("/discover");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    act(() => result.current.toggleTeamId(TEAM_A));
    expect(result.current.teamIds).toEqual([TEAM_A]);
    act(() => result.current.toggleTeamId(TEAM_A));
    expect(result.current.teamIds).toEqual([]);
  });

  it("toggleTeamId 选中一级时清空二级团队", () => {
    const { Wrapper } = wrap(`/discover?subteam=${SUBTEAM_A},${SUBTEAM_B}`);
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    act(() => result.current.toggleTeamId(TEAM_A, [SUBTEAM_A]));
    expect(result.current.teamIds).toEqual([TEAM_A]);
    expect(result.current.secondaryTeamIds).toEqual([]);
  });

  it("toggleSecondaryTeamId 选中二级时清空一级团队并只保留该二级", () => {
    const { Wrapper } = wrap(`/discover?team=${TEAM_A},${TEAM_B}`);
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    act(() => result.current.toggleSecondaryTeamId(SUBTEAM_A, TEAM_A));
    expect(result.current.teamIds).toEqual([]);
    expect(result.current.secondaryTeamIds).toEqual([SUBTEAM_A]);
  });

  it("再次点击已选二级团队时恢复父级团队筛选", () => {
    const { Wrapper, getSearch } = wrap(`/discover?subteam=${SUBTEAM_A}`);
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });

    act(() => result.current.toggleSecondaryTeamId(SUBTEAM_A, TEAM_A));

    expect(result.current.teamIds).toEqual([TEAM_A]);
    expect(result.current.secondaryTeamIds).toEqual([]);
    const s = getSearch();
    expect(s).toContain("team=");
    expect(s).not.toContain("subteam=");
  });

  it("一级 → 二级 → 全部二级团队后恢复父级团队筛选", () => {
    const { Wrapper, getSearch } = wrap("/discover");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });

    act(() => result.current.toggleTeamId(TEAM_A));
    expect(result.current.teamIds).toEqual([TEAM_A]);

    act(() => result.current.toggleSecondaryTeamId(SUBTEAM_A, TEAM_A));
    expect(result.current.teamIds).toEqual([]);
    expect(result.current.secondaryTeamIds).toEqual([SUBTEAM_A]);

    act(() => result.current.clearSecondaryTeamIds(TEAM_A));

    expect(result.current.teamIds).toEqual([TEAM_A]);
    expect(result.current.secondaryTeamIds).toEqual([]);
    const s = getSearch();
    expect(s).toContain("team=");
    expect(s).not.toContain("subteam=");
  });

  it("toggleProjectId 添加和移除", () => {
    const { Wrapper } = wrap("/discover");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    act(() => result.current.toggleProjectId(PROJECT_A));
    expect(result.current.projectIds).toEqual([PROJECT_A]);
    act(() => result.current.toggleProjectId(PROJECT_A));
    expect(result.current.projectIds).toEqual([]);
  });

  it("clearTeamIds 一次性清空全部一级/二级团队多选并保留其它筛选", () => {
    const { Wrapper, getSearch } = wrap(`/discover?kind=image&team=${TEAM_A},${TEAM_B}&subteam=${SUBTEAM_A}&project=${PROJECT_A}`);
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });

    act(() => result.current.clearTeamIds());

    expect(result.current.teamIds).toEqual([]);
    expect(result.current.secondaryTeamIds).toEqual([]);
    expect(result.current.projectIds).toEqual([PROJECT_A]);
    const s = getSearch();
    expect(s).not.toContain("team=");
    expect(s).not.toContain("subteam=");
    expect(s).toContain("project=");
    expect(s).toContain("kind=image");
  });

  it("clearProjectIds 一次性清空全部项目多选并保留其它筛选", () => {
    const { Wrapper, getSearch } = wrap(`/discover?kind=video&team=${TEAM_A}&project=${PROJECT_A},${PROJECT_B}`);
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });

    act(() => result.current.clearProjectIds());

    expect(result.current.projectIds).toEqual([]);
    expect(result.current.teamIds).toEqual([TEAM_A]);
    const s = getSearch();
    expect(s).not.toContain("project=");
    expect(s).toContain("team=");
    expect(s).toContain("kind=video");
  });

  it("clearAll 清空 kind + model + team + subteam + project", () => {
    const { Wrapper, getSearch } = wrap(`/discover?kind=image&model=veo3&team=${TEAM_A}&subteam=${SUBTEAM_A}&project=${PROJECT_A}`);
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    act(() => result.current.clearAll());
    expect(result.current.kind).toBe("all");
    expect(result.current.modelIds).toEqual([]);
    expect(result.current.teamIds).toEqual([]);
    expect(result.current.secondaryTeamIds).toEqual([]);
    expect(result.current.projectIds).toEqual([]);
    const s = getSearch();
    expect(s).not.toContain("kind=");
    expect(s).not.toContain("model=");
    expect(s).not.toContain("team=");
    expect(s).not.toContain("subteam=");
    expect(s).not.toContain("project=");
  });

  it("校准 effect:availableTeamIds 提供后剥离不存在 team", async () => {
    const { Wrapper, getSearch } = wrap(`/discover?team=${TEAM_A}`);
    const { result } = renderHook(
      () => useDiscoverFilters({ availableTeamIds: new Set([TEAM_B]) }),
      { wrapper: Wrapper },
    );
    // TEAM_A 不在 availableTeamIds → 剥离
    await waitFor(() => expect(result.current.teamIds).toEqual([]));
    expect(getSearch()).not.toContain("team=");
  });

  it("校准 effect:availableSecondaryTeamIds 提供后剥离不存在 subteam", async () => {
    const { Wrapper, getSearch } = wrap(`/discover?subteam=${SUBTEAM_A}`);
    const { result } = renderHook(
      () => useDiscoverFilters({ availableSecondaryTeamIds: new Set([SUBTEAM_B]) }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.secondaryTeamIds).toEqual([]));
    expect(getSearch()).not.toContain("subteam=");
  });

  it("校准 effect:availableProjectIds 提供后剥离不存在 project", async () => {
    const OTHER = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
    const { Wrapper } = wrap(`/discover?project=${PROJECT_A}`);
    const { result } = renderHook(
      () => useDiscoverFilters({ availableProjectIds: new Set([OTHER]) }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.projectIds).toEqual([]));
  });

  // --- tag 维度 ---

  it("默认值 tags=[]", () => {
    const { Wrapper } = wrap("/discover");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    expect(result.current.tags).toEqual([]);
    expect(result.current.selectedTagSet.size).toBe(0);
  });

  it("URL ?tags=动物,Q版 解析为中文原词数组，顺序保留", () => {
    const { Wrapper } = wrap("/discover?tags=动物,Q版");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    expect(result.current.tags).toEqual(["动物", "Q版"]);
    expect(result.current.selectedTagSet.has("动物")).toBe(true);
    expect(result.current.selectedTagSet.has("Q版")).toBe(true);
  });

  it("toggleTag 添加和移除，写回 ?tags= URL", () => {
    const { Wrapper, getSearch } = wrap("/discover");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    act(() => result.current.toggleTag("动物"));
    expect(result.current.tags).toEqual(["动物"]);
    expect(getSearch()).toContain(`tags=${encodeURIComponent("动物")}`);
    act(() => result.current.toggleTag("Q版"));
    expect(result.current.tags).toEqual(["动物", "Q版"]);
    act(() => result.current.toggleTag("动物"));
    expect(result.current.tags).toEqual(["Q版"]);
  });

  it("常量:总上限 10、每轴 5", () => {
    expect(MAX_SELECTED_TAGS).toBe(10);
    expect(MAX_TAGS_PER_AXIS).toBe(5);
  });

  it("toggleTag 在总上限 MAX_SELECTED_TAGS(10) 时静默忽略第 11 个（不分轴）", () => {
    const startTags = Array.from({ length: 10 }, (_, i) => `主体${i}`).join(",");
    const { Wrapper } = wrap(`/discover?tags=${startTags}`);
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    expect(result.current.tags).toHaveLength(10);
    act(() => result.current.toggleTag("主体10"));
    expect(result.current.tags).toHaveLength(10);
    expect(result.current.tags).not.toContain("主体10");
  });

  it("toggleTag 同轴达到 MAX_TAGS_PER_AXIS(5) 时静默忽略同轴第 6 个（轴归属来自 tagAxisOf）", () => {
    const tagAxisOf = new Map(
      ["用途1", "用途2", "用途3", "用途4", "用途5", "用途6"].map((t) => [t, "用途"]),
    );
    const { Wrapper } = wrap("/discover");
    const { result } = renderHook(() => useDiscoverFilters({ tagAxisOf }), {
      wrapper: Wrapper,
    });
    act(() => result.current.toggleTag("用途1"));
    act(() => result.current.toggleTag("用途2"));
    act(() => result.current.toggleTag("用途3"));
    act(() => result.current.toggleTag("用途4"));
    act(() => result.current.toggleTag("用途5"));
    expect(result.current.tags).toHaveLength(5);
    act(() => result.current.toggleTag("用途6"));
    expect(result.current.tags).toHaveLength(5);
    expect(result.current.tags).not.toContain("用途6");
  });

  it("toggleTag 跨轴可加到总上限 10（每轴各 5 个不同轴，轴归属来自 tagAxisOf）", () => {
    const tagAxisOf = new Map<string, string>();
    for (let i = 0; i < 5; i += 1) tagAxisOf.set(`用途${i}`, "用途");
    for (let i = 0; i < 5; i += 1) tagAxisOf.set(`风格${i}`, "风格");
    tagAxisOf.set("色调0", "色调");
    const { Wrapper } = wrap("/discover");
    const { result } = renderHook(() => useDiscoverFilters({ tagAxisOf }), {
      wrapper: Wrapper,
    });
    for (let i = 0; i < 5; i += 1) {
      act(() => result.current.toggleTag(`用途${i}`));
    }
    for (let i = 0; i < 5; i += 1) {
      act(() => result.current.toggleTag(`风格${i}`));
    }
    expect(result.current.tags).toHaveLength(10);
    // 总数已达 10，第三个轴即便该轴计数为 0 也应被忽略
    act(() => result.current.toggleTag("色调0"));
    expect(result.current.tags).toHaveLength(10);
    expect(result.current.tags).not.toContain("色调0");
  });

  it("toggleTag 无 tagAxisOf 映射且未传 axis 参数时，只受总上限约束（轴未知）", () => {
    const { Wrapper } = wrap("/discover");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    for (let i = 0; i < 6; i += 1) {
      act(() => result.current.toggleTag(`未知轴词${i}`));
    }
    // 6 个同名前缀词、无轴映射 → 不受每轴 5 个上限约束
    expect(result.current.tags).toHaveLength(6);
  });

  it("回归:URL 带入的已选词（分享链接/刷新）也计入每轴上限，不止会话内 add 过的词", () => {
    const tagAxisOf = new Map(
      ["a1", "a2", "a3", "a4", "a5", "a6"].map((t) => [t, "主体"]),
    );
    const { Wrapper } = wrap("/discover?tags=a1,a2,a3,a4,a5");
    const { result } = renderHook(() => useDiscoverFilters({ tagAxisOf }), {
      wrapper: Wrapper,
    });
    expect(result.current.tags).toHaveLength(5);
    // 这 5 个词从未经过本 hook 实例的 toggleTag(add) —— 老实现的会话内 ref
    // 记不住它们的轴,第 6 个会被误加进去;现在轴归属查 tagAxisOf,应正确拦截。
    act(() => result.current.toggleTag("a6"));
    expect(result.current.tags).toHaveLength(5);
    expect(result.current.tags).not.toContain("a6");
  });

  it("URL 带入已选词占满一轴后，跨轴新词仍可添加", () => {
    const tagAxisOf = new Map([
      ["a1", "主体"],
      ["a2", "主体"],
      ["a3", "主体"],
      ["a4", "主体"],
      ["a5", "主体"],
      ["b1", "用途"],
    ]);
    const { Wrapper } = wrap("/discover?tags=a1,a2,a3,a4,a5");
    const { result } = renderHook(() => useDiscoverFilters({ tagAxisOf }), {
      wrapper: Wrapper,
    });
    act(() => result.current.toggleTag("b1"));
    expect(result.current.tags).toHaveLength(6);
    expect(result.current.tags).toContain("b1");
  });

  it("clearTags 清空全部已选标签", () => {
    const { Wrapper } = wrap("/discover?tags=动物,Q版");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    act(() => result.current.clearTags());
    expect(result.current.tags).toEqual([]);
  });

  it("URL 规范化:重复词去重、超过 10 个截断", async () => {
    const { Wrapper, getSearch } = wrap(
      "/discover?tags=动物,动物,主体1,主体2,主体3,主体4,主体5,主体6,主体7,主体8,主体9,主体10",
    );
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    await waitFor(() =>
      expect(result.current.tags).toEqual([
        "动物",
        "主体1",
        "主体2",
        "主体3",
        "主体4",
        "主体5",
        "主体6",
        "主体7",
        "主体8",
        "主体9",
      ]),
    );
    expect(getSearch()).not.toContain("主体10");
  });

  it("校准 effect:availableTags 提供后,词表外的标签自动从 URL 剥离", async () => {
    const { Wrapper, getSearch } = wrap("/discover?tags=动物,幽灵词");
    const { result } = renderHook(
      () => useDiscoverFilters({ availableTags: new Set(["动物", "Q版"]) }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.tags).toEqual(["动物"]));
    expect(getSearch()).not.toContain("幽灵词");
  });

  it("clearAll 也清空 tags", () => {
    const { Wrapper, getSearch } = wrap("/discover?kind=image&tags=动物,Q版");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    act(() => result.current.clearAll());
    expect(result.current.tags).toEqual([]);
    expect(getSearch()).not.toContain("tags=");
  });

  // --- q(关键词搜索) 维度 ---

  it("默认值 q=''", () => {
    const { Wrapper } = wrap("/discover");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    expect(result.current.q).toBe("");
  });

  it("URL ?q=风景 解析为 q", () => {
    const { Wrapper } = wrap("/discover?q=风景");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    expect(result.current.q).toBe("风景");
  });

  it("URL ?q= 前后带空白时读取自动 trim", () => {
    const { Wrapper } = wrap(`/discover?q=${encodeURIComponent("  风景  ")}`);
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    expect(result.current.q).toBe("风景");
  });

  it("URL ?q= 超过 30 字时读取自动截断", () => {
    const long = "a".repeat(35);
    const { Wrapper } = wrap(`/discover?q=${long}`);
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    expect(result.current.q).toBe("a".repeat(30));
  });

  it("setQ 写回 URL", () => {
    const { Wrapper, getSearch } = wrap("/discover");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    act(() => result.current.setQ("赛博朋克"));
    expect(result.current.q).toBe("赛博朋克");
    expect(getSearch()).toContain(`q=${encodeURIComponent("赛博朋克")}`);
  });

  it("setQ trim 前后空白后再写回", () => {
    const { Wrapper } = wrap("/discover");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    act(() => result.current.setQ("  赛博朋克  "));
    expect(result.current.q).toBe("赛博朋克");
  });

  it("setQ 超过 30 字时截断", () => {
    const { Wrapper } = wrap("/discover");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    const long = "牛".repeat(35);
    act(() => result.current.setQ(long));
    expect(result.current.q).toBe("牛".repeat(30));
  });

  it("setQ('') 删除 q param", () => {
    const { Wrapper, getSearch } = wrap("/discover?q=风景");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    act(() => result.current.setQ(""));
    expect(result.current.q).toBe("");
    expect(getSearch()).not.toContain("q=");
  });

  it("setQ('   ') 全空白时视为空并删除 q param", () => {
    const { Wrapper, getSearch } = wrap("/discover?q=风景");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    act(() => result.current.setQ("   "));
    expect(result.current.q).toBe("");
    expect(getSearch()).not.toContain("q=");
  });

  it("clearQ 清空 q 并保留其它筛选", () => {
    const { Wrapper, getSearch } = wrap("/discover?kind=image&q=风景");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    act(() => result.current.clearQ());
    expect(result.current.q).toBe("");
    const s = getSearch();
    expect(s).not.toContain("q=");
    expect(s).toContain("kind=image");
  });

  it("clearAll 也清空 q", () => {
    const { Wrapper, getSearch } = wrap("/discover?kind=image&q=风景");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    act(() => result.current.clearAll());
    expect(result.current.q).toBe("");
    expect(getSearch()).not.toContain("q=");
  });

  // --- q 多词累加(空格连接成一个 ?q=,搜索框按词各一枚 token) ---

  function qParam(search: string): string | null {
    return new URLSearchParams(search).get("q");
  }

  it("URL ?q=小狗 帽子 解析为 qTerms=['小狗','帽子'],q 为空格连接", () => {
    const { Wrapper } = wrap(`/discover?q=${encodeURIComponent("小狗 帽子")}`);
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    expect(result.current.qTerms).toEqual(["小狗", "帽子"]);
    expect(result.current.q).toBe("小狗 帽子");
  });

  it("URL ?q= 词间多余空白 / 重复词读取时规范化", () => {
    const { Wrapper } = wrap(`/discover?q=${encodeURIComponent("  小狗   帽子  小狗 ")}`);
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    expect(result.current.qTerms).toEqual(["小狗", "帽子"]);
    expect(result.current.q).toBe("小狗 帽子");
  });

  it("URL ?q= 超过 5 个词时只保留前 5 个", () => {
    const { Wrapper } = wrap(`/discover?q=${encodeURIComponent("一 二 三 四 五 六 七")}`);
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    expect(result.current.qTerms).toEqual(["一", "二", "三", "四", "五"]);
  });

  it("addQueryTerm 追加为新词:已有「小狗」再加「帽子」→ q='小狗 帽子' 写回 URL", () => {
    const { Wrapper, getSearch } = wrap("/discover?q=小狗");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    act(() => result.current.addQueryTerm("帽子"));
    expect(result.current.qTerms).toEqual(["小狗", "帽子"]);
    expect(result.current.q).toBe("小狗 帽子");
    expect(qParam(getSearch())).toBe("小狗 帽子");
  });

  it("addQueryTerm 已有同词时忽略(去重)", () => {
    const { Wrapper, getSearch } = wrap(`/discover?q=${encodeURIComponent("小狗 帽子")}`);
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    act(() => result.current.addQueryTerm("小狗"));
    expect(result.current.qTerms).toEqual(["小狗", "帽子"]);
    expect(qParam(getSearch())).toBe("小狗 帽子");
  });

  it("addQueryTerm trim 前后空白、单词超过 30 字截断", () => {
    const { Wrapper } = wrap("/discover");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    act(() => result.current.addQueryTerm(`  ${"牛".repeat(35)}  `));
    expect(result.current.qTerms).toEqual(["牛".repeat(30)]);
  });

  it("addQueryTerm 全空白时 no-op", () => {
    const { Wrapper, getSearch } = wrap("/discover?q=小狗");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    act(() => result.current.addQueryTerm("   "));
    expect(result.current.qTerms).toEqual(["小狗"]);
    expect(qParam(getSearch())).toBe("小狗");
  });

  it("addQueryTerm 已满 5 个词时忽略并保持现状", () => {
    const { Wrapper, getSearch } = wrap(`/discover?q=${encodeURIComponent("一 二 三 四 五")}`);
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    act(() => result.current.addQueryTerm("六"));
    expect(result.current.qTerms).toEqual(["一", "二", "三", "四", "五"]);
    expect(qParam(getSearch())).toBe("一 二 三 四 五");
  });

  it("addQueryTerm 传入带空白的多词时拆开逐个追加", () => {
    const { Wrapper } = wrap("/discover?q=小狗");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    act(() => result.current.addQueryTerm("帽子 雨夜"));
    expect(result.current.qTerms).toEqual(["小狗", "帽子", "雨夜"]);
  });

  it("removeQueryTerm 移除该词,剩余词重新 join", () => {
    const { Wrapper, getSearch } = wrap(`/discover?q=${encodeURIComponent("小狗 帽子 雨夜")}`);
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    act(() => result.current.removeQueryTerm("帽子"));
    expect(result.current.qTerms).toEqual(["小狗", "雨夜"]);
    expect(qParam(getSearch())).toBe("小狗 雨夜");
  });

  it("removeQueryTerm 移除最后一个词 → 清空 q param,其它筛选保留", () => {
    const { Wrapper, getSearch } = wrap("/discover?kind=image&q=小狗");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    act(() => result.current.removeQueryTerm("小狗"));
    expect(result.current.qTerms).toEqual([]);
    expect(result.current.q).toBe("");
    const s = getSearch();
    expect(s).not.toContain("q=");
    expect(s).toContain("kind=image");
  });

  it("removeQueryTerm 不存在的词 no-op", () => {
    const { Wrapper, getSearch } = wrap("/discover?q=小狗");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    act(() => result.current.removeQueryTerm("帽子"));
    expect(result.current.qTerms).toEqual(["小狗"]);
    expect(qParam(getSearch())).toBe("小狗");
  });

  it("setQ 整体覆盖:多词字符串按空白拆词写回", () => {
    const { Wrapper, getSearch } = wrap("/discover?q=风景");
    const { result } = renderHook(() => useDiscoverFilters({}), { wrapper: Wrapper });
    act(() => result.current.setQ("小狗  帽子"));
    expect(result.current.qTerms).toEqual(["小狗", "帽子"]);
    expect(qParam(getSearch())).toBe("小狗 帽子");
  });
});
