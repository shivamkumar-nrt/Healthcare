import type {
  DietConsistency,
  DietMeal,
  DietOrder,
  DietOrderPayload,
  DietRoute,
  KitchenSlip,
  Meal,
  MealOutcome,
} from "../../../../services/ipd-diet.service.ts";
import { MEALS } from "../../../../services/ipd-diet.service";
import { escapeHtml } from "./billing.helpers";

/** Diet & nutrition (BR-07): labels, the order form, the meal chart and the kitchen slip. */

export const ROUTE_LABELS: Record<DietRoute, string> = {
  Oral: "By mouth",
  Tube: "Tube feed",
  NBM: "Nil by mouth",
};

export const MEAL_LABELS: Record<Meal, string> = {
  Breakfast: "Breakfast",
  MidMorning: "Mid-morning",
  Lunch: "Lunch",
  Evening: "Evening tea",
  Dinner: "Dinner",
  Bedtime: "Bedtime",
};

export const OUTCOME_LABELS: Record<MealOutcome, string> = {
  All: "Ate all",
  Most: "Ate most",
  Half: "Ate half",
  Little: "Ate little",
  Refused: "Refused",
  Withheld: "Withheld",
  Missed: "Missed",
};

export type OutcomeTone = "good" | "fair" | "poor" | "held";

export function outcomeTone(outcome: MealOutcome): OutcomeTone {
  if (outcome === "All" || outcome === "Most") return "good";
  if (outcome === "Half") return "fair";
  if (outcome === "Little" || outcome === "Refused") return "poor";
  return "held";
}

const EATING: readonly MealOutcome[] = ["All", "Most", "Half", "Little"];

/** Whether charting this outcome needs a note, as the server asks. */
export function mealNoteRequired(outcome: MealOutcome, route: DietRoute | null): boolean {
  if (outcome === "Missed") return true;
  return outcome === "Withheld" && route !== "NBM";
}

/** The outcomes a nurse may choose for a patient on this route. */
export function outcomesFor(route: DietRoute | null): MealOutcome[] {
  const all: MealOutcome[] = ["All", "Most", "Half", "Little", "Refused", "Withheld", "Missed"];
  return route === "NBM" ? all.filter((o) => !EATING.includes(o)) : all;
}

// ── The order form ──

export interface DietOrderForm {
  route: DietRoute;
  dietCode: string;
  consistency: DietConsistency;
  caloriesKcal: string;
  proteinG: string;
  fluidLimitMl: string;
  restrictions: string;
  instructions: string;
  nbmReason: string;
  /** A `datetime-local` value, or empty. */
  nbmUntil: string;
}

export function emptyDietOrderForm(): DietOrderForm {
  return {
    route: "Oral",
    dietCode: "NORMAL",
    consistency: "Regular",
    caloriesKcal: "",
    proteinG: "",
    fluidLimitMl: "",
    restrictions: "",
    instructions: "",
    nbmReason: "",
    nbmUntil: "",
  };
}

/** Starts a change of diet from the order in force, so only what changes is typed. */
export function dietOrderToForm(order: DietOrder | null): DietOrderForm {
  if (!order) return emptyDietOrderForm();
  const text = (n: number | null) => (n === null ? "" : String(n));
  return {
    route: order.route,
    dietCode: order.route === "NBM" ? "NORMAL" : order.dietCode,
    consistency: order.consistency ?? "Regular",
    caloriesKcal: text(order.caloriesKcal),
    proteinG: text(order.proteinG),
    fluidLimitMl: text(order.fluidLimitMl),
    restrictions: order.restrictions ?? "",
    instructions: order.instructions ?? "",
    nbmReason: "",
    nbmUntil: "",
  };
}

const LIMITS = {
  caloriesKcal: { min: 1, max: 6000, label: "calorie target", unit: "kcal" },
  proteinG: { min: 1, max: 400, label: "protein target", unit: "g" },
  fluidLimitMl: { min: 1, max: 10000, label: "fluid limit", unit: "ml" },
} as const;

function wholeNumberProblem(value: string, key: keyof typeof LIMITS): string | null {
  if (!value.trim()) return null;
  const n = Number(value);
  const { min, max, label, unit } = LIMITS[key];
  if (!Number.isInteger(n) || n < min || n > max) {
    return `The ${label} must be a whole number from ${min} to ${max} ${unit}.`;
  }
  return null;
}

/** Why the form cannot be sent, or null. `now` is the time on the device. */
export function dietOrderFormProblem(form: DietOrderForm, now: Date = new Date()): string | null {
  if (form.route === "NBM") {
    if (form.nbmReason.trim().length < 3) {
      return "Say why the patient is nil by mouth (for example, fasting for surgery).";
    }
    if (form.nbmUntil) {
      const until = new Date(form.nbmUntil);
      if (Number.isNaN(until.getTime())) return "The time nil by mouth ends is not a date.";
      if (until.getTime() <= now.getTime()) return "The time nil by mouth ends must be in the future.";
    }
    return wholeNumberProblem(form.fluidLimitMl, "fluidLimitMl");
  }
  if (!form.dietCode.trim()) return "Choose a diet.";
  if (form.route === "Tube" && form.consistency !== "Liquid") return "A tube feed is always liquid.";
  return (
    wholeNumberProblem(form.caloriesKcal, "caloriesKcal") ??
    wholeNumberProblem(form.proteinG, "proteinG") ??
    wholeNumberProblem(form.fluidLimitMl, "fluidLimitMl")
  );
}

/** What is sent: only the fields that apply to the route, blanks left out. */
export function dietOrderPayload(form: DietOrderForm): DietOrderPayload {
  const optionalNumber = (value: string) => (value.trim() ? Number(value) : undefined);
  const optionalText = (value: string) => (value.trim() ? value.trim() : undefined);
  const payload: DietOrderPayload = { route: form.route };
  const fluid = optionalNumber(form.fluidLimitMl);
  if (fluid !== undefined) payload.fluidLimitMl = fluid;
  const restrictions = optionalText(form.restrictions);
  if (restrictions) payload.restrictions = restrictions;
  const instructions = optionalText(form.instructions);
  if (instructions) payload.instructions = instructions;

  if (form.route === "NBM") {
    payload.nbmReason = form.nbmReason.trim();
    if (form.nbmUntil) payload.nbmUntil = new Date(form.nbmUntil).toISOString();
    return payload;
  }
  payload.dietCode = form.dietCode;
  payload.consistency = form.route === "Tube" ? "Liquid" : form.consistency;
  const calories = optionalNumber(form.caloriesKcal);
  if (calories !== undefined) payload.caloriesKcal = calories;
  const protein = optionalNumber(form.proteinG);
  if (protein !== undefined) payload.proteinG = protein;
  return payload;
}

// ── Describing an order ──

/** "Diabetic · Soft · by mouth", or "Nil by mouth". */
export function describeDiet(
  order: Pick<DietOrder, "route" | "dietName" | "consistency">,
): string {
  if (order.route === "NBM") return "Nil by mouth";
  const parts = [order.dietName];
  if (order.consistency && order.consistency !== "Regular") parts.push(order.consistency);
  parts.push(order.route === "Tube" ? "tube feed" : "by mouth");
  return parts.join(" · ");
}

/** "1800 kcal · 60 g protein · fluids up to 1500 ml a day", or "". */
export function targetsText(
  order: Pick<DietOrder, "caloriesKcal" | "proteinG" | "fluidLimitMl">,
): string {
  const parts: string[] = [];
  if (order.caloriesKcal) parts.push(`${order.caloriesKcal} kcal`);
  if (order.proteinG) parts.push(`${order.proteinG} g protein`);
  if (order.fluidLimitMl) parts.push(`fluids up to ${order.fluidLimitMl} ml a day`);
  return parts.join(" · ");
}

// ── The meal chart ──

export interface MealChartDay {
  date: string;
  meals: Partial<Record<Meal, DietMeal>>;
}

/** Adds whole days to a YYYY-MM-DD date. */
export function shiftDate(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** The chart as a grid, newest day first: `days` days ending today. */
export function mealChart(meals: DietMeal[], today: string, days = 3): MealChartDay[] {
  const grid: MealChartDay[] = [];
  for (let i = 0; i < days; i += 1) {
    const date = shiftDate(today, -i);
    const row: MealChartDay = { date, meals: {} };
    for (const meal of meals) {
      if (meal.mealDate === date) row.meals[meal.meal] = meal;
    }
    grid.push(row);
  }
  return grid;
}

// ── The clinic's own diets ──

export function dietTypeFormProblem(form: { code: string; name: string }): string | null {
  const code = form.code.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (!/^[A-Z][A-Z0-9_]{1,31}$/.test(code)) {
    return "The code must start with a letter and use only letters, digits and underscores (2 to 32 characters).";
  }
  if (!form.name.trim()) return "Give the diet a name.";
  return null;
}

// ── The kitchen slip ──

/** The printable ward kitchen slip (BR-07.2). Every value is escaped. */
export function buildKitchenSlipHtml(
  slip: KitchenSlip,
  options: { wardLabel?: string; clinicName?: string } = {},
): string {
  const when = new Date(slip.generatedAt).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const meal = slip.meal ? MEAL_LABELS[slip.meal] : "All meals";
  const rows = slip.rows
    .map((row) => {
      const diet = row.route
        ? row.route === "NBM"
          ? `<b>NIL BY MOUTH</b>${row.nbmReason ? `<br><small>${escapeHtml(row.nbmReason)}</small>` : ""}`
          : `${escapeHtml(row.dietName)}${row.route === "Tube" ? " <small>(tube feed)</small>" : ""}`
        : `<i>No diet ordered</i>${
            row.freeTextInstruction ? `<br><small>Doctor's note: ${escapeHtml(row.freeTextInstruction)}</small>` : ""
          }`;
      const texture = row.route && row.route !== "NBM" ? escapeHtml(row.consistency ?? "") : "";
      const notes = [
        row.restrictions ? escapeHtml(row.restrictions) : "",
        row.fluidLimitMl ? `Fluids up to ${escapeHtml(row.fluidLimitMl)} ml/day` : "",
        row.instructions ? escapeHtml(row.instructions) : "",
      ]
        .filter(Boolean)
        .join("<br>");
      const allergies = row.allergies.length
        ? `<b class="allergy">${row.allergies.map((a) => escapeHtml(a)).join(", ")}</b>`
        : "None recorded";
      return `<tr class="${row.route === "NBM" ? "nbm" : ""}"><td>${escapeHtml(row.wardName ?? "—")}</td><td>${escapeHtml(
        row.bedNumber ?? "—",
      )}</td><td>${escapeHtml(row.patientName)}<br><small>${escapeHtml(row.admissionNumber)}</small></td><td>${diet}</td><td>${texture}</td><td>${notes}</td><td>${allergies}</td><td class="tick"></td></tr>`;
    })
    .join("");
  const tally = slip.counts
    .map(
      (c) =>
        `<li>${escapeHtml(c.dietName)}${c.route === "Tube" ? " (tube feed)" : ""}: <b>${escapeHtml(c.count)}</b></li>`,
    )
    .join("");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Kitchen slip</title><style>
body{font-family:Arial,sans-serif;font-size:12px;color:#111;margin:24px}
h1{font-size:18px;margin:0}h2{font-size:13px;margin:16px 0 6px}
.meta{color:#555;margin:4px 0 12px}
table{width:100%;border-collapse:collapse}th,td{border:1px solid #999;padding:5px;vertical-align:top;text-align:left}
th{background:#f1f1f1}tr.nbm td{background:#fff3f3}.allergy{color:#b00020}.tick{width:40px}
ul{margin:0;padding-left:18px}small{color:#555}
</style></head><body>
<h1>${escapeHtml(options.clinicName ?? "Kitchen slip")}</h1>
<div class="meta">Kitchen slip · ${escapeHtml(meal)} · ${escapeHtml(options.wardLabel ?? "All wards")} · printed ${escapeHtml(when)}</div>
<h2>Trays to send: ${escapeHtml(slip.trays)}</h2>
${tally ? `<ul>${tally}</ul>` : "<p>No trays.</p>"}
<p>Nil by mouth: <b>${escapeHtml(slip.nilByMouth)}</b> · No diet ordered: <b>${escapeHtml(slip.noOrder)}</b></p>
<table><thead><tr><th>Ward</th><th>Bed</th><th>Patient</th><th>Diet</th><th>Texture</th><th>Restrictions &amp; notes</th><th>Allergies</th><th>Sent</th></tr></thead>
<tbody>${rows || '<tr><td colspan="8">No admitted patients.</td></tr>'}</tbody></table>
</body></html>`;
}

/** The meals in their order of the day; used to lay out the chart. */
export const MEAL_ORDER: readonly Meal[] = MEALS;

/** The meal the kitchen is preparing next at this hour of the clinic's day. */
export function mealForHour(hour: number): Meal {
  if (hour < 9) return "Breakfast";
  if (hour < 11) return "MidMorning";
  if (hour < 15) return "Lunch";
  if (hour < 18) return "Evening";
  if (hour < 21) return "Dinner";
  return "Bedtime";
}
