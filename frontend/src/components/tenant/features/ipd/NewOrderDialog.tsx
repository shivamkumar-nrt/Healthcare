"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Loader2, Pill, Search, ShieldAlert } from "lucide-react";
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
import {
  IPD_DOSE_UNITS,
  IPD_FREQUENCIES,
  IPD_INSTRUCTION_ORDER_TYPES,
  IPD_ROUTES,
  ipdOrdersService,
  type IpdFrequency,
  type IpdInstructionOrderType,
  type IpdOrderPriority,
  type MedicineSearchResult,
  type OrderSafety,
} from "@/services/ipd-orders.service";
import { blockingAlerts, FREQUENCY_LABELS } from "./ipd-orders.helpers";
import { LabOrderForm, type LabDraft } from "./LabOrderForm";
import { SetupRequiredNotice } from "./SetupRequiredNotice";
import { IPD_SETUP_LINKS } from "./setup-links";

const errorText = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

const MIN_OVERRIDE_LENGTH = 5;

type Mode = "medicine" | "lab" | "instruction";

/**
 * Places a doctor's order: a medicine picked from the pharmacy list, checked
 * against the patient's allergies and current orders, or a plain instruction.
 * An alert never blocks silently: the doctor can go ahead by giving a reason,
 * which is kept with the order.
 */
export function NewOrderDialog({
  admissionId,
  open,
  onClose,
  onPlaced,
}: {
  admissionId: string;
  open: boolean;
  onClose: () => void;
  onPlaced: () => void;
}) {
  const [mode, setMode] = useState<Mode>("medicine");
  const [labDraft, setLabDraft] = useState<LabDraft>({ tests: [], priority: "Routine", clinicalInfo: "" });
  const [isSaving, setIsSaving] = useState(false);
  const [priority, setPriority] = useState<IpdOrderPriority>("Routine");

  // Medicine
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<MedicineSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [medicine, setMedicine] = useState<MedicineSearchResult | null>(null);
  const [safety, setSafety] = useState<OrderSafety | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [doseAmount, setDoseAmount] = useState("");
  const [doseUnit, setDoseUnit] = useState<string>("mg");
  const [route, setRoute] = useState<string>("Oral");
  const [frequency, setFrequency] = useState<IpdFrequency>("BD");
  const [durationDays, setDurationDays] = useState("");
  const [prnIndication, setPrnIndication] = useState("");
  const [indication, setIndication] = useState("");
  const [instructions, setInstructions] = useState("");
  const [overrideReason, setOverrideReason] = useState("");

  // Instruction
  const [orderType, setOrderType] = useState<IpdInstructionOrderType>("Diet");
  const [instruction, setInstruction] = useState("");

  // Search the pharmacy list as the doctor types.
  useEffect(() => {
    const term = query.trim();
    if (medicine || term.length < 2) {
      setResults([]);
      return;
    }
    let cancelled = false;
    setIsSearching(true);
    const timer = window.setTimeout(() => {
      ipdOrdersService
        .searchMedicines(term)
        .then((rows) => !cancelled && setResults(rows))
        .catch((error) => {
          console.error("Medicine search failed", error);
          if (!cancelled) setResults([]);
        })
        .finally(() => !cancelled && setIsSearching(false));
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, medicine]);

  const pick = (picked: MedicineSearchResult) => {
    setMedicine(picked);
    setQuery(picked.name);
    setResults([]);
    setSafety(null);
    setOverrideReason("");
    setIsChecking(true);
    ipdOrdersService
      .checkSafety(admissionId, picked.id)
      .then(setSafety)
      .catch((error) => {
        console.error("Safety check failed", error);
        toast.error("Could not check this medicine against the patient's record. Try again.");
        setMedicine(null);
      })
      .finally(() => setIsChecking(false));
  };

  const isPrn = frequency === "PRN";
  const amount = Number(doseAmount);
  const needsReason = !!safety?.requiresOverride;
  const alerts = safety ? blockingAlerts(safety) : [];
  const medicineValid =
    !!medicine &&
    !!safety &&
    !isChecking &&
    amount > 0 &&
    (!isPrn || prnIndication.trim().length >= 3) &&
    (!needsReason || overrideReason.trim().length >= MIN_OVERRIDE_LENGTH);
  const instructionValid = instruction.trim().length >= 3;

  const submit = async () => {
    setIsSaving(true);
    try {
      if (mode === "medicine" && medicine) {
        await ipdOrdersService.placeMedication(admissionId, {
          medicineId: medicine.id,
          doseAmount: amount,
          doseUnit,
          route,
          frequency,
          durationDays: !isPrn && durationDays ? Number(durationDays) : undefined,
          prnIndication: isPrn ? prnIndication.trim() : undefined,
          indication: indication.trim() || undefined,
          instructions: instructions.trim() || undefined,
          priority,
          overrideReason: needsReason ? overrideReason.trim() : undefined,
        });
        toast.success(`${medicine.name} ordered.`);
      } else if (mode === "lab") {
        await ipdOrdersService.placeLab(admissionId, {
          testIds: labDraft.tests.map((t) => t.id),
          priority: labDraft.priority,
          clinicalInfo: labDraft.clinicalInfo.trim() || undefined,
        });
        toast.success(`${labDraft.tests.length} test${labDraft.tests.length === 1 ? "" : "s"} ordered.`);
      } else {
        await ipdOrdersService.placeInstruction(admissionId, {
          orderType,
          instruction: instruction.trim(),
          priority,
        });
        toast.success(`${orderType} order placed.`);
      }
      onPlaced();
    } catch (error) {
      toast.error(errorText(error, "Could not place the order."));
    } finally {
      setIsSaving(false);
    }
  };

  const canSubmit =
    !isSaving && (mode === "medicine" ? medicineValid : mode === "lab" ? labDraft.tests.length > 0 : instructionValid);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !isSaving && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New order</DialogTitle>
          <DialogDescription>
            Medicines are chosen from the pharmacy list and checked against the patient&apos;s allergies and
            current orders. Lab tests go to the lab and are charged to the bill.
          </DialogDescription>
        </DialogHeader>

        <div className="flex rounded-md border border-gray-200 p-0.5 dark:border-zinc-800">
          {([
            ["medicine", "Medicine"],
            ["lab", "Lab test"],
            ["instruction", "Diet, nursing, activity, consult"],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setMode(value)}
              className={`flex-1 rounded px-3 py-1.5 text-xs ${
                mode === value ? "bg-gray-100 text-gray-900 dark:bg-zinc-800 dark:text-white" : "text-gray-500 dark:text-zinc-400"
              }`}
              style={mode === value ? { fontWeight: 600 } : undefined}
            >
              {label}
            </button>
          ))}
        </div>

        {mode === "medicine" ? (
          <div className="space-y-4">
            <div>
              <Label className="mb-1.5 block text-xs">Medicine</Label>
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" />
                <Input
                  className="pl-8"
                  placeholder="Type at least 2 letters of the name"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setMedicine(null);
                    setSafety(null);
                  }}
                />
                {isSearching && <Loader2 className="absolute right-2.5 top-2.5 h-4 w-4 animate-spin text-gray-400" />}
              </div>
              {results.length > 0 && (
                <ul className="mt-1 max-h-48 overflow-y-auto rounded-md border border-gray-200 dark:border-zinc-800">
                  {results.map((row) => (
                    <li key={row.id}>
                      <button
                        type="button"
                        onClick={() => pick(row)}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-zinc-900"
                      >
                        <Pill className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                        <span className="flex-1 truncate text-gray-900 dark:text-white">{row.name}</span>
                        {row.genericName && (
                          <span className="hidden truncate text-xs text-gray-500 sm:block">{row.genericName}</span>
                        )}
                        {row.isHighAlert && (
                          <Badge variant="outline" className="border-red-200 px-1.5 py-0 text-[0.625rem] text-red-600 dark:border-red-900 dark:text-red-400">
                            High alert
                          </Badge>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {!medicine && query.trim().length >= 2 && !isSearching && results.length === 0 && (
                <SetupRequiredNotice
                  compact
                  className="mt-1"
                  message="No matching medicine in the pharmacy list. It has to be in the medicine master before it can be ordered."
                  link={IPD_SETUP_LINKS.medicines}
                />
              )}
            </div>

            {medicine && (
              <>
                {isChecking && (
                  <p className="flex items-center gap-2 text-xs text-gray-500">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking against the patient&apos;s record...
                  </p>
                )}

                {safety && (
                  <div className="space-y-2">
                    {safety.patientAllergies.length > 0 && (
                      <p className="text-xs text-gray-600 dark:text-zinc-400">
                        Known allergies: <span style={{ fontWeight: 600 }}>{safety.patientAllergies.join(", ")}</span>
                      </p>
                    )}
                    {safety.isHighAlert && (
                      <p className="flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0" /> High-alert medicine. A second nurse must check each
                        dose before it is given.
                      </p>
                    )}
                    {alerts.length > 0 && (
                      <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 dark:border-red-900 dark:bg-red-950/30">
                        {alerts.map((alert) => (
                          <p key={alert} className="flex items-start gap-1.5 text-xs text-red-700 dark:text-red-300">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {alert}
                          </p>
                        ))}
                      </div>
                    )}
                    {safety.interactions
                      .filter((i) => i.severity !== "Major")
                      .map((i) => (
                        <p key={`${i.withMedicine}-${i.effect}`} className="text-xs text-amber-700 dark:text-amber-400">
                          {i.severity} interaction with {i.withMedicine}: {i.effect}
                        </p>
                      ))}
                    {needsReason && (
                      <div>
                        <Label className="mb-1.5 block text-xs">
                          Reason to order anyway <span className="text-red-500">*</span>
                        </Label>
                        <Textarea
                          rows={2}
                          maxLength={500}
                          value={overrideReason}
                          onChange={(e) => setOverrideReason(e.target.value)}
                          placeholder="e.g. Tolerated before; benefit outweighs the risk"
                        />
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="col-span-1">
                    <Label className="mb-1.5 block text-xs">
                      Dose <span className="text-red-500">*</span>
                    </Label>
                    <Input inputMode="decimal" value={doseAmount} onChange={(e) => setDoseAmount(e.target.value)} placeholder="500" />
                  </div>
                  <div className="col-span-1">
                    <Label className="mb-1.5 block text-xs">Unit</Label>
                    <Select value={doseUnit} onValueChange={setDoseUnit}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {IPD_DOSE_UNITS.map((unit) => (
                          <SelectItem key={unit} value={unit}>
                            {unit}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="col-span-1">
                    <Label className="mb-1.5 block text-xs">Route</Label>
                    <Select value={route} onValueChange={setRoute}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {IPD_ROUTES.map((r) => (
                          <SelectItem key={r} value={r}>
                            {r}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="col-span-1">
                    <Label className="mb-1.5 block text-xs">How often</Label>
                    <Select value={frequency} onValueChange={(v) => setFrequency(v as IpdFrequency)}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {IPD_FREQUENCIES.map((f) => (
                          <SelectItem key={f} value={f}>
                            {f} · {FREQUENCY_LABELS[f]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {isPrn ? (
                    <div className="sm:col-span-2">
                      <Label className="mb-1.5 block text-xs">
                        Give it when <span className="text-red-500">*</span>
                      </Label>
                      <Input value={prnIndication} maxLength={200} onChange={(e) => setPrnIndication(e.target.value)} placeholder="e.g. Pain more than 4/10, nausea" />
                    </div>
                  ) : (
                    <div>
                      <Label className="mb-1.5 block text-xs">For how many days (optional)</Label>
                      <Input inputMode="numeric" value={durationDays} onChange={(e) => setDurationDays(e.target.value.replace(/\D/g, "").slice(0, 2))} placeholder="Until stopped" />
                    </div>
                  )}
                  <div>
                    <Label className="mb-1.5 block text-xs">Priority</Label>
                    <Select value={priority} onValueChange={(v) => setPriority(v as IpdOrderPriority)}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Routine">Routine</SelectItem>
                        <SelectItem value="Urgent">Urgent</SelectItem>
                        <SelectItem value="STAT">STAT</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="mb-1.5 block text-xs">Reason for the medicine (optional)</Label>
                    <Input value={indication} maxLength={200} onChange={(e) => setIndication(e.target.value)} placeholder="e.g. Fever" />
                  </div>
                  <div>
                    <Label className="mb-1.5 block text-xs">Instructions to the nurse (optional)</Label>
                    <Input value={instructions} maxLength={500} onChange={(e) => setInstructions(e.target.value)} placeholder="e.g. Give after food" />
                  </div>
                </div>
              </>
            )}
          </div>
        ) : mode === "lab" ? (
          <LabOrderForm onChange={setLabDraft} />
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="mb-1.5 block text-xs">Type</Label>
                <Select value={orderType} onValueChange={(v) => setOrderType(v as IpdInstructionOrderType)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {IPD_INSTRUCTION_ORDER_TYPES.map((type) => (
                      <SelectItem key={type} value={type}>
                        {type}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">Priority</Label>
                <Select value={priority} onValueChange={(v) => setPriority(v as IpdOrderPriority)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Routine">Routine</SelectItem>
                    <SelectItem value="Urgent">Urgent</SelectItem>
                    <SelectItem value="STAT">STAT</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">
                Instruction <span className="text-red-500">*</span>
              </Label>
              <Textarea
                rows={3}
                maxLength={1000}
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                placeholder="e.g. Soft diet, low salt. Nil by mouth after 10 pm."
              />
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={!canSubmit} className="text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
            {isSaving && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
            {needsReason && mode === "medicine" ? "Order anyway" : "Place order"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
