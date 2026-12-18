export type StartConsultationCan = (
  feature: string,
  action?: string | string[],
) => boolean;

export function getStartConsultationEntitlements(can: StartConsultationCan) {
  return {
    canUseLabOrders: can("diagnostics.laboratory", "orders"),
    canUseProcedures:
      can("procedure.catalog", "read") ||
      can("procedure.workflow", ["read", "create", "update"]),
  };
}
