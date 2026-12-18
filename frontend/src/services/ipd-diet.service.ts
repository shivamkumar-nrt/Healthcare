"use client";

import { clientApi } from "@/lib/client-api";

/** Diet & nutrition (BR-07); mirrors the server's rules in `ipd-diet.ts`. */

export const DIET_ROUTES = ["Oral", "Tube", "NBM"] as const;
export type DietRoute = (typeof DIET_ROUTES)[number];

export const DIET_CONSISTENCIES = ["Regular", "Soft", "Minced", "Pureed", "Liquid"] as const;
export type DietConsistency = (typeof DIET_CONSISTENCIES)[number];

export const MEALS = ["Breakfast", "MidMorning", "Lunch", "Evening", "Dinner", "Bedtime"] as const;
export type Meal = (typeof MEALS)[number];

export const MEAL_OUTCOMES = ["All", "Most", "Half", "Little", "Refused", "Withheld", "Missed"] as const;
export type MealOutcome = (typeof MEAL_OUTCOMES)[number];

export type DietOrderStatus = "Active" | "Replaced" | "Stopped";

export interface DietType {
  id: string | null;
  code: string;
  name: string;
  description: string | null;
  standard: boolean;
  isActive: boolean;
}

export interface DietOrder {
  id: string;
  admissionId: string;
  dietCode: string;
  dietName: string;
  route: DietRoute;
  consistency: DietConsistency | null;
  caloriesKcal: number | null;
  proteinG: number | null;
  fluidLimitMl: number | null;
  restrictions: string | null;
  instructions: string | null;
  nbmReason: string | null;
  nbmUntil: string | null;
  status: DietOrderStatus;
  orderedByName: string;
  orderedAt: string;
  endedByName: string | null;
  endedAt: string | null;
  endReason: string | null;
}

export interface DietMeal {
  id: string;
  mealDate: string;
  meal: Meal;
  outcome: MealOutcome;
  note: string | null;
  dietOrderId: string | null;
  dietName: string | null;
  recordedByName: string;
  recordedAt: string;
}

export interface AdmissionDiet {
  active: DietOrder | null;
  history: DietOrder[];
  meals: DietMeal[];
  today: string;
  warnings: string[];
  canChange: boolean;
  freeTextInstruction: string | null;
  allergies: string[];
}

export interface KitchenSlipRow {
  admissionId: string;
  admissionNumber: string;
  patientName: string;
  wardId: string | null;
  wardName: string | null;
  bedNumber: string | null;
  route: DietRoute | null;
  dietName: string | null;
  consistency: DietConsistency | null;
  fluidLimitMl: number | null;
  restrictions: string | null;
  instructions: string | null;
  nbmReason: string | null;
  allergies: string[];
  freeTextInstruction: string | null;
}

export interface KitchenSlip {
  generatedAt: string;
  date: string;
  meal: Meal | null;
  rows: KitchenSlipRow[];
  counts: { dietName: string; route: DietRoute; count: number }[];
  trays: number;
  nilByMouth: number;
  noOrder: number;
}

export interface DietOrderPayload {
  route: DietRoute;
  dietCode?: string;
  consistency?: DietConsistency;
  caloriesKcal?: number;
  proteinG?: number;
  fluidLimitMl?: number;
  restrictions?: string;
  instructions?: string;
  nbmReason?: string;
  nbmUntil?: string;
}

export interface DietTypePayload {
  id?: string;
  code: string;
  name: string;
  description?: string;
}

export const ipdDietService = {
  types: (all = false) =>
    clientApi<DietType[]>(`/ipd/diet/types${all ? "?all=true" : ""}`, { cache: "no-store" }),

  saveType: (payload: DietTypePayload) =>
    clientApi<DietType>("/ipd/diet/types", { method: "PUT", body: JSON.stringify(payload) }),

  retireType: (id: string) =>
    clientApi<DietType>(`/ipd/diet/types/${id}/retire`, { method: "POST" }),

  forAdmission: (admissionId: string) =>
    clientApi<AdmissionDiet>(`/ipd/admissions/${admissionId}/diet`, { cache: "no-store" }),

  order: (admissionId: string, payload: DietOrderPayload) =>
    clientApi<DietOrder>(`/ipd/admissions/${admissionId}/diet`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  stop: (admissionId: string, reason: string) =>
    clientApi<DietOrder>(`/ipd/admissions/${admissionId}/diet/stop`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  recordMeal: (
    admissionId: string,
    payload: { mealDate: string; meal: Meal; outcome: MealOutcome; note?: string },
  ) =>
    clientApi<DietMeal>(`/ipd/admissions/${admissionId}/diet/meals`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  kitchenSlip: (params: { wardId?: string; meal?: Meal } = {}) => {
    const query = new URLSearchParams();
    if (params.wardId) query.set("wardId", params.wardId);
    if (params.meal) query.set("meal", params.meal);
    const suffix = query.toString();
    return clientApi<KitchenSlip>(`/ipd/diet/kitchen-slip${suffix ? `?${suffix}` : ""}`, {
      cache: "no-store",
    });
  },
};
