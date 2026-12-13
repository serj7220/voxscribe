import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SummaryResponse } from '@voxscribe/shared';
import { createContext, useContext } from 'react';

import { useMeQuery } from '../../api/auth';
import { createHistoryStore, type HistoryStore, type NewHistoryEntry } from './history-store';

/** The store the hooks use; tests provide one over a fresh fake IndexedDB. */
export const HistoryStoreContext = createContext<HistoryStore>(createHistoryStore());

export const historyQueryKey = (userId: string) => ['history', userId] as const;

/**
 * The local history through TanStack Query: IndexedDB is async storage like the API, so the
 * same tools apply — loading and error states, a cache shared by the pages, invalidation after
 * a change. Only for a signed-in user: the history is per account.
 */
function useHistoryContext() {
  const store = useContext(HistoryStoreContext);
  const userId = useMeQuery().data?.user?.id;
  return { store, userId };
}

/** The account's results, newest first; `isError` = history unavailable in this browser. */
export function useHistoryQuery() {
  const { store, userId } = useHistoryContext();
  return useQuery({
    queryKey: historyQueryKey(userId ?? ''),
    queryFn: () => (userId === undefined ? [] : store.list(userId)),
    enabled: userId !== undefined,
    // A blocked or full IndexedDB won't recover by asking again.
    retry: false,
  });
}

/**
 * One change to the history, then a fresh read. A failure is not reported here: the history page
 * shows that the history is unavailable — a finished job must never fail because of it.
 */
function useHistoryMutation<TVariables>(
  change: (store: HistoryStore, userId: string, variables: TVariables) => Promise<void>,
) {
  const { store, userId } = useHistoryContext();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (variables: TVariables) => {
      if (userId !== undefined) {
        await change(store, userId, variables);
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: historyQueryKey(userId ?? '') }),
  });
}

export function useSaveToHistory() {
  return useHistoryMutation((store, userId, entry: NewHistoryEntry) => store.add(userId, entry));
}

export function useSaveSummaryToHistory() {
  return useHistoryMutation(
    (store, userId, { id, summary }: { id: string; summary: SummaryResponse }) =>
      store.setSummary(userId, id, summary),
  );
}

export function useDeleteHistoryEntry() {
  return useHistoryMutation((store, userId, id: string) => store.remove(userId, id));
}

export function useClearHistory() {
  return useHistoryMutation<undefined>((store, userId) => store.clear(userId));
}
