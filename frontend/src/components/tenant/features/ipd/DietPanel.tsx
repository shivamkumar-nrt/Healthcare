"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Ban,
  Loader2,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Utensils,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  DIET_CONSISTENCIES,
  DIET_ROUTES,
  MEALS,
  ipdDietService,
  type AdmissionDiet,
  type DietConsistency,
  type DietMeal,
  type DietRoute,
  type DietType,
  type KitchenSlip,
  type Meal,
  type MealOutcome,
} from "@/services/ipd-diet.service";
import {
  MEAL_LABELS,
  OUTCOME_LABELS,
  ROUTE_LABELS,
  buildKitchenSlipHtml,
  describeDiet,
  dietOrderFormProblem,
  dietOrderPayload,
  dietOrderToForm,
  dietTypeFormProblem,
  mealChart,
  mealForHour,
  mealNoteRequired,
  outcomeTone,
  outcomesFor,
  targetsText,
  type DietOrderForm,
  type OutcomeTone,
} from "./diet.helpers";

/**
 * Diet & nutrition (BR-07).
 *
 * `AdmissionDietPanel` is the Diet tab of an admission: the diet in force, its
 * history and the meal chart. `KitchenSlipDialog` is the ward kitchen slip and,
 * for those who order diets, the clinic's own diet list.
 */

const errorText = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

const dayLabel = (isoDate: string, today: string) => {
  if (isoDate === today) return "Today";
  const date = new Date(`${isoDate}T00:00:00`);
  return date.toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short" });
};

const TONE_CLASS: Record<OutcomeTone, string> = {
  good: "bg-emerald-50 text-emerald-700 border-emerald-200",
  fair: "bg-amber-50 text-amber-700 border-amber-200",
  poor: "bg-rose-50 text-rose-700 border-rose-200",
  held: "bg-slate-100 text-slate-600 border-slate-200",
};

function useDietPermissions() {
  const { permissionSlugs, permissionsLoading } = useAuth();
  const has = (slug: string) => !permissionsLoading && hasPermissionSlug(permissionSlugs, slug);
  return { canOrder: has("tenant:ipd.diet:order"), canServe: has("tenant:ipd.diet:serve") };
}

type MealSlot = { date: string; meal: Meal; existing: DietMeal | null };

// ── The admission's Diet tab ──

export function AdmissionDietPanel({ admissionId }: { admissionId: string }) {
  const { canOrder, canServe } = useDietPermissions();
  const [state, setState] = useState<AdmissionDiet | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [types, setTypes] = useState<DietType[]>([]);
  const [ordering, setOrdering] = useState(false);
  const [form, setForm] = useState<DietOrderForm>(() => dietOrderToForm(null));
  const [showError, setShowError] = useState(false);

  const [stopping, setStopping] = useState(false);
  const [stopReason, setStopReason] = useState("");

  const [slot, setSlot] = useState<MealSlot | null>(null);
  const [outcome, setOutcome] = useState<MealOutcome>("All");
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setState(await ipdDietService.forAdmission(admissionId));
    } catch (error) {
      toast.error(errorText(error, "Could not load the diet."));
    } finally {
      setLoading(false);
    }
  }, [admissionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const openOrder = async () => {
    setForm(dietOrderToForm(state?.active ?? null));
    setShowError(false);
    setOrdering(true);
    try {
      setTypes(await ipdDietService.types());
    } catch (error) {
      toast.error(errorText(error, "Could not load the diet list."));
    }
  };

  const problem = dietOrderFormProblem(form);
  const submitOrder = async () => {
    setShowError(true);
    if (problem) return;
    setBusy(true);
    try {
      await ipdDietService.order(admissionId, dietOrderPayload(form));
      toast.success(form.route === "NBM" ? "Nil by mouth ordered." : "Diet ordered.");
      setOrdering(false);
      await load();
    } catch (error) {
      toast.error(errorText(error, "Could not order the diet."));
    } finally {
      setBusy(false);
    }
  };

  const submitStop = async () => {
    if (stopReason.trim().length < 3) {
      toast.error("Say why the diet is stopped.");
      return;
    }
    setBusy(true);
    try {
      await ipdDietService.stop(admissionId, stopReason.trim());
      toast.success("Diet stopped.");
      setStopping(false);
      await load();
    } catch (error) {
      toast.error(errorText(error, "Could not stop the diet."));
    } finally {
      setBusy(false);
    }
  };

  const route = state?.active?.route ?? null;
  const openSlot = (date: string, meal: Meal, existing: DietMeal | null) => {
    const allowed = outcomesFor(route);
    setSlot({ date, meal, existing });
    setOutcome(existing && allowed.includes(existing.outcome) ? existing.outcome : allowed[0]);
    setNote(existing?.note ?? "");
  };

  const submitMeal = async () => {
    if (!slot) return;
    if (mealNoteRequired(outcome, route) && note.trim().length < 3) {
      toast.error(outcome === "Missed" ? "Say why the meal was missed." : "Say why the meal was withheld.");
      return;
    }
    setBusy(true);
    try {
      await ipdDietService.recordMeal(admissionId, {
        mealDate: slot.date,
        meal: slot.meal,
        outcome,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      toast.success(`${MEAL_LABELS[slot.meal]} charted.`);
      setSlot(null);
      await load();
    } catch (error) {
      toast.error(errorText(error, "Could not chart the meal."));
    } finally {
      setBusy(false);
    }
  };

  const chart = useMemo(
    () => (state ? mealChart(state.meals, state.today, 3) : []),
    [state],
  );

  if (loading && !state) {
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-gray-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading the diet…
      </div>
    );
  }
  if (!state) return null;

  const active = state.active;
  const canChange = state.canChange;
  const past = state.history.filter((o) => o.status !== "Active");

  return (
    <div className="space-y-5 p-4">
      {state.warnings.length > 0 ? (
        <div className="space-y-1 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          {state.warnings.map((w) => (
            <p key={w} className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              {w}
            </p>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-gray-200 p-4 dark:border-zinc-800">
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Diet in force</p>
          {active ? (
            <>
              <p className="flex items-center gap-2 text-base font-semibold text-gray-900 dark:text-white">
                <Utensils className="h-4 w-4 text-[var(--brand-primary)]" />
                {describeDiet(active)}
                {active.route === "NBM" ? (
                  <Badge variant="outline" className="border-rose-200 bg-rose-50 text-rose-700">
                    Nothing from the kitchen
                  </Badge>
                ) : null}
              </p>
              {active.route === "NBM" ? (
                <p className="text-sm text-gray-700 dark:text-zinc-300">
                  {active.nbmReason}
                  {active.nbmUntil ? ` · until ${when(active.nbmUntil)}` : ""}
                </p>
              ) : null}
              {targetsText(active) ? (
                <p className="text-sm text-gray-700 dark:text-zinc-300">{targetsText(active)}</p>
              ) : null}
              {active.restrictions ? (
                <p className="text-sm text-gray-700 dark:text-zinc-300">Avoid: {active.restrictions}</p>
              ) : null}
              {active.instructions ? (
                <p className="text-sm text-gray-600 dark:text-zinc-400">{active.instructions}</p>
              ) : null}
              <p className="text-xs text-gray-500">
                Ordered by {active.orderedByName} · {when(active.orderedAt)}
              </p>
            </>
          ) : (
            <p className="text-sm text-gray-600 dark:text-zinc-400">
              No diet ordered.
              {state.freeTextInstruction
                ? ` The doctor's orders say: “${state.freeTextInstruction}”. Order it as a diet so the kitchen sees it.`
                : ""}
            </p>
          )}
          <p className="text-xs text-gray-500">
            Allergies:{" "}
            {state.allergies.length ? (
              <span className="font-semibold text-rose-700">{state.allergies.join(", ")}</span>
            ) : (
              "none recorded"
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" onClick={() => void load()} disabled={loading}>
            <RefreshCw className="mr-2 h-4 w-4" /> Refresh
          </Button>
          {canOrder && canChange ? (
            <Button size="sm" onClick={() => void openOrder()}>
              {active ? <Pencil className="mr-2 h-4 w-4" /> : <Plus className="mr-2 h-4 w-4" />}
              {active ? "Change diet" : "Order diet"}
            </Button>
          ) : null}
          {canOrder && canChange && active ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setStopReason("");
                setStopping(true);
              }}
            >
              <Ban className="mr-2 h-4 w-4" /> Stop
            </Button>
          ) : null}
        </div>
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Meal chart</h3>
        <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500 dark:bg-zinc-900">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Day</th>
                {MEALS.map((m) => (
                  <th key={m} className="px-3 py-2 text-left font-medium">
                    {MEAL_LABELS[m]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {chart.map((day) => (
                <tr key={day.date} className="border-t border-gray-100 dark:border-zinc-800">
                  <td className="whitespace-nowrap px-3 py-2 text-gray-700 dark:text-zinc-300">
                    {dayLabel(day.date, state.today)}
                  </td>
                  {MEALS.map((m) => {
                    const meal = day.meals[m] ?? null;
                    const editable = canServe && canChange;
                    const content = meal ? (
                      <Badge variant="outline" className={TONE_CLASS[outcomeTone(meal.outcome)]}>
                        {OUTCOME_LABELS[meal.outcome]}
                      </Badge>
                    ) : (
                      <span className="text-xs text-gray-400">{editable ? "Chart" : "—"}</span>
                    );
                    return (
                      <td key={m} className="px-3 py-2" title={meal?.note ?? undefined}>
                        {editable ? (
                          <button
                            type="button"
                            className="rounded px-1 py-0.5 hover:bg-gray-100 dark:hover:bg-zinc-800"
                            onClick={() => openSlot(day.date, m, meal)}
                          >
                            {content}
                          </button>
                        ) : (
                          content
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-gray-500">
          Today and the two days before can be charted. Charting a meal again corrects it.
        </p>
      </div>

      {past.length > 0 ? (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Earlier diets</h3>
          <ul className="space-y-1 text-sm">
            {past.map((o) => (
              <li key={o.id} className="text-gray-700 dark:text-zinc-300">
                <span className="font-medium">{describeDiet(o)}</span> · {when(o.orderedAt)} to{" "}
                {when(o.endedAt)} ·{" "}
                {o.status === "Replaced" ? "changed" : `stopped${o.endReason ? `: ${o.endReason}` : ""}`}
                {o.endedByName ? ` by ${o.endedByName}` : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* ── Ordering or changing the diet ── */}
      <Dialog open={ordering} onOpenChange={setOrdering}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{active ? "Change the diet" : "Order a diet"}</DialogTitle>
            <DialogDescription>
              {active
                ? "The new order replaces the one in force, which is kept in the history."
                : "The kitchen slip and the meal chart follow this order."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="diet-route">Route</Label>
              <Select
                value={form.route}
                onValueChange={(value) =>
                  setForm((prev) => ({
                    ...prev,
                    route: value as DietRoute,
                    consistency: value === "Tube" ? "Liquid" : prev.consistency,
                  }))
                }
              >
                <SelectTrigger id="diet-route">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DIET_ROUTES.map((r) => (
                    <SelectItem key={r} value={r}>
                      {ROUTE_LABELS[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {form.route !== "NBM" ? (
              <div className="space-y-2">
                <Label htmlFor="diet-code">Diet</Label>
                <Select
                  value={form.dietCode}
                  onValueChange={(value) => setForm((prev) => ({ ...prev, dietCode: value }))}
                >
                  <SelectTrigger id="diet-code">
                    <SelectValue placeholder="Choose a diet" />
                  </SelectTrigger>
                  <SelectContent>
                    {types.map((t) => (
                      <SelectItem key={t.code} value={t.code}>
                        {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="diet-nbm-until">Until (optional)</Label>
                <Input
                  id="diet-nbm-until"
                  type="datetime-local"
                  value={form.nbmUntil}
                  onChange={(e) => setForm((prev) => ({ ...prev, nbmUntil: e.target.value }))}
                />
              </div>
            )}
            {form.route === "NBM" ? (
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="diet-nbm-reason">Why nil by mouth</Label>
                <Input
                  id="diet-nbm-reason"
                  maxLength={300}
                  value={form.nbmReason}
                  placeholder="Fasting for surgery at 9 AM"
                  onChange={(e) => setForm((prev) => ({ ...prev, nbmReason: e.target.value }))}
                />
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <Label htmlFor="diet-consistency">Texture</Label>
                  <Select
                    value={form.route === "Tube" ? "Liquid" : form.consistency}
                    disabled={form.route === "Tube"}
                    onValueChange={(value) =>
                      setForm((prev) => ({ ...prev, consistency: value as DietConsistency }))
                    }
                  >
                    <SelectTrigger id="diet-consistency">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DIET_CONSISTENCIES.map((c) => (
                        <SelectItem key={c} value={c}>
                          {c}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="diet-kcal">Calories a day (kcal)</Label>
                  <Input
                    id="diet-kcal"
                    inputMode="numeric"
                    value={form.caloriesKcal}
                    onChange={(e) => setForm((prev) => ({ ...prev, caloriesKcal: e.target.value }))}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="diet-protein">Protein a day (g)</Label>
                  <Input
                    id="diet-protein"
                    inputMode="numeric"
                    value={form.proteinG}
                    onChange={(e) => setForm((prev) => ({ ...prev, proteinG: e.target.value }))}
                  />
                </div>
              </>
            )}
            <div className="space-y-2">
              <Label htmlFor="diet-fluid">Fluid limit a day (ml)</Label>
              <Input
                id="diet-fluid"
                inputMode="numeric"
                value={form.fluidLimitMl}
                onChange={(e) => setForm((prev) => ({ ...prev, fluidLimitMl: e.target.value }))}
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="diet-restrictions">Avoid</Label>
              <Input
                id="diet-restrictions"
                maxLength={500}
                value={form.restrictions}
                placeholder="No added salt, no peanuts"
                onChange={(e) => setForm((prev) => ({ ...prev, restrictions: e.target.value }))}
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="diet-instructions">Notes for the kitchen and the ward</Label>
              <Textarea
                id="diet-instructions"
                rows={2}
                maxLength={1000}
                value={form.instructions}
                onChange={(e) => setForm((prev) => ({ ...prev, instructions: e.target.value }))}
              />
            </div>
          </div>
          {showError && problem ? <p className="text-sm text-rose-600">{problem}</p> : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOrdering(false)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void submitOrder()} disabled={busy}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {form.route === "NBM" ? "Order nil by mouth" : "Order diet"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Stopping without a new diet ── */}
      <Dialog open={stopping} onOpenChange={setStopping}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Stop the diet</DialogTitle>
            <DialogDescription>
              The kitchen stops sending this patient a tray. To change the diet instead, use Change diet.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            rows={3}
            maxLength={300}
            value={stopReason}
            placeholder="Moved to parenteral nutrition"
            onChange={(e) => setStopReason(e.target.value)}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setStopping(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void submitStop()} disabled={busy}>
              Stop diet
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Charting a meal ── */}
      <Dialog
        open={slot !== null}
        onOpenChange={(open) => {
          if (!open) setSlot(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {slot ? `${MEAL_LABELS[slot.meal]} · ${dayLabel(slot.date, state.today)}` : "Meal"}
            </DialogTitle>
            <DialogDescription>
              {slot?.existing
                ? `Charted as “${OUTCOME_LABELS[slot.existing.outcome]}” by ${slot.existing.recordedByName}. Saving corrects it.`
                : route === "NBM"
                  ? "This patient is nil by mouth."
                  : "What did this meal come to?"}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Select value={outcome} onValueChange={(value) => setOutcome(value as MealOutcome)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {outcomesFor(route).map((o) => (
                  <SelectItem key={o} value={o}>
                    {OUTCOME_LABELS[o]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              maxLength={300}
              value={note}
              placeholder={mealNoteRequired(outcome, route) ? "Why (required)" : "Note (optional)"}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSlot(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void submitMeal()} disabled={busy}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── The kitchen slip and the diet list ──

const ALL = "all";

export function KitchenSlipDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { canOrder } = useDietPermissions();
  const [meal, setMeal] = useState<Meal>(() => mealForHour(new Date().getHours()));
  const [wardId, setWardId] = useState<string>(ALL);
  const [wards, setWards] = useState<{ id: string; name: string }[]>([]);
  const [slip, setSlip] = useState<KitchenSlip | null>(null);
  const [loading, setLoading] = useState(false);

  const [types, setTypes] = useState<DietType[]>([]);
  const [typeForm, setTypeForm] = useState<{ id?: string; code: string; name: string; description: string } | null>(
    null,
  );
  const [savingType, setSavingType] = useState(false);

  const loadSlip = useCallback(async () => {
    setLoading(true);
    try {
      const data = await ipdDietService.kitchenSlip({
        meal,
        ...(wardId !== ALL ? { wardId } : {}),
      });
      setSlip(data);
      if (wardId === ALL) {
        const seen = new Map<string, string>();
        for (const row of data.rows) {
          if (row.wardId && !seen.has(row.wardId)) seen.set(row.wardId, row.wardName ?? "Ward");
        }
        setWards([...seen].map(([id, name]) => ({ id, name })));
      }
    } catch (error) {
      toast.error(errorText(error, "Could not load the kitchen slip."));
    } finally {
      setLoading(false);
    }
  }, [meal, wardId]);

  const loadTypes = useCallback(async () => {
    try {
      setTypes((await ipdDietService.types(true)).filter((t) => !t.standard));
    } catch (error) {
      toast.error(errorText(error, "Could not load the diet list."));
    }
  }, []);

  useEffect(() => {
    if (open) void loadSlip();
  }, [open, loadSlip]);

  useEffect(() => {
    if (open && canOrder) void loadTypes();
  }, [open, canOrder, loadTypes]);

  const print = () => {
    if (!slip) return;
    const win = window.open("", "_blank", "width=1000,height=700");
    if (!win) {
      toast.error("Allow pop-ups to print the kitchen slip.");
      return;
    }
    const wardLabel = wardId === ALL ? "All wards" : (wards.find((w) => w.id === wardId)?.name ?? "Ward");
    win.document.write(buildKitchenSlipHtml(slip, { wardLabel }));
    win.document.close();
    win.focus();
    win.print();
  };

  const typeProblem = typeForm ? dietTypeFormProblem(typeForm) : null;
  const saveType = async () => {
    if (!typeForm || typeProblem) {
      if (typeProblem) toast.error(typeProblem);
      return;
    }
    setSavingType(true);
    try {
      await ipdDietService.saveType({
        ...(typeForm.id ? { id: typeForm.id } : {}),
        code: typeForm.code.trim(),
        name: typeForm.name.trim(),
        ...(typeForm.description.trim() ? { description: typeForm.description.trim() } : {}),
      });
      toast.success("Diet saved.");
      setTypeForm(null);
      await loadTypes();
    } catch (error) {
      toast.error(errorText(error, "Could not save the diet."));
    } finally {
      setSavingType(false);
    }
  };

  const retireType = async (type: DietType) => {
    if (!type.id) return;
    const confirmed = await confirmAction({
      title: `Retire ${type.name}?`,
      description: "It can no longer be chosen for new orders. Patients already on it keep it.",
      confirmLabel: "Retire diet",
    });
    if (!confirmed) return;
    try {
      await ipdDietService.retireType(type.id);
      toast.success("Diet retired.");
      await loadTypes();
    } catch (error) {
      toast.error(errorText(error, "Could not retire the diet."));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Diet &amp; kitchen</DialogTitle>
          <DialogDescription>
            What each admitted patient may eat, ward by ward, as the diets stand now.
          </DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="slip">
          <TabsList>
            <TabsTrigger value="slip">Kitchen slip</TabsTrigger>
            {canOrder ? <TabsTrigger value="diets">Clinic diets</TabsTrigger> : null}
          </TabsList>

          <TabsContent value="slip" className="space-y-4 pt-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <Label htmlFor="slip-meal">Meal</Label>
                <Select value={meal} onValueChange={(value) => setMeal(value as Meal)}>
                  <SelectTrigger id="slip-meal" className="w-40">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MEALS.map((m) => (
                      <SelectItem key={m} value={m}>
                        {MEAL_LABELS[m]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="slip-ward">Ward</Label>
                <Select value={wardId} onValueChange={setWardId}>
                  <SelectTrigger id="slip-ward" className="w-48">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>All wards</SelectItem>
                    {wards.map((w) => (
                      <SelectItem key={w.id} value={w.id}>
                        {w.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button variant="ghost" size="sm" onClick={() => void loadSlip()} disabled={loading}>
                <RefreshCw className="mr-2 h-4 w-4" /> Refresh
              </Button>
              <Button size="sm" onClick={print} disabled={!slip || loading}>
                <Printer className="mr-2 h-4 w-4" /> Print slip
              </Button>
            </div>

            {loading && !slip ? (
              <p className="flex items-center gap-2 text-sm text-gray-500">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading…
              </p>
            ) : slip ? (
              <>
                <div className="flex flex-wrap gap-2 text-sm">
                  <Badge variant="outline">Trays: {slip.trays}</Badge>
                  {slip.counts.map((c) => (
                    <Badge key={`${c.route}-${c.dietName}`} variant="outline" className="border-sky-200 bg-sky-50 text-sky-700">
                      {c.dietName}
                      {c.route === "Tube" ? " (tube)" : ""}: {c.count}
                    </Badge>
                  ))}
                  <Badge variant="outline" className="border-rose-200 bg-rose-50 text-rose-700">
                    Nil by mouth: {slip.nilByMouth}
                  </Badge>
                  {slip.noOrder > 0 ? (
                    <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-700">
                      No diet ordered: {slip.noOrder}
                    </Badge>
                  ) : null}
                </div>
                <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 text-xs text-gray-500 dark:bg-zinc-900">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">Ward · Bed</th>
                        <th className="px-3 py-2 text-left font-medium">Patient</th>
                        <th className="px-3 py-2 text-left font-medium">Diet</th>
                        <th className="px-3 py-2 text-left font-medium">Avoid &amp; notes</th>
                        <th className="px-3 py-2 text-left font-medium">Allergies</th>
                      </tr>
                    </thead>
                    <tbody>
                      {slip.rows.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-3 py-4 text-center text-gray-500">
                            No admitted patients.
                          </td>
                        </tr>
                      ) : (
                        slip.rows.map((row) => (
                          <tr
                            key={row.admissionId}
                            className={`border-t border-gray-100 dark:border-zinc-800 ${row.route === "NBM" ? "bg-rose-50/60" : ""}`}
                          >
                            <td className="whitespace-nowrap px-3 py-2">
                              {row.wardName ?? "—"} · {row.bedNumber ?? "—"}
                            </td>
                            <td className="px-3 py-2">
                              {row.patientName}
                              <div className="text-xs text-gray-500">{row.admissionNumber}</div>
                            </td>
                            <td className="px-3 py-2">
                              {row.route ? (
                                row.route === "NBM" ? (
                                  <span className="font-semibold text-rose-700">
                                    Nil by mouth{row.nbmReason ? ` · ${row.nbmReason}` : ""}
                                  </span>
                                ) : (
                                  describeDiet({ route: row.route, dietName: row.dietName ?? "", consistency: row.consistency })
                                )
                              ) : (
                                <span className="text-amber-700">
                                  No diet ordered
                                  {row.freeTextInstruction ? ` · doctor's note: ${row.freeTextInstruction}` : ""}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-gray-700 dark:text-zinc-300">
                              {[
                                row.restrictions,
                                row.fluidLimitMl ? `Fluids up to ${row.fluidLimitMl} ml/day` : null,
                                row.instructions,
                              ]
                                .filter(Boolean)
                                .join(" · ") || "—"}
                            </td>
                            <td className="px-3 py-2">
                              {row.allergies.length ? (
                                <span className="font-semibold text-rose-700">{row.allergies.join(", ")}</span>
                              ) : (
                                "—"
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            ) : null}
          </TabsContent>

          {canOrder ? (
            <TabsContent value="diets" className="space-y-3 pt-3">
              <p className="text-sm text-gray-600 dark:text-zinc-400">
                The standard diets (normal, soft, liquid, diabetic, renal, cardiac and others) are always available.
                Add the clinic&apos;s own here.
              </p>
              {typeForm ? (
                <div className="grid gap-3 rounded-lg border border-gray-200 p-3 sm:grid-cols-3 dark:border-zinc-800">
                  <div className="space-y-1">
                    <Label htmlFor="diet-type-code">Code</Label>
                    <Input
                      id="diet-type-code"
                      maxLength={32}
                      value={typeForm.code}
                      placeholder="JAIN"
                      onChange={(e) => setTypeForm((prev) => (prev ? { ...prev, code: e.target.value } : prev))}
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label htmlFor="diet-type-name">Name</Label>
                    <Input
                      id="diet-type-name"
                      maxLength={80}
                      value={typeForm.name}
                      placeholder="Jain diet"
                      onChange={(e) => setTypeForm((prev) => (prev ? { ...prev, name: e.target.value } : prev))}
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-3">
                    <Label htmlFor="diet-type-description">Description</Label>
                    <Input
                      id="diet-type-description"
                      maxLength={300}
                      value={typeForm.description}
                      onChange={(e) =>
                        setTypeForm((prev) => (prev ? { ...prev, description: e.target.value } : prev))
                      }
                    />
                  </div>
                  <div className="flex gap-2 sm:col-span-3">
                    <Button size="sm" onClick={() => void saveType()} disabled={savingType}>
                      {savingType ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                      Save diet
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setTypeForm(null)} disabled={savingType}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <Button size="sm" onClick={() => setTypeForm({ code: "", name: "", description: "" })}>
                  <Plus className="mr-2 h-4 w-4" /> Add a diet
                </Button>
              )}
              {types.length === 0 ? (
                <p className="text-sm text-gray-500">The clinic has no diets of its own yet.</p>
              ) : (
                <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 dark:divide-zinc-800 dark:border-zinc-800">
                  {types.map((t) => (
                    <li key={t.id ?? t.code} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                      <div>
                        <span className="font-medium">{t.name}</span>{" "}
                        <span className="text-xs text-gray-500">{t.code}</span>
                        {!t.isActive ? (
                          <Badge variant="outline" className="ml-2">
                            Retired
                          </Badge>
                        ) : null}
                        {t.description ? <div className="text-xs text-gray-500">{t.description}</div> : null}
                      </div>
                      <div className="flex gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setTypeForm({ id: t.id ?? undefined, code: t.code, name: t.name, description: t.description ?? "" })
                          }
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        {t.isActive ? (
                          <Button size="sm" variant="ghost" onClick={() => void retireType(t)}>
                            <Ban className="h-4 w-4" />
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </TabsContent>
          ) : null}
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
