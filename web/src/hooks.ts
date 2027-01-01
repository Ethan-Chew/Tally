import { useMemo } from "react";
import { keepPreviousData, useInfiniteQuery, useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, qs, type AccountsResponse, type Category, type EntriesResponse, type Forecast, type Me, type Named, type Rates, type Review, type Rule } from "./api";
import { distinctColors } from "./categoryColors";
import { todayStr } from "./lib";

export const useMe = () => useQuery({ queryKey: ["me"], queryFn: () => api<{ user: Me }>("/api/me").then((r) => r.user), retry: false, staleTime: 60_000 });
export const useAccounts = () => useQuery({ queryKey: ["accounts"], queryFn: () => api<AccountsResponse>("/api/accounts") });
export const useCategories = () => useQuery({ queryKey: ["categories"], queryFn: () => api<Category[]>("/api/categories") });
/** The colour to show each category in, by id: no two look the same. */
export function useCategoryColors() {
  const { data } = useCategories();
  return useMemo(() => distinctColors(data ?? []), [data]);
}
export const useMerchants = () => useQuery({ queryKey: ["merchants"], queryFn: () => api<Named[]>("/api/merchants") });
export const useTags = () => useQuery({ queryKey: ["tags"], queryFn: () => api<Named[]>("/api/tags") });

export const useForecast = () => useQuery({ queryKey: ["forecast"], queryFn: () => api<Forecast>("/api/forecast") });
export const useRules = () => useQuery({ queryKey: ["rules"], queryFn: () => api<Rule[]>("/api/rules") });
export const useReview = () => useQuery({ queryKey: ["review"], queryFn: () => api<Review>("/api/review") });
export const useRates = () => useQuery({ queryKey: ["rates"], queryFn: () => api<Rates>("/api/rates"),
  // a new currency's rates are fetched in the background: look again until they are in (or known not to exist)
  refetchInterval: (q) => (q.state.data?.enabled && q.state.data.currencies.some((c) => !c.latest && !c.error) ? 3000 : false) });

export interface DayTotals { date: string; spent: number; income: number }
/** What was spent and earned each day for the last `days` days, oldest first. */
export function useDaily(days: number): { days: DayTotals[]; currency: string } | null {
  const end = new Date(todayStr() + "T00:00:00");
  const dates = Array.from({ length: days }, (_, i) => new Date(end.getFullYear(), end.getMonth(), end.getDate() - days + 1 + i).toLocaleDateString("en-CA"));
  const months = [...new Set(dates.map((d) => d.slice(0, 7)))];
  const all = useQueries({ queries: months.map((m) => ({ queryKey: ["calendar", m], queryFn: () => api<{ currency: string; days: DayTotals[] }>(`/api/calendar/${m}`) })) });
  if (all.some((q) => !q.data)) return null;
  const by = new Map(all.flatMap((q) => q.data!.days).map((d) => [d.date, d]));
  return { currency: all[0]!.data!.currency, days: dates.map((date) => ({ date, spent: by.get(date)?.spent ?? 0, income: by.get(date)?.income ?? 0 })) };
}

/** A mutation that refreshes every query on success: the data is small and everything is derived from the same rows. */
export function useAction<TVars = void, TOut = unknown>(fn: (v: TVars) => Promise<TOut>, onDone?: (out: TOut) => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (out) => {
      await qc.invalidateQueries();
      onDone?.(out);
    },
  });
}

/** Entries that load as you scroll. Totals come with the first page only, so later pages are cheap. */
export function useEntries(params: Record<string, string | number | undefined | null>, perPage = 30) {
  const q = useInfiniteQuery({
    queryKey: ["entries", params, perPage],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => api<EntriesResponse>(`/api/entries${qs({ ...params, page: pageParam, per_page: perPage })}`),
    getNextPageParam: (_last, all) => (all.length * perPage < (all[0]?.total ?? 0) ? all.length + 1 : undefined),
    placeholderData: keepPreviousData,
  });
  const first = q.data?.pages[0];
  return {
    rows: q.data?.pages.flatMap((p) => p.rows) ?? [],
    total: first?.total ?? 0,
    income: first?.income ?? 0,
    expense: first?.expense ?? 0,
    currency: first?.currency ?? "",
    loaded: !!q.data,
    isFetching: q.isFetching,
    isFetchingNextPage: q.isFetchingNextPage,
    hasMore: !!q.hasNextPage,
    loadMore: () => { if (q.hasNextPage && !q.isFetchingNextPage) q.fetchNextPage(); },
  };
}
