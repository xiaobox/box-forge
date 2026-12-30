import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { IMAGE_GPT2 } from "../../../generation-params/__tests__/fixtures/models";
import { ModelSelector } from "../ModelSelector";

afterEach(() => {
  vi.unstubAllEnvs();
});

it.each([
  { dev: true, flag: undefined, id: "mock/image", visible: false },
  { dev: true, flag: "false", id: "mock/image", visible: false },
  { dev: true, flag: "true", id: "mock/image", visible: true },
  { dev: false, flag: "true", id: "mock/image", visible: false },
  { dev: true, flag: "true", id: "unknown-vendor", visible: false },
  { dev: false, flag: undefined, id: "openai/image/studio", visible: true },
])("dev=$dev, VITE_SHOW_MOCK_MODELS=$flag, $id 可选=$visible", ({ dev, flag, id, visible }) => {
  vi.stubEnv("DEV", dev);
  vi.stubEnv("VITE_SHOW_MOCK_MODELS", flag);
  const model = { ...IMAGE_GPT2, model_id: id };
  render(<ModelSelector models={[model]} value={id} onChange={vi.fn()} kind="text_to_image" />);
  const picker = screen.getByRole("combobox");
  if (visible) {
    expect(picker).toBeEnabled();
    expect(picker).toHaveTextContent(id);
  } else {
    expect(picker).toBeDisabled();
    expect(picker).not.toHaveTextContent(id);
  }
});
