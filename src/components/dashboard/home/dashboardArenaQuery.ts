/** The shell can start this same deduplicated query while the home code downloads. */
export const dashboardArenaQuery = {
  queryKey: ['dashboard-up-next-arena'] as const,
  queryFn: async () => (await import('@/services/ambassadorTestService')).getAllPublicGrandLineTests(),
  staleTime: 30_000,
  retry: false,
};
