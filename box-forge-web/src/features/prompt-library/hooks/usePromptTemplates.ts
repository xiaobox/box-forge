import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createTemplate,
  deleteTemplate,
  listTemplates,
  updateTemplate,
} from "../api";
import { PROMPT_TEMPLATES_QUERY_KEY } from "../queryKeys";
import type {
  PromptTemplate,
  PromptTemplateCreateInput,
  PromptTemplateUpdateInput,
  TemplateScope,
} from "../../../lib/types";

export function useTemplatesQuery(scope: TemplateScope) {
  return useQuery({
    queryKey: [...PROMPT_TEMPLATES_QUERY_KEY, scope],
    queryFn: () => listTemplates(scope),
    staleTime: 30 * 1000,
  });
}

interface Cb<T> {
  onSuccess?: (data: T) => void;
  onError?: (err: unknown) => void;
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: PROMPT_TEMPLATES_QUERY_KEY });
}

function putTemplateInScopeCache(
  qc: ReturnType<typeof useQueryClient>,
  scope: TemplateScope,
  template: PromptTemplate,
) {
  qc.setQueryData<PromptTemplate[]>(
    [...PROMPT_TEMPLATES_QUERY_KEY, scope],
    (prev) => [template, ...(prev ?? []).filter((t) => t.id !== template.id)],
  );
}

export function useCreateTemplate(cb: Cb<PromptTemplate> = {}) {
  const qc = useQueryClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: PromptTemplateCreateInput) => createTemplate(input),
    onSuccess: (d) => {
      putTemplateInScopeCache(qc, "mine", d);
      if (d.visibility === "public") putTemplateInScopeCache(qc, "public", d);
      invalidate();
      cb.onSuccess?.(d);
    },
    onError: (e) => cb.onError?.(e),
  });
}

export function useUpdateTemplate(cb: Cb<PromptTemplate> = {}) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: PromptTemplateUpdateInput }) =>
      updateTemplate(id, input),
    onSuccess: (d) => {
      invalidate();
      cb.onSuccess?.(d);
    },
    onError: (e) => cb.onError?.(e),
  });
}

export function useDeleteTemplate(cb: Cb<void> = {}) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => deleteTemplate(id),
    onSuccess: () => {
      invalidate();
      cb.onSuccess?.();
    },
    onError: (e) => cb.onError?.(e),
  });
}
