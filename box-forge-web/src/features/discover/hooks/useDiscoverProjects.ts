import { useQuery } from "@tanstack/react-query";
import { listActiveProjects } from "../../shared/project-context/api";
import { DISCOVER_PROJECTS_QUERY_KEY } from "../queryKeys";

export function useDiscoverProjects() {
  return useQuery({
    queryKey: DISCOVER_PROJECTS_QUERY_KEY,
    queryFn: listActiveProjects,
    staleTime: 30 * 60 * 1000,
  });
}
