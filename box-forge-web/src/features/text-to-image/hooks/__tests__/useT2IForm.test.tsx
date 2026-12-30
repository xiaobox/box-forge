import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useT2IForm } from "../useT2IForm";
import type { Generation, ModelInfo } from "../../../../lib/types";
import { createGeneration, listModels, getAssetDownloadUrl } from "../../api";

vi.mock("../../api", async () => {
  const actual = await vi.importActual<typeof import("../../api")>("../../api");
  return {
    ...actual,
    listModels: vi.fn(),
    createGeneration: vi.fn(),
    // base hook 的 validateSelectedInputAssets 在「填了参考图槽位再提交」时会拉
    // getAssetDownloadUrl 校验图片元数据；真实现走网络，jsdom 里会抛 → 提交被拦。
    // i2v/t2v api 都从本模块 re-export 它，故在此 mock 即覆盖 base hook。
    getAssetDownloadUrl: vi.fn(),
  };
});

// 两个 fake t2i 模型：gpt-test-noref（无参考槽，2 个 size 选项）+ gpt-test-ref（1 个 required slot）
// 注：必须用 classifyModel 认识的前缀（gpt-/veo/doubao 等），否则被 isMockModel 过滤掉。
const modelNoRef: ModelInfo = {
  model_id: "gpt-test-noref",
  kind: "text_to_image",
  provider_name: "fake",
  vendor: "openai",
  capability: "image",
  display_name: "Fake No-Ref",
  description: "",
  supported_params: { size: ["1024x1024", "512x512"], n: [1, 2] },
  default_params: {},
  image_input_slots: [],
  prompt_max_length: 4000,
  negative_prompt_max_length: 4000,
};

const modelWithRef: ModelInfo = {
  model_id: "gpt-test-ref",
  kind: "text_to_image",
  provider_name: "fake",
  vendor: "openai",
  capability: "image",
  display_name: "Fake Ref",
  description: "",
  supported_params: { size: ["768x768"] },
  default_params: {},
  image_input_slots: [
    {
      key: "subject",
      label: "主体参考",
      required: true,
      description: "",
      max_count: 1,
    },
  ],
  prompt_max_length: 4000,
  negative_prompt_max_length: 4000,
};

const modelWithSeed: ModelInfo = {
  ...modelNoRef,
  model_id: "doubao-seed-test",
  display_name: "Seed Test",
  supports_seed: true,
  seed_min: "0",
  seed_max: "9223372036854775807",
};

const modelWithShortPromptLimit: ModelInfo = {
  ...modelNoRef,
  model_id: "gpt-test-short-prompt",
  display_name: "Short Prompt Test",
  prompt_max_length: 3,
};

const fakeGen: Generation = {
  id: "g-1",
  user_id: "u-1",
  kind: "text_to_image",
  model_id: "gpt-test-noref",
  status: "queued",
  prompt: "hi",
  params: {},
  input_asset_ids: [],
  output_asset_ids: [],
  error_code: null,
  error_message: null,
  queued_at: null,
  started_at: null,
  completed_at: null,
  created_at: "2026-05-10T00:00:00Z",
};

function makeClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

function makeWrapper(qc: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  };
}

beforeEach(() => {
  vi.mocked(listModels).mockReset();
  vi.mocked(createGeneration).mockReset();
});

describe("useT2IForm", () => {
  it("仅有模拟模型时，启用开发开关即可选中并提交", async () => {
    vi.stubEnv("DEV", true);
    vi.stubEnv("VITE_SHOW_MOCK_MODELS", "true");
    try {
      const model = { ...modelNoRef, model_id: "mock/image", supported_params: { n: [1] } };
      vi.mocked(listModels).mockResolvedValue([model]);
      vi.mocked(createGeneration).mockResolvedValue({ ...fakeGen, model_id: model.model_id });
      const { result } = renderHook(
        () => useT2IForm({ onCreated: vi.fn(), initialPrompt: "测试图片", isGenerating: false }),
        { wrapper: makeWrapper(makeClient()) },
      );
      await waitFor(() => expect(result.current.modelId).toBe(model.model_id));
      await act(async () => {
        await result.current.handleSubmit({ preventDefault: () => {} } as React.FormEvent);
      });
      await waitFor(() => expect(createGeneration).toHaveBeenCalledTimes(1));
      expect(vi.mocked(createGeneration).mock.calls[0][0]).toMatchObject({
        model_id: model.model_id,
        prompt: "测试图片",
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("所选模型边界按 Unicode code point 校验，emoji 不按两个 UTF-16 单元误拦", async () => {
    vi.mocked(listModels).mockResolvedValue([modelWithShortPromptLimit]);
    vi.mocked(createGeneration).mockResolvedValue({
      ...fakeGen,
      model_id: modelWithShortPromptLimit.model_id,
      prompt: "a你😀",
    });

    const { result } = renderHook(
      () =>
        useT2IForm({
          onCreated: () => {},
          initialPrompt: "a你😀",
          isGenerating: false,
        }),
      { wrapper: makeWrapper(makeClient()) },
    );

    await waitFor(() =>
      expect(result.current.modelId).toBe(modelWithShortPromptLimit.model_id),
    );
    await act(async () => {
      await result.current.handleSubmit({ preventDefault: () => {} } as React.FormEvent);
    });

    await waitFor(() => expect(createGeneration).toHaveBeenCalledTimes(1));
  });

  it("初始状态：prompt = initialPrompt，params 默认取 supported_params 第一个", async () => {
    vi.mocked(listModels).mockResolvedValue([modelNoRef]);

    const { result } = renderHook(
      () =>
        useT2IForm({
          onCreated: () => {},
          initialPrompt: "draft prompt",
          isGenerating: false,
        }),
      { wrapper: makeWrapper(makeClient()) },
    );

    expect(result.current.prompt).toBe("draft prompt");

    // 等到 listModels 解析后 selectedModel 就位
    await waitFor(() => expect(result.current.modelId).toBe("gpt-test-noref"));
    await waitFor(() =>
      expect(result.current.params).toEqual({ size: "1024x1024", n: 1 }),
    );
  });

  it("切模型 → params 重置成新模型的 default_params", async () => {
    vi.mocked(listModels).mockResolvedValue([modelNoRef, modelWithRef]);

    const { result } = renderHook(
      () =>
        useT2IForm({
          onCreated: () => {},
          initialPrompt: "",
          isGenerating: false,
        }),
      { wrapper: makeWrapper(makeClient()) },
    );

    await waitFor(() => expect(result.current.modelId).toBe("gpt-test-noref"));
    await waitFor(() =>
      expect(result.current.params).toEqual({ size: "1024x1024", n: 1 }),
    );

    act(() => {
      result.current.setModelId("gpt-test-ref");
    });

    await waitFor(() => expect(result.current.params).toEqual({ size: "768x768" }));
  });

  it("切模型 → inputAssetIds 长度跟随新模型 slot 总容量", async () => {
    vi.mocked(listModels).mockResolvedValue([modelNoRef, modelWithRef]);

    const { result } = renderHook(
      () =>
        useT2IForm({
          onCreated: () => {},
          initialPrompt: "",
          isGenerating: false,
        }),
      { wrapper: makeWrapper(makeClient()) },
    );

    await waitFor(() => expect(result.current.modelId).toBe("gpt-test-noref"));
    // 无 slot
    await waitFor(() => expect(result.current.inputAssetIds).toHaveLength(0));

    act(() => {
      result.current.setModelId("gpt-test-ref");
    });

    // 1 slot × max_count 1 = 1 个空位
    await waitFor(() => expect(result.current.inputAssetIds).toHaveLength(1));
    expect(result.current.inputAssetIds).toEqual([null]);
  });

  it("inFlightRef 守卫：连点 handleSubmit 只触发一次 createGeneration", async () => {
    vi.mocked(listModels).mockResolvedValue([modelNoRef]);
    let resolveFn: (g: Generation) => void = () => {};
    const pending = new Promise<Generation>((r) => {
      resolveFn = r;
    });
    vi.mocked(createGeneration).mockReturnValue(pending);

    const { result } = renderHook(
      () =>
        useT2IForm({
          onCreated: () => {},
          initialPrompt: "make a cat",
          isGenerating: false,
        }),
      { wrapper: makeWrapper(makeClient()) },
    );

    await waitFor(() => expect(result.current.modelId).toBe("gpt-test-noref"));

    const fakeEvent = {
      preventDefault: () => {},
    } as React.FormEvent;

    act(() => {
      result.current.handleSubmit(fakeEvent);
      result.current.handleSubmit(fakeEvent);
      result.current.handleSubmit(fakeEvent);
    });

    // 等到 useMutation 异步把 mutationFn 调起来
    await waitFor(() =>
      expect(vi.mocked(createGeneration)).toHaveBeenCalledTimes(1),
    );

    resolveFn(fakeGen);
    await waitFor(() => expect(result.current.mutation.isSuccess).toBe(true));
  });

  it("seed 以十进制字符串精确提交，避免 JavaScript int64 精度丢失", async () => {
    vi.mocked(listModels).mockResolvedValue([modelWithSeed]);
    vi.mocked(createGeneration).mockResolvedValue(fakeGen);

    const { result } = renderHook(
      () =>
        useT2IForm({
          onCreated: () => {},
          initialPrompt: "exact seed",
          isGenerating: false,
        }),
      { wrapper: makeWrapper(makeClient()) },
    );

    await waitFor(() => expect(result.current.modelId).toBe("doubao-seed-test"));
    act(() => result.current.setSeed("9223372036854775807"));
    await act(async () => {
      await result.current.handleSubmit({ preventDefault: () => {} } as React.FormEvent);
    });

    await waitFor(() => expect(createGeneration).toHaveBeenCalledTimes(1));
    expect(vi.mocked(createGeneration).mock.calls[0][0].params.seed).toBe(
      "9223372036854775807",
    );
  });

  it("seed 超范围时在发请求前拦截并显示范围", async () => {
    vi.mocked(listModels).mockResolvedValue([modelWithSeed]);

    const { result } = renderHook(
      () =>
        useT2IForm({
          onCreated: () => {},
          initialPrompt: "bad seed",
          isGenerating: false,
        }),
      { wrapper: makeWrapper(makeClient()) },
    );

    await waitFor(() => expect(result.current.modelId).toBe("doubao-seed-test"));
    act(() => result.current.setSeed("221785142904934200000000000000000"));
    await act(async () => {
      await result.current.handleSubmit({ preventDefault: () => {} } as React.FormEvent);
    });

    expect(createGeneration).not.toHaveBeenCalled();
    expect(result.current.error).toContain("9,223,372,036,854,775,807");
  });

  it("missingRequiredLabels：required slot 为空时返回 label", async () => {
    vi.mocked(listModels).mockResolvedValue([modelWithRef]);

    const { result } = renderHook(
      () =>
        useT2IForm({
          onCreated: () => {},
          initialPrompt: "",
          isGenerating: false,
        }),
      { wrapper: makeWrapper(makeClient()) },
    );

    await waitFor(() => expect(result.current.modelId).toBe("gpt-test-ref"));
    await waitFor(() => expect(result.current.inputAssetIds).toEqual([null]));

    // 提交空 prompt 不会触发 missing 检查（先检 prompt）；改成
    // 直接观察 handleSubmit 的副作用：prompt 有值 + slot 空 → setError 显示 label
    act(() => {
      result.current.setPrompt("subject please");
    });

    const fakeEvent = { preventDefault: () => {} } as React.FormEvent;
    act(() => {
      result.current.handleSubmit(fakeEvent);
    });

    await waitFor(() =>
      expect(result.current.error).toBe("请上传：主体参考"),
    );
    expect(vi.mocked(createGeneration)).not.toHaveBeenCalled();

    // 填上 slot → 不再 missing，提交可走通
    vi.mocked(createGeneration).mockResolvedValue(fakeGen);
    // 提交时 base hook 会校验参考图元数据（拉 getAssetDownloadUrl）；给个合法返回，
    // 让 validateImageMetadata 通过（默认槽位无尺寸约束，仅看 mime/size）。
    vi.mocked(getAssetDownloadUrl).mockResolvedValue({
      download_url: "https://example.test/asset-x.png",
      thumbnail_url: null,
      expires_in: 300,
      mime_type: "image/png",
      size_bytes: 1024,
      width: 512,
      height: 512,
    });
    act(() => {
      result.current.setAssetAt(0, "asset-x");
    });
    await waitFor(() => expect(result.current.inputAssetIds[0]).toBe("asset-x"));

    act(() => {
      result.current.handleSubmit(fakeEvent);
    });
    await waitFor(() => expect(vi.mocked(createGeneration)).toHaveBeenCalledTimes(1));
  });

  it("死亡组合 pre-validate:gpt-image-2 + size=1024x1024 + quality=high 不提交,setError", async () => {
    const gptImage2: ModelInfo = {
      model_id: "gpt-image-2",
      kind: "text_to_image",
      provider_name: "openai",
      vendor: "openai",
      capability: "image",
      display_name: "GPT Image 2",
      description: "",
      supported_params: {
        n: [1, 2, 3, 4],
        size: ["1024x1024", "1536x1024"],
        quality: ["low", "medium", "high"],
      },
      default_params: { size: "1536x1024" },
      image_input_slots: [],
      prompt_max_length: 32_000,
      negative_prompt_max_length: 4000,
    };
    vi.mocked(listModels).mockResolvedValue([gptImage2]);
    vi.mocked(createGeneration).mockResolvedValue(fakeGen);

    const { result } = renderHook(
      () =>
        useT2IForm({
          onCreated: () => {},
          initialPrompt: "concept art",
          isGenerating: false,
        }),
      { wrapper: makeWrapper(makeClient()) },
    );

    await waitFor(() => expect(result.current.modelId).toBe("gpt-image-2"));
    // 默认 default_params.size=1536x1024,先手动撞死亡组合
    act(() => {
      result.current.setParams((p) => ({ ...p, size: "1024x1024", quality: "high" }));
    });

    const fakeEvent = { preventDefault: () => {} } as React.FormEvent;
    act(() => {
      result.current.handleSubmit(fakeEvent);
    });

    await waitFor(() =>
      expect(result.current.error).toMatch(/1024×1024.*高画质|高画质.*1024×1024/),
    );
    expect(vi.mocked(createGeneration)).not.toHaveBeenCalled();

    // 切到安全 size 再提交可走通
    act(() => {
      result.current.setParams((p) => ({ ...p, size: "1536x1024" }));
    });
    act(() => {
      result.current.handleSubmit(fakeEvent);
    });
    await waitFor(() => expect(vi.mocked(createGeneration)).toHaveBeenCalledTimes(1));
  });
});
