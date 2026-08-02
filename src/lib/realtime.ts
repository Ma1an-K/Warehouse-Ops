/**
 * In production this keeps two phones on the warehouse floor in step, by
 * subscribing to Postgres changes and invalidating the affected queries.
 *
 * The demo gives every visitor their own private world, so there is no second
 * client to hear from and nothing to sync. React Query already refetches after
 * every mutation, which is all a single user needs.
 */
export function useTableInvalidation(_topic: string, _tables: string[], _queryKey: string): void {
  // intentionally nothing
}

export function __resetRealtime(): void {
  // intentionally nothing
}
