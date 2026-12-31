import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ThemeToggle } from "../ThemeToggle";

afterEach(() => {
  localStorage.removeItem("box-forge-theme");
  delete document.documentElement.dataset.theme;
});

it("深浅色与跟随系统均可直接选择，重新挂载后保留偏好", () => {
  const first = render(<ThemeToggle />);
  const options = within(screen.getByRole("radiogroup", { name: "切换主题" }));
  expect(options.getByRole("radio", { name: "深色" })).toBeChecked();
  fireEvent.click(options.getByRole("radio", { name: "浅色" }));
  expect(document.documentElement.dataset.theme).toBe("light");
  fireEvent.click(options.getByRole("radio", { name: "跟随系统" }));
  expect(localStorage.getItem("box-forge-theme")).toBe("system");
  first.unmount();
  render(<ThemeToggle />);
  expect(screen.getByRole("radio", { name: "跟随系统" })).toBeChecked();
});
