/**
 * classifyModel / isMockModel × 后端真实 logical_id 全集契约。
 *
 * 背景：classifyModel 的 fallback 是 "mock"，isMockModel 据此过滤模型选择器——
 * 新厂商前缀忘加映射时，真实模型会被当 mock **静默过滤掉**（memory
 * `feedback_provider_icon_classify`）。本测试用后端注册表导出的真实 id 全集
 * （fixture 见 ./fixtures/realLogicalIds.ts，含再生成命令）钉住：
 *   1. 无一真实 id 被 isMockModel 误杀
 *   2. 每个 id 都有非默认（非 Mock）品牌分类，且落在期望品牌
 *   3. 真 mock id（mock/image、mock/video）仍被正确过滤
 */
import { describe, expect, it } from "vitest";
import { classifyModel, getProviderMeta, isMockModel } from "../ProviderIcon";
import {
  KLING_AVATAR_LOGICAL_IDS,
  MOCK_LOGICAL_IDS,
  REAL_LOGICAL_IDS_BY_EXPECTED_BRAND,
  REAL_UCLOUD_LOGICAL_IDS,
} from "./fixtures/realLogicalIds";

const ALL_REAL_IDS = [...REAL_UCLOUD_LOGICAL_IDS, ...KLING_AVATAR_LOGICAL_IDS];

/**
 * 期望品牌 label → 期望 vendor key（classifyModel 的返回值，也是后端 derive_vendor
 * 写进 ModelInfo.vendor 的同一 key）。F7 策略树按 ModelInfo.vendor 做厂商批量分组，
 * 所以这份 key 必须与后端 derive_vendor 永久一致（兼容性约束）。
 */
const EXPECTED_VENDOR_KEY_BY_BRAND: Record<string, string> = {
  OpenAI: "openai",
  Google: "gemini",
  ByteDance: "bytedance",
  Alibaba: "alibaba",
  Kuaishou: "kuaishou",
  MiniMax: "minimax",
  Vidu: "vidu",
  HappyHorse: "happyhorse",
  "Black Forest Labs": "flux",
  StepFun: "stepfun",
  IndexTTS: "indextts",
};

describe("fixture 自洽", () => {
  it("品牌分组并集 == 平铺全集（新增 id 必须同时归组）", () => {
    const grouped = Object.values(REAL_LOGICAL_IDS_BY_EXPECTED_BRAND).flat();
    expect([...grouped].sort()).toEqual([...ALL_REAL_IDS].sort());
    // 无重复归组
    expect(new Set(grouped).size).toBe(grouped.length);
  });

  it("ucloud 全集无重复（registry logical_id 唯一）", () => {
    expect(new Set(REAL_UCLOUD_LOGICAL_IDS).size).toBe(REAL_UCLOUD_LOGICAL_IDS.length);
  });
});

describe("isMockModel：真实模型无一被误杀", () => {
  for (const id of ALL_REAL_IDS) {
    it(`${id} 不是 mock`, () => {
      expect(isMockModel(id)).toBe(false);
    });
  }
});

describe("classifyModel：每个真实 id 落在期望品牌（非默认分类）", () => {
  for (const [brand, ids] of Object.entries(REAL_LOGICAL_IDS_BY_EXPECTED_BRAND)) {
    for (const id of ids) {
      it(`${id} → ${brand}`, () => {
        const meta = getProviderMeta(id);
        expect(meta.label).toBe(brand);
        expect(meta.label).not.toBe("Mock");
      });
    }
  }
});

describe("classifyModel vendor key 与后端 derive_vendor / ModelInfo.vendor 同步", () => {
  for (const [brand, ids] of Object.entries(REAL_LOGICAL_IDS_BY_EXPECTED_BRAND)) {
    const expectedKey = EXPECTED_VENDOR_KEY_BY_BRAND[brand];
    for (const id of ids) {
      it(`${id} → vendor "${expectedKey}"`, () => {
        // classifyModel 的返回 key 即后端 derive_vendor 填进 ModelInfo.vendor 的值；
        // 两份分类逻辑一字一句必须对齐，否则 F7 厂商分组错位。
        expect(classifyModel(id)).toBe(expectedKey);
      });
    }
  }
});

describe("mock 模型仍被过滤（选择器隐藏逻辑不回归）", () => {
  for (const id of MOCK_LOGICAL_IDS) {
    it(`${id} 是 mock`, () => {
      expect(isMockModel(id)).toBe(true);
      expect(getProviderMeta(id).label).toBe("Mock");
    });
  }
});

it.each(["openai/text/team/model", "openai/image/studio-v1"])(
  "兼容接口模型 %s 独立分组且可在选择器中使用",
  (id) => {
    expect(classifyModel(id)).toBe("openai_compatible");
    expect(getProviderMeta(id).label).toBe("OpenAI 兼容");
    expect(isMockModel(id)).toBe(false);
  },
);
