/*
 * Flag a result against its reference range as it is typed. Kept in step with
 * backend/src/modules-tenant/lab/lab-flag.ts, which flags the saved result:
 * the two must agree or the entry screen says one thing and the report
 * another.
 *
 * Catalogue ranges are written every which way: "13.0-17.0", "13.0–17.0"
 * (en dash), "4,000–10,000", "0.5 to 1.2", "<200", "≥40", "Up to 5". Splitting
 * on "-" alone read the en-dash ranges as unparseable and flagged Hb 5 g/dL
 * Normal (27-10-2026).
 *
 * A bare number ("15") is read as the upper limit, as lab reports print
 * "up to" limits (27-10-2026: 300 against "15" showed Normal).
 *
 * Critical is more than 30% below the low limit or 50% above the high one.
 */

export type LabFlag = "Normal" | "High" | "Low" | "Critical";

const NUM = String.raw`[-+]?\d*\.?\d+`;
const RANGE = new RegExp(String.raw`(${NUM})\s*(?:-|to)\s*(${NUM})`, "i");
const BELOW = new RegExp(String.raw`^(?:(<=)|<|up\s*to)\s*(${NUM})`, "i");
const ABOVE = new RegExp(String.raw`^(>=|>)\s*(${NUM})`);
const BARE = new RegExp(String.raw`^(${NUM})(?![\d.])`);

export interface ReferenceLimits {
  min: number | null;
  max: number | null;
  /** "<200": 200 itself is already High. */
  maxExclusive: boolean;
  /** ">40": 40 itself is already Low. */
  minExclusive: boolean;
}

function normalise(text: string): string {
  return text
    .replace(/[‐-―−]/g, "-")
    .replace(/,/g, "")
    .replace(/≤/g, "<=")
    .replace(/≥/g, ">=")
    .trim();
}

export function parseReferenceRange(refRange: string): ReferenceLimits | null {
  const text = normalise(refRange ?? "");
  if (!text) return null;

  const below = BELOW.exec(text);
  if (below) {
    return {
      min: null,
      max: Number.parseFloat(below[2]),
      maxExclusive: !below[1] && text.startsWith("<"),
      minExclusive: false,
    };
  }
  const above = ABOVE.exec(text);
  if (above) {
    return {
      min: Number.parseFloat(above[2]),
      max: null,
      maxExclusive: false,
      minExclusive: above[1] === ">",
    };
  }
  const range = RANGE.exec(text);
  if (range) {
    const a = Number.parseFloat(range[1]);
    const b = Number.parseFloat(range[2]);
    return { min: Math.min(a, b), max: Math.max(a, b), maxExclusive: false, minExclusive: false };
  }
  const bare = BARE.exec(text);
  if (bare) {
    return {
      min: null,
      max: Number.parseFloat(bare[1]),
      maxExclusive: false,
      minExclusive: false,
    };
  }
  return null;
}

export function computeLabFlag(value: string, refRange: string): LabFlag {
  const numeric = Number.parseFloat(String(value ?? "").replace(/,/g, ""));
  if (!Number.isFinite(numeric)) return "Normal";
  const limits = parseReferenceRange(refRange);
  if (!limits) return "Normal";
  const { min, max } = limits;

  if (min !== null && (limits.minExclusive ? numeric <= min : numeric < min)) {
    return min > 0 && numeric < min * 0.7 ? "Critical" : "Low";
  }
  if (max !== null && (limits.maxExclusive ? numeric >= max : numeric > max)) {
    return max > 0 && numeric > max * 1.5 ? "Critical" : "High";
  }
  return "Normal";
}

/** One letter per flag, the same on every lab screen. */
export const LAB_FLAG_LETTER: Record<LabFlag, "N" | "H" | "L" | "C"> = {
  Normal: "N",
  High: "H",
  Low: "L",
  Critical: "C",
};

export const LAB_FLAG_COLOR: Record<LabFlag, string> = {
  Normal: "#10b981",
  High: "#f59e0b",
  Low: "#3b82f6",
  Critical: "#dc2626",
};

/** A flag string from the API, unknown values read as Normal. */
export function asLabFlag(flag: string | null | undefined): LabFlag {
  return flag === "High" || flag === "Low" || flag === "Critical" ? flag : "Normal";
}
