import assert from "node:assert/strict";
import test from "node:test";
import type { DietMeal, DietOrder, KitchenSlip } from "../../../../services/ipd-diet.service.ts";
import {
  buildKitchenSlipHtml,
  describeDiet,
  dietOrderFormProblem,
  dietOrderPayload,
  dietOrderToForm,
  dietTypeFormProblem,
  emptyDietOrderForm,
  mealChart,
  mealForHour,
  mealNoteRequired,
  outcomesFor,
  outcomeTone,
  shiftDate,
  targetsText,
} from "./diet.helpers.ts";

const NOW = new Date("2026-12-11T06:00:00Z");

const order = (overrides: Partial<DietOrder> = {}): DietOrder => ({
  id: "o-1",
  admissionId: "adm-1",
  dietCode: "DIABETIC",
  dietName: "Diabetic",
  route: "Oral",
  consistency: "Soft",
  caloriesKcal: 1800,
  proteinG: 60,
  fluidLimitMl: null,
  restrictions: "No added sugar",
  instructions: null,
  nbmReason: null,
  nbmUntil: null,
  status: "Active",
  orderedByName: "Dr Neha",
  orderedAt: "2026-12-11T04:00:00Z",
  endedByName: null,
  endedAt: null,
  endReason: null,
  ...overrides,
});

test("an oral diet needs a diet; targets must be whole numbers in range", () => {
  const form = emptyDietOrderForm();
  assert.equal(dietOrderFormProblem(form, NOW), null);
  assert.equal(dietOrderFormProblem({ ...form, dietCode: "" }, NOW), "Choose a diet.");
  assert.match(dietOrderFormProblem({ ...form, caloriesKcal: "9000" }, NOW) ?? "", /calorie/);
  assert.match(dietOrderFormProblem({ ...form, proteinG: "12.5" }, NOW) ?? "", /protein/);
  assert.match(dietOrderFormProblem({ ...form, fluidLimitMl: "0" }, NOW) ?? "", /fluid/);
});

test("a tube feed must be liquid", () => {
  const form = { ...emptyDietOrderForm(), route: "Tube" as const };
  assert.equal(dietOrderFormProblem(form, NOW), "A tube feed is always liquid.");
  assert.equal(dietOrderFormProblem({ ...form, consistency: "Liquid" }, NOW), null);
});

test("nil by mouth needs a reason and a future end time if one is given", () => {
  const form = { ...emptyDietOrderForm(), route: "NBM" as const };
  assert.match(dietOrderFormProblem(form, NOW) ?? "", /Say why/);
  const reasoned = { ...form, nbmReason: "Fasting for surgery" };
  assert.equal(dietOrderFormProblem(reasoned, NOW), null);
  assert.match(
    dietOrderFormProblem({ ...reasoned, nbmUntil: "2026-12-10T08:00" }, NOW) ?? "",
    /future/,
  );
});

test("the payload carries only what applies to the route", () => {
  const oral = dietOrderPayload({
    ...emptyDietOrderForm(),
    dietCode: "DIABETIC",
    consistency: "Soft",
    caloriesKcal: "1800",
    restrictions: "  No sugar ",
    nbmReason: "left over from before",
  });
  assert.deepEqual(oral, {
    route: "Oral",
    dietCode: "DIABETIC",
    consistency: "Soft",
    caloriesKcal: 1800,
    restrictions: "No sugar",
  });

  const nbm = dietOrderPayload({
    ...emptyDietOrderForm(),
    route: "NBM",
    caloriesKcal: "1800",
    nbmReason: " Surgery at 9 ",
    fluidLimitMl: "1500",
  });
  assert.deepEqual(nbm, { route: "NBM", nbmReason: "Surgery at 9", fluidLimitMl: 1500 });

  const tube = dietOrderPayload({ ...emptyDietOrderForm(), route: "Tube", dietCode: "HIGH_PROTEIN", consistency: "Soft" });
  assert.equal(tube.consistency, "Liquid");
});

test("changing a diet starts from the order in force, but never carries a fast over", () => {
  const form = dietOrderToForm(order({ fluidLimitMl: 1200 }));
  assert.equal(form.dietCode, "DIABETIC");
  assert.equal(form.caloriesKcal, "1800");
  assert.equal(form.fluidLimitMl, "1200");
  const fromNbm = dietOrderToForm(order({ route: "NBM", dietCode: "NBM", consistency: null, nbmReason: "Surgery" }));
  assert.equal(fromNbm.dietCode, "NORMAL");
  assert.equal(fromNbm.nbmReason, "");
  assert.deepEqual(dietOrderToForm(null), emptyDietOrderForm());
});

test("describes an order the way the ward says it", () => {
  assert.equal(describeDiet(order()), "Diabetic · Soft · by mouth");
  assert.equal(describeDiet(order({ consistency: "Regular" })), "Diabetic · by mouth");
  assert.equal(describeDiet(order({ route: "Tube", consistency: "Liquid" })), "Diabetic · Liquid · tube feed");
  assert.equal(describeDiet(order({ route: "NBM" })), "Nil by mouth");
  assert.equal(targetsText(order({ fluidLimitMl: 1500 })), "1800 kcal · 60 g protein · fluids up to 1500 ml a day");
  assert.equal(targetsText(order({ caloriesKcal: null, proteinG: null })), "");
});

test("meal outcomes: tone, notes and what a fasting patient can be charted as", () => {
  assert.equal(outcomeTone("All"), "good");
  assert.equal(outcomeTone("Half"), "fair");
  assert.equal(outcomeTone("Refused"), "poor");
  assert.equal(outcomeTone("Withheld"), "held");
  assert.equal(mealNoteRequired("Missed", "Oral"), true);
  assert.equal(mealNoteRequired("Withheld", "Oral"), true);
  assert.equal(mealNoteRequired("Withheld", "NBM"), false);
  assert.deepEqual(outcomesFor("NBM"), ["Refused", "Withheld", "Missed"]);
  assert.equal(outcomesFor("Oral").length, 7);
});

test("lays the meal chart out newest day first, across month ends", () => {
  assert.equal(shiftDate("2026-03-01", -1), "2026-02-28");
  const meal = (mealDate: string, m: DietMeal["meal"]): DietMeal => ({
    id: `${mealDate}-${m}`,
    mealDate,
    meal: m,
    outcome: "All",
    note: null,
    dietOrderId: null,
    dietName: null,
    recordedByName: "Nurse",
    recordedAt: "2026-12-11T06:00:00Z",
  });
  const chart = mealChart([meal("2026-12-01", "Lunch"), meal("2026-11-30", "Dinner")], "2026-12-01", 3);
  assert.deepEqual(chart.map((d) => d.date), ["2026-12-01", "2026-11-30", "2026-11-29"]);
  assert.equal(chart[0].meals.Lunch?.id, "2026-12-01-Lunch");
  assert.equal(chart[1].meals.Dinner?.id, "2026-11-30-Dinner");
  assert.deepEqual(chart[2].meals, {});
});

test("a clinic's own diet needs a storable code and a name", () => {
  assert.equal(dietTypeFormProblem({ code: "jain diet", name: "Jain" }), null);
  assert.match(dietTypeFormProblem({ code: "9X", name: "x" }) ?? "", /start with a letter/);
  assert.match(dietTypeFormProblem({ code: "JAIN", name: " " }) ?? "", /name/);
});

test("the kitchen slip escapes what it prints, and marks fasting patients and allergies", () => {
  const slip: KitchenSlip = {
    generatedAt: "2026-12-11T06:00:00Z",
    date: "2026-12-11",
    meal: "Lunch",
    rows: [
      {
        admissionId: "a1",
        admissionNumber: "IPD-1",
        patientName: "<script>alert(1)</script>",
        wardId: "w-a",
        wardName: "Ward A",
        bedNumber: "3",
        route: "Oral",
        dietName: "Diabetic",
        consistency: "Soft",
        fluidLimitMl: 1500,
        restrictions: "No sugar",
        instructions: null,
        nbmReason: null,
        allergies: ["Peanuts"],
        freeTextInstruction: null,
      },
      {
        admissionId: "a2",
        admissionNumber: "IPD-2",
        patientName: "Ravi",
        wardId: "w-a",
        wardName: "Ward A",
        bedNumber: "4",
        route: "NBM",
        dietName: "Nil by mouth",
        consistency: null,
        fluidLimitMl: null,
        restrictions: null,
        instructions: null,
        nbmReason: "Surgery at 9",
        allergies: [],
        freeTextInstruction: null,
      },
      {
        admissionId: "a3",
        admissionNumber: "IPD-3",
        patientName: "Meena",
        wardId: "w-b",
        wardName: "Ward B",
        bedNumber: "1",
        route: null,
        dietName: null,
        consistency: null,
        fluidLimitMl: null,
        restrictions: null,
        instructions: null,
        nbmReason: null,
        allergies: [],
        freeTextInstruction: "Soft diet",
      },
    ],
    counts: [{ dietName: "Diabetic", route: "Oral", count: 1 }],
    trays: 1,
    nilByMouth: 1,
    noOrder: 1,
  };
  const html = buildKitchenSlipHtml(slip, { wardLabel: "Ward A & B" });
  assert.ok(!html.includes("<script>alert(1)</script>"));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(html.includes("Ward A &amp; B"));
  assert.ok(html.includes("Lunch"));
  assert.ok(html.includes("Trays to send: 1"));
  assert.ok(html.includes("NIL BY MOUTH"));
  assert.ok(html.includes('class="allergy">Peanuts'));
  assert.ok(html.includes("Fluids up to 1500 ml/day"));
  assert.ok(html.includes("Doctor&#39;s note: Soft diet") || html.includes("Doctor's note: Soft diet"));
});

test("the slip opens on the meal the kitchen is preparing next", () => {
  assert.equal(mealForHour(6), "Breakfast");
  assert.equal(mealForHour(10), "MidMorning");
  assert.equal(mealForHour(13), "Lunch");
  assert.equal(mealForHour(16), "Evening");
  assert.equal(mealForHour(19), "Dinner");
  assert.equal(mealForHour(22), "Bedtime");
});
