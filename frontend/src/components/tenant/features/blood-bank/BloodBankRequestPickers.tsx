"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { departmentsService } from "@/services/departments.service";
import {
  bloodBankInventoryService,
  type BloodBankInventoryItem,
} from "@/services/blood-bank-inventory.service";
import {
  bloodBankRequestsService,
  type BloodBankStaffOption,
  type BloodRequest,
} from "@/services/blood-bank-requests.service";
import { BloodGroupBadge } from "./blood-bank-ui";
import { buildPlainListQuery, formatDateTime } from "./blood-bank.helpers";
import { BloodBankSearchPicker } from "./BloodBankSearchPicker";

/** Requests that can still receive units, searched by request number on the server. */
export function BloodBankRequestPicker({
  value,
  onChange,
  disabled,
  invalid,
  id,
  scope = "allocatable",
}: {
  /** Selected request (kept by the caller so the label survives re-renders). */
  value: BloodRequest | null;
  /** `allocatable` offers only APPROVED / PARTIALLY_FULFILLED requests; `any` is for filters. */
  scope?: "allocatable" | "any";
  onChange: (request: BloodRequest | null) => void;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
}) {
  const load = useCallback(
    (search: string) =>
      scope === "any"
        ? bloodBankRequestsService.searchAny(search)
        : bloodBankRequestsService.searchAllocatable(search),
    [scope],
  );
  return (
    <BloodBankSearchPicker<BloodRequest>
      id={id}
      invalid={invalid}
      disabled={disabled}
      selectedLabel={value ? `${value.requestNumber} · ${value.bloodGroup}` : null}
      placeholder={scope === "any" ? "Filter by request number" : "Search approved requests by number"}
      searchPlaceholder="Type request number..."
      emptyText={scope === "any" ? "No requests found." : "No approved requests found."}
      load={load}
      getKey={(request) => request.id}
      renderOption={(request) => (
        <span className="flex items-center gap-2 text-sm">
          <span style={{ fontWeight: 600 }}>{request.requestNumber}</span>
          <BloodGroupBadge group={request.bloodGroup} />
          <span className="truncate text-xs text-gray-500">
            {request.componentCode} · {request.fulfilledQuantity}/{request.quantity}
          </span>
        </span>
      )}
      onPick={onChange}
      onClear={() => onChange(null)}
    />
  );
}

/**
 * AVAILABLE components of the request's component code and blood group, soonest
 * expiry first, from the inventory endpoint. The backend still checks the
 * configured compatibility matrix when the cross-match is created.
 */
export function BloodBankCandidateComponentPicker({
  request,
  value,
  onChange,
  disabled,
  invalid,
  id,
}: {
  request: Pick<BloodRequest, "id" | "componentCode" | "bloodGroup" | "bloodBankId"> | null;
  value: BloodBankInventoryItem | null;
  onChange: (item: BloodBankInventoryItem | null) => void;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
}) {
  const requestKey = request
    ? `${request.id}|${request.componentCode}|${request.bloodGroup}|${request.bloodBankId ?? ""}`
    : "";
  const load = useCallback(
    async (search: string) => {
      if (!request) return [];
      const response = await bloodBankInventoryService.list(
        buildPlainListQuery({
          page: 1,
          limit: 25,
          search,
          sortBy: "expiresAt:ASC",
          filters: {
            status: "AVAILABLE",
            componentCode: request.componentCode,
            bloodGroup: request.bloodGroup,
            bloodBankId: request.bloodBankId ?? undefined,
          },
        }),
      );
      return response.data;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- requestKey is the content key for request
    [requestKey],
  );
  return (
    <BloodBankSearchPicker<BloodBankInventoryItem>
      id={id}
      invalid={invalid}
      disabled={disabled || !request}
      selectedLabel={value ? `${value.componentNumber} · ${value.bloodGroup}` : null}
      placeholder={request ? "Select an available component" : "Select a request first"}
      searchPlaceholder="Type component number..."
      emptyText="No available components of this type and group."
      load={load}
      loadKey={requestKey}
      getKey={(item) => item.id}
      renderOption={(item) => (
        <span className="flex flex-wrap items-center gap-x-2 text-sm">
          <span style={{ fontWeight: 600 }}>{item.componentNumber}</span>
          <BloodGroupBadge group={item.bloodGroup} />
          <span className="text-xs text-gray-500">
            Expires {formatDateTime(String(item.expiresAt))}
            {item.bloodBankName ? ` · ${item.bloodBankName}` : ""}
          </span>
        </span>
      )}
      onPick={onChange}
      onClear={() => onChange(null)}
    />
  );
}

/** Active staff (doctors included) from the blood bank lookup, searched on the server. */
export function BloodBankStaffPicker({
  selectedName,
  onChange,
  disabled,
  id,
}: {
  selectedName: string | null;
  onChange: (staff: BloodBankStaffOption | null) => void;
  disabled?: boolean;
  id?: string;
}) {
  const load = useCallback(
    (search: string) => bloodBankRequestsService.searchStaff(search),
    [],
  );
  return (
    <BloodBankSearchPicker<BloodBankStaffOption>
      id={id}
      disabled={disabled}
      selectedLabel={selectedName}
      placeholder="Search doctor by name"
      searchPlaceholder="Type a name..."
      emptyText="No staff found."
      load={load}
      getKey={(staff) => staff.id}
      renderOption={(staff) => <span className="text-sm">{staff.name}</span>}
      onPick={onChange}
      onClear={() => onChange(null)}
    />
  );
}

const NONE = "__none__";

export function BloodBankDepartmentSelect({
  value,
  onChange,
  disabled,
  id,
}: {
  value: string;
  onChange: (departmentId: string) => void;
  disabled?: boolean;
  id?: string;
}) {
  const [options, setOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    departmentsService
      .getDepartmentOptions()
      .then((rows) => {
        if (!cancelled) {
          setOptions(
            rows.filter((row) => row.isActive !== false).map((row) => ({ id: row.id, name: row.name })),
          );
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          toast.error(
            error instanceof Error ? error.message : "Failed to load departments",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <Select
      value={value || NONE}
      onValueChange={(next) => onChange(next === NONE ? "" : next)}
      disabled={disabled || loading}
    >
      <SelectTrigger id={id} className="h-9 text-sm w-full">
        <SelectValue placeholder={loading ? "Loading..." : "Select department"} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>None</SelectItem>
        {options.map((option) => (
          <SelectItem key={option.id} value={option.id}>
            {option.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
