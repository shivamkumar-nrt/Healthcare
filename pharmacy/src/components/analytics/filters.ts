/** The filter bar's values, as every analytics panel receives them. */
export interface AnalyticsFilters {
  dateFrom: string;
  dateTo: string;
  /**
   * A clinic branch picked in the filter bar. Undefined means the app's
   * active branch, which the API applies itself from `x-active-branch-id`.
   * Sent only to routes whose query takes a `branchId`.
   */
  branchId?: string;
  /** Everything above, folded into one value: a change starts a fresh read. */
  key: string;
}

/** Whether the caller may see purchase cost, COGS and margin. */
export interface CostVisibility {
  canSeeCosts: boolean;
}
