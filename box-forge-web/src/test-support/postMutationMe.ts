import type { Page, Response } from "@playwright/test";

/** Install before the action; response completion alone cannot identify a new me request. */
export function waitForPostMutationMe(page: Page, matchesMutation: (response: Response) => boolean) {
  let savedResponse: Response | undefined;
  const recordMutation = (response: Response) => {
    if (matchesMutation(response)) savedResponse = response;
  };
  page.on("response", recordMutation);
  const saved = page.waitForResponse(matchesMutation);
  const refreshed = page.waitForRequest(request => Boolean(savedResponse) &&
    request.method() === "GET" && new URL(request.url()).pathname === "/api/v1/auth/me")
    .then(request => request.response());
  return { saved, refreshed, dispose: () => page.off("response", recordMutation) };
}
