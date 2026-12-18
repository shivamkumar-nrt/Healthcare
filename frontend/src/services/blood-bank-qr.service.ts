import { ApiEndpoints } from "@/config/api";
import { buildClientApiUrl, clientApi } from "@/lib/client-api";
import type { ApiOperationData } from "@/types/openapi.helpers";
import type { BloodBankTraceability } from "./blood-bank-units.service";

export type BloodBankQrLabel =
  ApiOperationData<"TenantBloodBankQrController_componentLabel">;
export type BloodBankLabelPrinted =
  ApiOperationData<"TenantBloodBankQrController_unitLabelPrinted">;

export interface BloodBankScanResult {
  kind: "UNIT" | "COMPONENT";
  status: string;
  componentId: string | null;
  componentNumber: string | null;
  unitId: string;
  allowedActions: string[];
  readOnly: boolean;
  traceability: BloodBankTraceability;
}

function openPdf(path: string) {
  window.open(buildClientApiUrl(path), "_blank", "noopener,noreferrer");
}

export const bloodBankQrService = {
  unitLabel(id: string): Promise<BloodBankQrLabel> {
    return clientApi<BloodBankQrLabel>(ApiEndpoints.BloodBank.QrUnit(id), {
      cache: "no-store",
    });
  },
  componentLabel(id: string): Promise<BloodBankQrLabel> {
    return clientApi<BloodBankQrLabel>(ApiEndpoints.BloodBank.QrComponent(id), {
      cache: "no-store",
    });
  },
  scan(token: string): Promise<BloodBankScanResult> {
    return clientApi<BloodBankScanResult>(ApiEndpoints.BloodBank.QrScan(token), {
      cache: "no-store",
    });
  },
  openUnitLabelPdf(id: string) {
    openPdf(ApiEndpoints.BloodBank.QrUnitLabelPdf(id));
  },
  openComponentLabelPdf(id: string) {
    openPdf(ApiEndpoints.BloodBank.QrComponentLabelPdf(id));
  },
  markUnitLabelPrinted(id: string): Promise<BloodBankLabelPrinted> {
    return clientApi<BloodBankLabelPrinted>(
      ApiEndpoints.BloodBank.QrUnitLabelPrinted(id),
      { method: "POST" },
    );
  },
};
