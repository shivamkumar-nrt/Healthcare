"use client";

import { useEffect, useState } from "react";
import { settingsService } from "@/services/settings.service";
import { getPhoneCurrency, type PhoneCurrency } from "@/lib/phone-format";

export const TENANT_PHONE_CURRENCY_EVENT = "kv-tenant-phone-currency-change";
export const TENANT_PHONE_CURRENCY_STORAGE_KEY = "kv-tenant-phone-currency";
const DEFAULT_TENANT_PHONE_CURRENCY: PhoneCurrency = "INR";

let cachedCurrency: PhoneCurrency | null = null;
let currencyRequest: Promise<PhoneCurrency> | null = null;

function persistCurrency(currency: PhoneCurrency) {
  cachedCurrency = currency;

  try {
    window.localStorage.setItem(TENANT_PHONE_CURRENCY_STORAGE_KEY, currency);
  } catch {}
}

function readStoredCurrency(): PhoneCurrency | null {
  try {
    const stored = window.localStorage.getItem(TENANT_PHONE_CURRENCY_STORAGE_KEY);
    return stored === "INR" || stored === "USD" ? stored : null;
  } catch {
    return null;
  }
}

async function loadTenantPhoneCurrency(): Promise<PhoneCurrency> {
  if (typeof window !== "undefined") {
    const stored = readStoredCurrency();
    if (stored) {
      cachedCurrency = stored;
    }
  }

  if (cachedCurrency) {
    return cachedCurrency;
  }

  if (!currencyRequest) {
    currencyRequest = settingsService
      .getGeneralSettings()
      .then((settings) => {
        const nextCurrency = getPhoneCurrency(settings.currency);
        if (typeof window !== "undefined") {
          persistCurrency(nextCurrency);
        } else {
          cachedCurrency = nextCurrency;
        }
        return nextCurrency;
      })
      .catch((): PhoneCurrency => {
        cachedCurrency = DEFAULT_TENANT_PHONE_CURRENCY;
        return DEFAULT_TENANT_PHONE_CURRENCY;
      })
      .finally(() => {
        currencyRequest = null;
      });
  }

  return currencyRequest;
}

export function useTenantPhoneCurrency() {
  const [currency, setCurrency] = useState<PhoneCurrency>(() => {
    if (typeof window !== "undefined") {
      return readStoredCurrency() ?? cachedCurrency ?? DEFAULT_TENANT_PHONE_CURRENCY;
    }

    return cachedCurrency ?? DEFAULT_TENANT_PHONE_CURRENCY;
  });

  useEffect(() => {
    let active = true;

    void loadTenantPhoneCurrency().then((resolvedCurrency) => {
      if (active) {
        setCurrency(resolvedCurrency);
      }
    });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const handleCurrencyChange = (event: Event) => {
      const nextCurrency = (event as CustomEvent<PhoneCurrency>).detail;
      if (!nextCurrency) {
        return;
      }

      persistCurrency(nextCurrency);
      setCurrency(nextCurrency);
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== TENANT_PHONE_CURRENCY_STORAGE_KEY || !event.newValue) {
        return;
      }

      const nextCurrency =
        event.newValue === "INR" || event.newValue === "USD"
          ? event.newValue
          : null;
      if (!nextCurrency) {
        return;
      }

      cachedCurrency = nextCurrency;
      setCurrency(nextCurrency);
    };

    window.addEventListener(TENANT_PHONE_CURRENCY_EVENT, handleCurrencyChange);
    window.addEventListener("storage", handleStorage);

    return () => {
      window.removeEventListener(
        TENANT_PHONE_CURRENCY_EVENT,
        handleCurrencyChange,
      );
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  return currency;
}
