import { describe, expect, it } from "vitest";
import { makeAssetFilename } from "../downloadAsset";

describe("makeAssetFilename", () => {
  it("infers extension from URL pathname, not query params", () => {
    const filename = makeAssetFilename({
      modelId: "gpt-image-2",
      isVideo: true,
      createdAt: "2026-06-01T02:03:04Z",
      assetId: "abcdef12-3456-7890-abcd-ef1234567890",
      url: "https://cdn.example.com/outputs/video.mp4?thumb=preview.png&sig=x",
    });

    expect(filename).toBe("box-forge-20260601-020304-gpt-image-2-abcdef.mp4");
  });
});
