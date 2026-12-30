import { useQuery } from "@tanstack/react-query";
import { listActiveProjects } from "../api";
import { ACTIVE_PROJECTS_QUERY_KEY } from "../queryKeys";

export function useActiveProjects() {
  return useQuery({
    queryKey: ACTIVE_PROJECTS_QUERY_KEY,
    queryFn: listActiveProjects,
    staleTime: 30 * 60 * 1000,
  });
}
