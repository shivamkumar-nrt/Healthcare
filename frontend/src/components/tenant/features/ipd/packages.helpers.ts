import type {
  AdmissionPackage,
  IpdPackage,
  PackageCoverableType,
  PackageDeviation,
  UpsertPackagePayload,
} from "../../../../services/ipd-packages.service.ts";
import { PACKAGE_COVERABLE_TYPES } from "../../../../services/ipd-packages.service";
import { CHARGE_TYPE_LABELS, formatMoney } from "./billing.helpers";

const MAX_DAYS = 365;

/** "Bed, Doctor visits and Lab for 3 days" — what a package pays for, in words. */
export function describeCover(pkg: Pick<IpdPackage, "includedChargeTypes" | "includedDays">): string {
  const names = PACKAGE_COVERABLE_TYPES.filter((t) => pkg.includedChargeTypes.includes(t)).map(
    (t) => CHARGE_TYPE_LABELS[t] ?? t,
  );
  const list =
    names.length <= 1 ? (names[0] ?? "Nothing") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const days = pkg.includedDays
    ? `for ${pkg.includedDays} ${pkg.includedDays === 1 ? "day" : "days"}`
    : "for the whole stay";
  return `${list} ${days}`;
}

const shortDay = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  });
};

/** "Covers 10 Dec to 12 Dec" or "Covers from 10 Dec, the whole stay". */
export function describeWindow(applied: Pick<AdmissionPackage, "firstDay" | "lastDay">): string {
  return applied.lastDay
    ? `Covers ${shortDay(applied.firstDay)} to ${shortDay(applied.lastDay)}`
    : `Covers from ${shortDay(applied.firstDay)}, the whole stay`;
}

export interface DeviationRow {
  label: string;
  value: string;
  tone?: "warn" | "good";
}

/**
 * The package against what the stay has actually used. Variance is covered
 * work less the package price: a positive variance means the hospital is
 * absorbing more than it charged for (an overrun).
 */
export function deviationRows(dev: PackageDeviation): DeviationRow[] {
  const rows: DeviationRow[] = [
    { label: "Package price (with GST)", value: formatMoney(dev.packageTotal) },
    { label: "Covered work at list rates", value: formatMoney(dev.coveredTotal) },
    dev.overrun
      ? { label: "Overrun absorbed", value: formatMoney(dev.variance), tone: "warn" }
      : { label: "Within the package by", value: formatMoney(-dev.variance), tone: "good" },
  ];
  if (dev.excludedTotal > 0) rows.push({ label: "Not included, billed separately", value: formatMoney(dev.excludedTotal) });
  if (dev.beyondDaysTotal > 0) {
    const days = dev.extraBedDays > 0 ? ` (${dev.extraBedDays} extra bed ${dev.extraBedDays === 1 ? "day" : "days"})` : "";
    rows.push({ label: `After the package days${days}`, value: formatMoney(dev.beyondDaysTotal), tone: "warn" });
  }
  rows.push({ label: "Patient pays in all", value: formatMoney(dev.billableTotal) });
  return rows;
}

export interface PackageForm {
  id?: string;
  code: string;
  name: string;
  description: string;
  price: string;
  gst: string;
  days: string;
  types: string[];
  isActive: boolean;
  /** Kept as is on edit: the server replaces every field, so dropping it would widen the package to every branch. */
  branchId: string | null;
}

export const emptyPackageForm = (): PackageForm => ({
  code: "",
  name: "",
  description: "",
  price: "",
  gst: "0",
  days: "",
  types: ["Bed", "DoctorVisit", "Nursing"],
  isActive: true,
  branchId: null,
});

export function packageToForm(pkg: IpdPackage): PackageForm {
  return {
    id: pkg.id,
    code: pkg.code,
    name: pkg.name,
    description: pkg.description ?? "",
    price: String(pkg.price),
    gst: String(pkg.gstPercent),
    days: pkg.includedDays ? String(pkg.includedDays) : "",
    types: [...pkg.includedChargeTypes],
    isActive: pkg.isActive,
    branchId: pkg.branchId,
  };
}

const twoDecimals = (n: number) => Math.round(n * 100) === n * 100;

/** Checks the form the way the server will, so the user sees the problem first. */
export function packageFormProblem(form: PackageForm): string | null {
  const code = form.code.trim();
  if (code.length < 2 || code.length > 30) return "The code needs 2 to 30 characters.";
  const name = form.name.trim();
  if (name.length < 3 || name.length > 150) return "The name needs 3 to 150 characters.";
  if (form.description.length > 1000) return "Keep the description under 1,000 characters.";
  const price = Number(form.price.replace(/,/g, ""));
  if (!form.price.trim() || !Number.isFinite(price) || price < 1) return "Enter a price of at least ₹1.";
  if (price > 100_000_000 || !twoDecimals(price)) return "Enter a valid price.";
  const gst = Number(form.gst || "0");
  if (!Number.isFinite(gst) || gst < 0 || gst > 100 || !twoDecimals(gst)) return "GST must be between 0 and 100.";
  if (form.days.trim()) {
    const days = Number(form.days);
    if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) return `Days must be a whole number from 1 to ${MAX_DAYS}.`;
  }
  const types = form.types.filter((t) => (PACKAGE_COVERABLE_TYPES as readonly string[]).includes(t));
  if (types.length === 0) return "Pick at least one kind of charge the package covers.";
  return null;
}

export function packageFormPayload(form: PackageForm): UpsertPackagePayload {
  const description = form.description.trim();
  return {
    ...(form.id ? { id: form.id } : {}),
    code: form.code.trim().toUpperCase(),
    name: form.name.trim(),
    ...(description ? { description } : {}),
    price: Number(form.price.replace(/,/g, "")),
    gstPercent: Number(form.gst || "0"),
    includedDays: form.days.trim() ? Number(form.days) : null,
    includedChargeTypes: PACKAGE_COVERABLE_TYPES.filter((t) => form.types.includes(t)) as PackageCoverableType[],
    ...(form.branchId ? { branchId: form.branchId } : {}),
    isActive: form.isActive,
  };
}

/** Packages a user can pick now: active ones, by name. */
export function pickablePackages(rows: IpdPackage[]): IpdPackage[] {
  return rows.filter((p) => p.isActive).sort((a, b) => a.name.localeCompare(b.name));
}
