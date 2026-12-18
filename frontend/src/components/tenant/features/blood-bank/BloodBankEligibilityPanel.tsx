"use client";

import type { ReactNode } from "react";
import { CheckCircle2, ShieldAlert, ShieldCheck, XCircle } from "lucide-react";
import { formatDate } from "./blood-bank.helpers";
import {
  buildEligibilityView,
  type EligibilityCheckInput,
} from "./eligibility.helpers";

/**
 * Presentational eligibility result: headline, the facts behind it, and every
 * check with a pass/fail icon. Used by the donor profile banner and the
 * assessment preview so both read the same way.
 */
export function BloodBankEligibilityPanel({
  check,
  actions,
  compact = false,
}: {
  check: EligibilityCheckInput;
  actions?: ReactNode;
  compact?: boolean;
}) {
  const view = buildEligibilityView(check);
  const tone = view.allowed
    ? "border-emerald-200 bg-emerald-50 dark:border-emerald-900/60 dark:bg-emerald-950/30"
    : "border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30";
  const headlineTone = view.allowed
    ? "text-emerald-800 dark:text-emerald-300"
    : "text-red-800 dark:text-red-300";
  const Icon = view.allowed ? ShieldCheck : ShieldAlert;
  const orderedChecks = [...view.failedChecks, ...view.passedChecks];

  return (
    <div
      role={view.allowed ? "status" : "alert"}
      className={`rounded-lg border p-4 ${tone}`}
    >
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="flex items-start gap-3">
          <Icon
            className={`mt-0.5 h-6 w-6 shrink-0 ${view.allowed ? "text-emerald-600" : "text-red-600"}`}
          />
          <div>
            <div
              className={`${compact ? "text-sm" : "text-base"} ${headlineTone}`}
              style={{ fontWeight: 700 }}
            >
              {view.headline}
            </div>
            {view.detail ? (
              <p className="mt-0.5 text-xs text-gray-700 dark:text-zinc-300">
                {view.detail}
              </p>
            ) : null}
          </div>
        </div>
        {actions ? <div className="shrink-0">{actions}</div> : null}
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 md:grid-cols-5">
        {view.facts
          .filter((fact) => fact.value !== null || fact.isDate)
          .map((fact) => (
            <div key={fact.label}>
              <dt className="text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                {fact.label}
              </dt>
              <dd
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                {fact.isDate ? formatDate(fact.value) : (fact.value ?? "—")}
              </dd>
            </div>
          ))}
      </dl>

      {orderedChecks.length > 0 ? (
        <ul className="mt-3 space-y-1">
          {orderedChecks.map((item) => (
            <li
              key={`${item.code}-${item.message}`}
              className="flex items-start gap-2 text-xs text-gray-800 dark:text-zinc-200"
            >
              {item.passed ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              ) : (
                <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
              )}
              <span>
                <span className="sr-only">{item.passed ? "Passed: " : "Failed: "}</span>
                {item.message}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
