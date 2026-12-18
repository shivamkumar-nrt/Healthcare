"use client";

import React from "react";
import { Building2, Store } from "lucide-react";
import { useRBAC } from "@/lib/rbacStore";
import { pharmacyOptionLabel } from "@/lib/locationLabels";
import { Select } from "@/components/ui/Select";

/**
 * Branch and pharmacy, inside the user menu.
 *
 * Branch first, as in the EMR: the same branches and the same stored choice,
 * so both apps work in one branch. Then the pharmacy, from the pharmacies in
 * that branch. Each is a dropdown only when there is a choice, and plain text
 * when there is not - a select with one option is a control that does nothing.
 * Moved out of the top bar to give it room; the bar still names the pharmacy
 * under the user's name.
 */
export default function LocationSwitcher() {
  const {
    clinicBranches,
    operatorLocations,
    activeClinicBranch,
    setActiveClinicBranch,
    branches,
    activeBranch,
    setActiveBranch,
    hasCounter,
    usesCounters,
  } = useRBAC();
  const counterLabel = useCounterLabel();

  return (
    <div className="space-y-2.5">
      {/* An outside operator has no branches of its own to pick: what it
          has is the hospital location(s) it runs the pharmacy at. */}
      {operatorLocations !== null ? (
        <Row icon={<Building2 className="h-3.5 w-3.5" />} label="Location">
          <Fixed>
            {operatorLocations.length > 0
              ? operatorLocations.join(", ")
              : "Not running a hospital location"}
          </Fixed>
        </Row>
      ) : (
        <Row icon={<Building2 className="h-3.5 w-3.5" />} label="Branch">
          {clinicBranches.length > 1 ? (
            <Select
              size="sm"
              aria-label="Branch"
              searchPlaceholder="Search branches…"
              value={activeClinicBranch?.id ?? ""}
              onChange={(value) => {
                if (value && value !== activeClinicBranch?.id)
                  setActiveClinicBranch(value);
              }}
              options={clinicBranches.map((branch) => ({
                value: branch.id,
                label: branch.code
                  ? `${branch.name} (${branch.code})`
                  : branch.name,
              }))}
            />
          ) : (
            <Fixed>{activeClinicBranch?.name ?? "No branch"}</Fixed>
          )}
        </Row>
      )}

      {usesCounters && (
        <Row icon={<Store className="h-3.5 w-3.5" />} label="Pharmacy">
          {branches.length > 1 ? (
            <Select
              size="sm"
              aria-label="Pharmacy"
              searchPlaceholder="Search pharmacies…"
              value={activeBranch.id}
              onChange={(value) => {
                const selected = branches.find(
                  (counter) => counter.id === value,
                );
                if (selected) setActiveBranch(selected);
              }}
              options={branches.map((counter) => ({
                value: counter.id,
                label: counterLabel(counter),
              }))}
            />
          ) : (
            <Fixed>
              {hasCounter
                ? counterLabel(activeBranch)
                : "No pharmacy in this branch"}
            </Fixed>
          )}
        </Row>
      )}
    </div>
  );
}

/** The pharmacy as the switcher names it: city added, the hub marked as such. */
export function useCounterLabel() {
  const { stockSupplyMode } = useRBAC();
  return (counter: {
    name: string;
    city?: string | null;
    stockMode?: "independent" | "hub" | "fed";
  }) => {
    const name = counter.city
      ? `${counter.name} (${counter.city})`
      : counter.name;
    return pharmacyOptionLabel(
      { name, stockMode: counter.stockMode },
      stockSupplyMode,
    );
  };
}

function Row({
  icon,
  label,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
        <span aria-hidden>{icon}</span>
        {label}
      </div>
      {children}
    </div>
  );
}

function Fixed({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-8 items-center truncate rounded-md border border-border bg-muted/40 px-2.5 text-[13px] font-semibold text-foreground">
      {children}
    </div>
  );
}
