import schema, { AppSchema } from "@/sidekick.schema";
import { ValidQuery } from "@sidekickdb/react";
import {
  useQueryClient,
  useSuspenseQuery,
  useQuery as useTanstackQuery,
} from "@tanstack/react-query";
import { useEffect } from "react";
import { clientDb } from "./db";
import { SideQLResponse } from "@sidekickdb/admin";

/**
 * Run a SidekickDB query and keep it updated in TanStack query.
 * Uses JSON.stringify(query) as the query key
 * @example
 * ```ts
 * const { data, loading, error } = useSidekickQuery({ todos: {} });
 * ```
 * @returns A TanstackQuery result object
 */
export const useSidekickQuery = <Q extends ValidQuery<Q, typeof schema>>(
  query: Q,
) => {
  const queryClient = useQueryClient();
  const tanstackResult = useTanstackQuery({
    queryKey: [JSON.stringify(query)],
    queryFn: async (): Promise<SideQLResponse<AppSchema, Q>> => {
      if (queryClient.getQueryCache().get(JSON.stringify(query))) {
        return queryClient
          .getQueryCache()
          .get(JSON.stringify(query)) as unknown as SideQLResponse<
          AppSchema,
          Q
        >;
      }

      const result = await clientDb.queryOnce(query);
      return result.data as SideQLResponse<AppSchema, Q>;
    },
    refetchOnMount: false,
    staleTime: 50000,
  });

  useEffect(() => {
    const unsub = clientDb.core.subscribeQuery(query, (resp) => {
      // SidekickDB: react-query 5.108 rejects resp.data (its type depends on
      // Q) unless the data type is given; unknown is what 5.90 inferred.
      queryClient.setQueryData<unknown>([JSON.stringify(query)], resp.data);
    });
    return unsub;
  }, [query]);

  return tanstackResult;
};

/**
 * Run a SidekickDB query using suspense and keep it updated in TanStack query.
 * Uses JSON.stringify(query) as the query key
 * Data will always be defined.
 * @example
 * ```ts
 * const { data } = useSidekickSuspenseQuery({ todos: {} });
 * ```
 * @returns A TanstackQuery result object
 */
export const useSidekickSuspenseQuery = <Q extends ValidQuery<Q, typeof schema>>(
  query: Q,
) => {
  const queryClient = useQueryClient();
  const tanstackResult = useSuspenseQuery({
    queryKey: [JSON.stringify(query)],
    queryFn: async (): Promise<SideQLResponse<AppSchema, Q>> => {
      const cachedData = queryClient.getQueryData<
        SideQLResponse<AppSchema, Q>
      >([JSON.stringify(query)]);
      if (cachedData) {
        return cachedData;
      }

      const result = await clientDb.queryOnce(query);
      return result.data as SideQLResponse<AppSchema, Q>;
    },
    refetchOnMount: false,
    staleTime: 50000,
  });

  useEffect(() => {
    const unsub = clientDb.core.subscribeQuery(query, (resp) => {
      // SidekickDB: react-query 5.108 rejects resp.data (its type depends on
      // Q) unless the data type is given; unknown is what 5.90 inferred.
      queryClient.setQueryData<unknown>([JSON.stringify(query)], resp.data);
    });
    return unsub;
  }, [JSON.stringify(query)]);

  return tanstackResult;
};
