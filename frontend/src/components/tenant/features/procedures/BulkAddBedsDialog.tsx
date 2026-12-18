"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronDown, Loader2, Plus, Save, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MODAL_HEADER_BAND_CLASS, MODAL_HEADER_CLOSE_CLASS } from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  hospitalInfrastructureService,
  type HospitalWardItem,
  type ProcedureRoomListItem,
} from "@/services/procedure-rooms.service";
import {
  createSequentially,
  findDuplicateRowIndexes,
  lastBedNumber,
  nextFreeBedNumber,
  summarizeBatch,
  WARDLESS_ROOM_BED_NOTE,
} from "./hospital-infrastructure.helpers";

/** A large general ward room can hold far more beds than a floor has floors. */
const MAX_BEDS_PER_BATCH = 50;
const BED_NUMBER_MAX_LENGTH = 20;

type BedRow = {
  key: number;
  bedNumber: string;
  category: string;
  features: string[];
  isActive: boolean;
};

type Props = {
  rooms: ProcedureRoomListItem[];
  wards: HospitalWardItem[];
  categories: string[];
  features: string[];
  initialRoomId: string;
  onClose: () => void;
  onCreated: () => Promise<void> | void;
};

/**
 * Add every bed of one room in a single pass: pick the room once, then one row
 * per bed. New rows continue the bed numbering and repeat the previous row's
 * category and features, so a 10-bed ward is "type B1, press Add 5 twice".
 */
export function BulkAddBedsDialog({
  rooms,
  wards,
  categories,
  features,
  initialRoomId,
  onClose,
  onCreated,
}: Props) {
  const nextKey = useRef(1);
  const makeRow = (overrides: Partial<BedRow> = {}): BedRow => ({
    key: nextKey.current++,
    bedNumber: "",
    category: categories[0] ?? "",
    features: [],
    isActive: true,
    ...overrides,
  });

  const [roomId, setRoomId] = useState(initialRoomId);
  const [existingBeds, setExistingBeds] = useState<string[]>([]);
  const [loadingExisting, setLoadingExisting] = useState(false);
  const [rows, setRows] = useState<BedRow[]>(() => [makeRow()]);
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [saving, setSaving] = useState(false);
  const [focusKey, setFocusKey] = useState<number | null>(null);

  const wardNames = useMemo(() => new Map(wards.map((ward) => [ward.id, ward.name])), [wards]);
  const selectedRoom = rooms.find((room) => room.id === roomId);

  // Load the room's current beds: shown for context, used to continue the
  // numbering, and checked so a clash is caught before anything is saved.
  useEffect(() => {
    if (!roomId) {
      setExistingBeds([]);
      return;
    }
    let cancelled = false;
    setLoadingExisting(true);
    hospitalInfrastructureService
      .listBeds(roomId, { status: "all", page: 1, pageSize: 500 })
      .then((response) => {
        if (cancelled) return;
        const numbers = response.data.map((bed) => bed.bedNumber);
        setExistingBeds(numbers);
        // Nothing typed yet: start right after the room's last bed.
        setRows((current) =>
          current.length === 1 && !current[0].bedNumber.trim()
            ? [{ ...current[0], bedNumber: nextFreeBedNumber(lastBedNumber(numbers), numbers) }]
            : current,
        );
      })
      .catch((error) => {
        if (!cancelled) toast.error(error instanceof Error ? error.message : "Failed to load the room's beds");
      })
      .finally(() => {
        if (!cancelled) setLoadingExisting(false);
      });
    return () => {
      cancelled = true;
    };
  }, [roomId]);

  const updateRow = (key: number, patch: Partial<BedRow>) => {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
    setErrors((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  const addRows = (count: number) => {
    const next = [...rows];
    let firstAdded: number | null = null;
    for (let i = 0; i < count && next.length < MAX_BEDS_PER_BATCH; i += 1) {
      const previous = next[next.length - 1];
      const taken = [...existingBeds, ...next.map((row) => row.bedNumber)];
      const start = previous?.bedNumber.trim() || lastBedNumber(existingBeds);
      const row = makeRow({
        bedNumber: nextFreeBedNumber(start, taken),
        category: previous?.category ?? categories[0] ?? "",
        features: [...(previous?.features ?? [])],
        isActive: previous?.isActive ?? true,
      });
      next.push(row);
      firstAdded ??= row.key;
    }
    setRows(next);
    if (firstAdded !== null) setFocusKey(firstAdded);
  };

  const removeRow = (key: number) => {
    setRows((current) => (current.length > 1 ? current.filter((row) => row.key !== key) : current));
  };

  const validate = (): Record<number, string> => {
    const found: Record<number, string> = {};
    const existing = new Set(existingBeds.map((number) => number.trim().toLowerCase()));
    rows.forEach((row) => {
      const number = row.bedNumber.trim();
      if (!number) found[row.key] = "Bed number is required";
      else if (number.length > BED_NUMBER_MAX_LENGTH) found[row.key] = `At most ${BED_NUMBER_MAX_LENGTH} characters`;
      else if (existing.has(number.toLowerCase())) found[row.key] = "Already exists in this room";
      else if (!row.category) found[row.key] = "Category is required";
    });
    for (const index of findDuplicateRowIndexes(rows, (row) => row.bedNumber)) {
      found[rows[index].key] ??= "Same bed number as another row";
    }
    return found;
  };

  const handleCreate = async () => {
    if (!roomId) {
      toast.error("Pick a room first.");
      return;
    }
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length > 0) {
      toast.error("Fix the highlighted rows first.");
      return;
    }

    setSaving(true);
    const loadingToast = toast.loading(rows.length > 1 ? `Adding ${rows.length} beds...` : "Adding bed...");
    const result = await createSequentially(rows, (row) =>
      hospitalInfrastructureService.createBed(roomId, {
        bedNumber: row.bedNumber.trim(),
        category: row.category,
        features: row.features,
        isActive: row.isActive,
      }),
    );
    setSaving(false);
    const summary = summarizeBatch(result, "bed", "beds");

    if (result.createdCount > 0) {
      await onCreated();
    }
    if (result.failures.length === 0) {
      toast.success(`${summary} in ${selectedRoom?.name ?? "the room"}`, { id: loadingToast });
      onClose();
      return;
    }
    // Keep only the rows that failed, each with its own server message.
    const failedRows = result.failures.map((failure) => rows[failure.index]);
    setRows(failedRows);
    setErrors(Object.fromEntries(result.failures.map((failure) => [rows[failure.index].key, failure.message])));
    const saved = rows.filter((_, index) => !result.failures.some((failure) => failure.index === index));
    setExistingBeds((current) => [...current, ...saved.map((row) => row.bedNumber.trim())]);
    toast.error(summary, { id: loadingToast });
  };

  const totalAfter = existingBeds.length + rows.length;
  const overCapacity = selectedRoom && selectedRoom.capacity > 0 && totalAfter > selectedRoom.capacity;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="fixed inset-0 bg-black/50" onClick={() => !saving && onClose()} />
      <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-4xl mx-4 shadow-xl max-h-[90vh] flex flex-col">
        <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
          <h2 className="text-lg leading-tight font-semibold tracking-tight">
            Add Beds
          </h2>
          <button
            type="button"
            aria-label="Close"
            className={MODAL_HEADER_CLOSE_CLASS}
            onClick={onClose}
            disabled={saving}
          >
            <X />
          </button>
        </div>

        <div className="px-6 py-4 space-y-4 overflow-y-auto">
          <div>
            <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Room *</Label>
            <Select value={roomId || undefined} onValueChange={setRoomId} disabled={saving}>
              <SelectTrigger className="h-9 text-sm">
                <SelectValue placeholder="Select room" />
              </SelectTrigger>
              <SelectContent>
                {rooms.map((room) => (
                  <SelectItem key={room.id} value={room.id}>
                    {room.name} ({room.code})
                    {room.wardId && wardNames.get(room.wardId) ? ` — ${wardNames.get(room.wardId)}` : " — No ward"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {roomId ? (
              <p className="mt-1.5 text-xs text-gray-500 dark:text-zinc-400">
                {loadingExisting ? (
                  "Loading this room's beds..."
                ) : existingBeds.length === 0 ? (
                  "No beds in this room yet."
                ) : (
                  <>
                    Already in this room ({existingBeds.length}):{" "}
                    {[...existingBeds]
                      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
                      .slice(0, 12)
                      .join(", ")}
                    {existingBeds.length > 12 ? ", …" : ""}
                  </>
                )}
                {selectedRoom && selectedRoom.capacity > 0 ? ` · Capacity ${selectedRoom.capacity}` : ""}
              </p>
            ) : null}
            {selectedRoom && !selectedRoom.wardId ? (
              <p className="mt-1.5 flex items-start gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                {WARDLESS_ROOM_BED_NOTE}
              </p>
            ) : null}
            {overCapacity ? (
              <p className="mt-1.5 flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                <AlertTriangle className="w-3.5 h-3.5" />
                This gives the room {totalAfter} beds, more than its capacity of {selectedRoom.capacity}. You can
                still save.
              </p>
            ) : null}
          </div>

          <div>
            <div className="hidden md:grid md:grid-cols-[1.5rem_8rem_11rem_1fr_7.5rem_2rem] gap-2 mb-1.5 text-xs font-medium text-gray-900 dark:text-white">
              <span />
              <span>Bed No. *</span>
              <span>Category *</span>
              <span>Features</span>
              <span>Status</span>
              <span />
            </div>
            <div className="space-y-2">
              {rows.map((row, index) => (
                <div
                  key={row.key}
                  className="grid grid-cols-1 md:grid-cols-[1.5rem_8rem_11rem_1fr_7.5rem_2rem] gap-2 items-start"
                >
                  <span className="hidden md:flex h-9 items-center text-xs text-gray-400 dark:text-zinc-500">
                    {index + 1}
                  </span>
                  <div>
                    <Input
                      value={row.bedNumber}
                      onChange={(event) => updateRow(row.key, { bedNumber: event.target.value })}
                      onKeyDown={(event) => {
                        // Enter on the last row adds the next bed.
                        if (event.key === "Enter") {
                          event.preventDefault();
                          if (index === rows.length - 1) addRows(1);
                        }
                      }}
                      autoFocus={focusKey === row.key}
                      placeholder="e.g. B1"
                      maxLength={BED_NUMBER_MAX_LENGTH}
                      className="h-9 text-sm"
                      aria-label={`Bed ${index + 1} number`}
                    />
                    {errors[row.key] ? <p className="mt-1 text-xs text-red-500">{errors[row.key]}</p> : null}
                  </div>
                  <Select value={row.category || undefined} onValueChange={(value) => updateRow(row.key, { category: value })}>
                    <SelectTrigger className="h-9 text-sm" aria-label={`Bed ${index + 1} category`}>
                      <SelectValue placeholder="Category" />
                    </SelectTrigger>
                    <SelectContent>
                      {categories.map((category) => (
                        <SelectItem key={category} value={category}>
                          {category}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        className="h-9 w-full justify-between text-sm font-normal"
                        aria-label={`Bed ${index + 1} features`}
                      >
                        <span className="truncate text-left">
                          {row.features.length === 0 ? (
                            <span className="text-gray-400 dark:text-zinc-500">None</span>
                          ) : (
                            row.features.join(", ")
                          )}
                        </span>
                        <ChevronDown className="w-4 h-4 shrink-0 opacity-50" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-56 max-h-72 overflow-y-auto">
                      {features.length === 0 ? (
                        <p className="px-2 py-1.5 text-xs text-gray-500">No bed features set up yet.</p>
                      ) : (
                        features.map((feature) => (
                          <DropdownMenuCheckboxItem
                            key={feature}
                            checked={row.features.includes(feature)}
                            onSelect={(event) => event.preventDefault()}
                            onCheckedChange={(checked) =>
                              updateRow(row.key, {
                                features: checked
                                  ? [...row.features, feature]
                                  : row.features.filter((item) => item !== feature),
                              })
                            }
                          >
                            {feature}
                          </DropdownMenuCheckboxItem>
                        ))
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <Select
                    value={row.isActive ? "Active" : "Inactive"}
                    onValueChange={(value) => updateRow(row.key, { isActive: value === "Active" })}
                  >
                    <SelectTrigger className="h-9 text-sm" aria-label={`Bed ${index + 1} status`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Active">Active</SelectItem>
                      <SelectItem value="Inactive">Inactive</SelectItem>
                    </SelectContent>
                  </Select>
                  {rows.length > 1 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-9 w-8 text-gray-400 hover:text-red-500"
                      onClick={() => removeRow(row.key)}
                      aria-label={`Remove bed ${index + 1}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  ) : (
                    <span className="hidden md:block" />
                  )}
                </div>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="border-dashed"
                onClick={() => addRows(1)}
                disabled={saving || rows.length >= MAX_BEDS_PER_BATCH}
              >
                <Plus className="w-4 h-4 mr-1.5" />
                Add another bed
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="border-dashed"
                onClick={() => addRows(5)}
                disabled={saving || rows.length >= MAX_BEDS_PER_BATCH}
              >
                +5 beds
              </Button>
              <span className="text-xs text-gray-400 dark:text-zinc-500">
                New rows continue the numbering and copy the row above. Press Enter on the last bed number to add
                one. Up to {MAX_BEDS_PER_BATCH} at a time.
              </span>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={saving || !roomId}
            onClick={() => void handleCreate()}
            style={{ backgroundColor: "var(--brand-primary)" }}
            className="text-white hover:opacity-90"
          >
            {saving ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Save className="w-4 h-4 mr-1.5" />}
            {rows.length > 1 ? `Create ${rows.length} beds` : "Create bed"}
          </Button>
        </div>
      </div>
    </div>
  );
}
