import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createCollection, deleteCollection, renameCollection } from "../api";
import { COLLECTIONS_QUERY_KEY } from "../queryKeys";

export function useCollectionMutations() {
  const qc = useQueryClient();
  const inval = () => void qc.invalidateQueries({ queryKey: COLLECTIONS_QUERY_KEY });
  const create = useMutation({ mutationFn: (name: string) => createCollection(name), onSettled: inval });
  const rename = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => renameCollection(id, name),
    onSettled: inval,
  });
  const remove = useMutation({ mutationFn: (id: string) => deleteCollection(id), onSettled: inval });
  return { create, rename, remove };
}
