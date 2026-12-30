import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { ModelCapability } from "../../../lib/types";
import type { Role } from "../../../features/auth/roles";

// 数据驱动：把可用能力集合（useAvailableCapabilities）、/models 查询态、登录用户都做成
// 可控 mock，验证生成页深链兜底闸门（GenerationAccessGate）的三态：
//   ① 能力可用 → 渲染 children（正常生成页）
//   ② 能力不可用 + 无团队 → 「未分配团队」空态
//   ③ 能力不可用 + 有团队 → 「该能力暂未开放」空态
// admin / team_admin 旁路全集（ADR-4），不应被闸门拦下。
type MockUser = { role: Role; secondary_team_id: string | null };
const caps = vi.hoisted(() => ({ set: new Set<ModelCapability>() }));
const store = vi.hoisted(() => ({
  user: { role: "member", secondary_team_id: "team-x" } as MockUser | null,
}));
const modelsQuery = vi.hoisted(() => ({
  isLoading: false,
  isError: false,
}));

vi.mock("../../../features/auth/useAvailableCapabilities", () => ({
  useAvailableCapabilities: () => caps.set,
}));
vi.mock("../../../features/auth/store", () => ({
  useAuthStore: (sel: (s: { user: MockUser | null }) => unknown) =>
    sel({ user: store.user }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => modelsQuery,
}));

import { GenerationAccessGate } from "../GenerationAccessGate";

function setCaps(values: ModelCapability[]) {
  caps.set = new Set(values);
}

function renderGate(capability: ModelCapability) {
  return render(
    <MemoryRouter initialEntries={["/t2i"]}>
      <GenerationAccessGate capability={capability}>
        <div data-testid="page-body">表单内容</div>
      </GenerationAccessGate>
    </MemoryRouter>,
  );
}

describe("GenerationAccessGate 生成页深链兜底空态", () => {
  it("能力可用时渲染 children，不显示空态", () => {
    store.user = { role: "member", secondary_team_id: "team-x" };
    modelsQuery.isLoading = false;
    modelsQuery.isError = false;
    setCaps(["image"]);
    renderGate("image");
    expect(screen.getByTestId("page-body")).toBeInTheDocument();
    expect(screen.queryByText(/未被分配团队/)).toBeNull();
  });

  it("无团队用户（能力为空）落「未分配团队」空态，不渲染 children", () => {
    store.user = { role: "member", secondary_team_id: null };
    modelsQuery.isLoading = false;
    modelsQuery.isError = false;
    setCaps([]);
    renderGate("image");
    expect(screen.queryByTestId("page-body")).toBeNull();
    expect(screen.getByText(/未被分配团队/)).toBeInTheDocument();
  });

  it("有团队但该能力不可用：落「该能力暂未开放」空态，不渲染 children", () => {
    store.user = { role: "member", secondary_team_id: "team-x" };
    modelsQuery.isLoading = false;
    modelsQuery.isError = false;
    setCaps(["image"]);
    renderGate("video");
    expect(screen.queryByTestId("page-body")).toBeNull();
    // 有团队走另一套文案：不应出现「未分配团队」
    expect(screen.queryByText(/未被分配团队/)).toBeNull();
    expect(screen.getByText(/暂未开放/)).toBeInTheDocument();
  });

  it("admin 旁路：即便可用集合为空也渲染 children（消费侧全集，ADR-4）", () => {
    store.user = { role: "system_admin", secondary_team_id: null };
    modelsQuery.isLoading = false;
    modelsQuery.isError = false;
    setCaps([]);
    renderGate("video");
    expect(screen.getByTestId("page-body")).toBeInTheDocument();
  });

  it("team_admin 旁路：能力集合为空也渲染 children（ADR-4）", () => {
    store.user = { role: "team_admin", secondary_team_id: null };
    modelsQuery.isLoading = false;
    modelsQuery.isError = false;
    setCaps([]);
    renderGate("digital_human");
    expect(screen.getByTestId("page-body")).toBeInTheDocument();
  });

  it("模型列表加载中（尚无数据）不抢先弹空态，渲染加载占位", () => {
    store.user = { role: "member", secondary_team_id: "team-x" };
    modelsQuery.isLoading = true;
    modelsQuery.isError = false;
    setCaps([]); // 数据未到，集合暂空——不能据此误判为不可用
    renderGate("image");
    expect(screen.queryByTestId("page-body")).toBeNull();
    expect(screen.queryByText(/未被分配团队/)).toBeNull();
    expect(screen.queryByText(/暂未开放/)).toBeNull();
  });

  it("加载失败时放行 children（兜底不把用户锁死在空态，由页面自身报错）", () => {
    store.user = { role: "member", secondary_team_id: "team-x" };
    modelsQuery.isLoading = false;
    modelsQuery.isError = true;
    setCaps([]);
    renderGate("image");
    expect(screen.getByTestId("page-body")).toBeInTheDocument();
  });
});
