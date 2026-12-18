"use client";

import { useEffect, useState } from "react";
import {
  pharmacyService,
  type StockSupplyMode,
} from "@/services/pharmacy.service";

/**
 * The clinic's warehouse-management mode, read once per page load and shared
 * by every screen that shows or hides godown lists, pickers and columns.
 * `null` while loading, so a screen can wait rather than flash godown UI.
 */
let cached: Promise<{ mode: StockSupplyMode; hubPharmacyId: string | null }> | null =
  null;

export function loadStockSupplyMode() {
  if (!cached) {
    cached = pharmacyService
      .getPosSettings()
      .then((settings) => ({
        mode:
          settings.stockSupplyMode ??
          (settings.enableMultiplePharmacies && settings.warehouseManagementEnabled
            ? (settings.warehouseMode ?? "off")
            : "off"),
        hubPharmacyId: settings.hubPharmacyId ?? null,
      }))
      .catch(() => {
        cached = null;
        return { mode: "off" as StockSupplyMode, hubPharmacyId: null };
      });
  }
  return cached;
}

/** Forget the cached mode, after the setting is saved. */
export function resetStockSupplyMode() {
  cached = null;
}

export function useStockSupplyMode(): {
  mode: StockSupplyMode | null;
  hubPharmacyId: string | null;
} {
  const [state, setState] = useState<{
    mode: StockSupplyMode | null;
    hubPharmacyId: string | null;
  }>({ mode: null, hubPharmacyId: null });
  useEffect(() => {
    let alive = true;
    void loadStockSupplyMode().then((value) => {
      if (alive) setState(value);
    });
    return () => {
      alive = false;
    };
  }, []);
  return state;
}
