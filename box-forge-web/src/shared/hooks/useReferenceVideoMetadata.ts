import { isCurrentAuthIdentity, useAuthStore } from "../../features/auth/store";
import { QUERY_KEYS } from "../../lib/queryKeys";
import { useQuery } from "@tanstack/react-query";
import { getReferenceVideoMetadata } from "../../features/image-to-video/api";
import {
  referenceVideoFrameRateError,
  requiresVideoFrameRateCheck,
  VIDEO_FPS_UNREADABLE,
  VIDEO_METADATA_CHECKING,
  type VideoFrameRateConstraint,
} from "../generation-requests/videoFrameRate";

/** Picker and submit path observe the same authoritative, asset-scoped query.
 * Browser playback metadata cannot reliably determine a file's frame rate. */
export function useReferenceVideoMetadata(
  assetId: string | null,
  slot?: VideoFrameRateConstraint,
) {
  const token = useAuthStore((s) => s.token);
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const sessionVersion = useAuthStore((s) => s.sessionVersion);
  const identity = { token, userId, sessionVersion };
  const required = !!assetId && requiresVideoFrameRateCheck(slot);
  const enabled = required && !!token && !!userId;
  const query = useQuery({
    queryKey: [...QUERY_KEYS.referenceVideoMetadata.key, assetId, userId, sessionVersion],
    queryFn: async ({ signal }) => {
      if (!isCurrentAuthIdentity(identity)) throw new Error("登录状态已变化");
      const metadata = await getReferenceVideoMetadata(assetId!, signal);
      if (!isCurrentAuthIdentity(identity)) throw new Error("登录状态已变化");
      // Fail closed even for a malformed successful API response.
      if (![metadata.width, metadata.height, metadata.duration_seconds, metadata.frame_rate]
        .every((value) => Number.isFinite(value) && value > 0)) throw new Error(VIDEO_FPS_UNREADABLE);
      return metadata;
    },
    enabled,
    staleTime: Infinity,
    retry: false,
    refetchOnMount: false,
  });
  const checking = enabled && (query.isPending || query.isFetching);
  const validationError = referenceVideoFrameRateError(slot, query.data?.frame_rate);
  const error = !required ? null : !enabled ? "请重新登录后检查参考视频" : checking ? VIDEO_METADATA_CHECKING : query.isError
    ? query.error.message === VIDEO_FPS_UNREADABLE ? VIDEO_FPS_UNREADABLE : "参考视频检查失败，请重新检查或换一个 MP4 / MOV 文件"
    : validationError;
  const canRetry = enabled && !checking && (query.isError || validationError === VIDEO_FPS_UNREADABLE);
  return { metadata: enabled ? query.data : undefined, checking, error, canRetry, retry: query.refetch };
}
