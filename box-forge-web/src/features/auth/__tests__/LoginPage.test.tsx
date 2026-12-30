import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { getAuthConfig } from "../api";
import { LoginPage } from "../pages/LoginPage";

vi.mock("../api", () => ({ getAuthConfig: vi.fn() }));

it("展示 box-forge 和通用的飞书登录提示", async () => {
  vi.mocked(getAuthConfig).mockResolvedValue({ feishu_enabled: true, dev_auth_enabled: false });
  render(<MemoryRouter><LoginPage /></MemoryRouter>);

  expect(screen.getByText("box-forge")).toBeVisible();
  expect(await screen.findByRole("button", { name: "使用飞书账号继续" })).toBeVisible();
  expect(screen.getByText("请使用已获授权的账号登录")).toBeVisible();
});

it("开发登录独立启用时不要求使用飞书账号", async () => {
  vi.mocked(getAuthConfig).mockResolvedValue({ feishu_enabled: false, dev_auth_enabled: true });
  render(<MemoryRouter><LoginPage /></MemoryRouter>);

  expect(await screen.findByRole("button", { name: "Dev Login" })).toBeVisible();
  expect(screen.queryByText(/飞书/)).not.toBeInTheDocument();
});
