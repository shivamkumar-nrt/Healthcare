"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Package,
  Plus,
  RefreshCw,
  Trash2,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { confirmAction } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  ipdAdmissionsService,
  type IpdBedBoardItem,
} from "@/services/ipd-admissions.service";
import {
  IPD_DUTY_ROLES,
  IPD_SHIFTS,
  ipdRosterService,
  type DutyRole,
  type NurseShift,
  type OnDuty,
  type Roster,
  type RosterShift,
  type StationStock,
} from "@/services/ipd-roster.service";
import { usersService } from "@/services/users.service";
import {
  SHIFT_WINDOW,
  cellShifts,
  dayLabel,
  gapSummary,
  isUnstaffed,
  lowStockFirst,
  rosterDays,
  rosterGrid,
  shiftWeek,
  stationSummary,
  weekFrom,
} from "./roster.helpers";
import { SetupRequiredNotice } from "./SetupRequiredNotice";
import { IPD_SETUP_LINKS } from "./setup-links";

/**
 * The ward's duty roster (BR-04.6) and its own shelf (BR-04.7).
 *
 * The roster is read by anyone working the ward and changed only by whoever
 * holds `tenant:ipd.roster:manage`, so the week is always visible and the
 * buttons are not. Station stock is read straight from the pharmacy's
 * balances: this screen never holds a count of its own.
 */

interface WardOption {
  id: string;
  name: string;
  floorName: string;
  buildingName: string;
}

interface NurseOption {
  id: string;
  name: string;
  roleName: string;
}

const today = () => new Date().toISOString().slice(0, 10);

const personName = (user: {
  profile?: { firstName?: string | null; lastName?: string | null } | null;
  email?: string | null;
}) => {
  const profile = user.profile;
  const name = `${profile?.firstName ?? ""} ${profile?.lastName ?? ""}`.trim();
  return name || user.email || "Staff";
};

export function WardRosterPanel() {
  const { permissionSlugs, permissionsLoading } = useAuth();
  // Reading the roster comes with working the ward; changing it is a separate
  // permission, so the buttons are hidden rather than the week.
  const canManage =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:ipd.roster:manage");

  const [wards, setWards] = useState<WardOption[]>([]);
  const [wardId, setWardId] = useState<string>("");
  const [weekStart, setWeekStart] = useState<string>(today());

  const [roster, setRoster] = useState<Roster | null>(null);
  const [onDuty, setOnDuty] = useState<OnDuty | null>(null);
  const [stock, setStock] = useState<StationStock | null>(null);
  const [loading, setLoading] = useState(true);

  const [nurses, setNurses] = useState<NurseOption[]>([]);
  // null until the staff list has loaded; false when no one holds a nursing role.
  const [hasNursingRole, setHasNursingRole] = useState<boolean | null>(null);
  const [assigning, setAssigning] = useState<{
    shiftDate: string;
    shift: RosterShift;
  } | null>(null);
  const [form, setForm] = useState<{
    nurseUserId: string;
    dutyRole: DutyRole;
    note: string;
  }>({ nurseUserId: "", dutyRole: "Staff", note: "" });
  const [saving, setSaving] = useState(false);

  // The wards come from the bed board, which is the one place a ward's
  // building and floor are already resolved.
  useEffect(() => {
    let cancelled = false;
    ipdAdmissionsService
      .getBedBoard()
      .then((beds: IpdBedBoardItem[]) => {
        if (cancelled) return;
        const seen = new Map<string, WardOption>();
        for (const bed of beds) {
          if (!bed.wardId || seen.has(bed.wardId)) continue;
          seen.set(bed.wardId, {
            id: bed.wardId,
            name: bed.wardName,
            floorName: bed.floorName,
            buildingName: bed.buildingName,
          });
        }
        const options = [...seen.values()].sort((a, b) =>
          a.name.localeCompare(b.name),
        );
        setWards(options);
        setWardId((current) => current || options[0]?.id || "");
      })
      .catch(() => {
        if (!cancelled) setWards([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!canManage) return;
    let cancelled = false;
    usersService
      .getUsers({ status: "active" }, { pageSize: 200 })
      .then((page) => {
        if (cancelled) return;
        const rows = (page.data ?? []) as unknown as {
          id: string;
          email?: string | null;
          profile?: {
            firstName?: string | null;
            lastName?: string | null;
          } | null;
          role?: { name?: string | null } | null;
        }[];
        const all = rows.map((row) => ({
          id: row.id,
          name: personName(row),
          roleName: row.role?.name ?? "",
        }));
        // Nurses first, but never only nurses: a ward sister or a trainee on
        // another role still has to be rosterable.
        const nursing = all.filter((n) => /nurs/i.test(n.roleName));
        setHasNursingRole(nursing.length > 0);
        setNurses([
          ...nursing,
          ...all.filter((n) => !nursing.includes(n)),
        ]);
      })
      .catch(() => {
        if (!cancelled) setNurses([]);
      });
    return () => {
      cancelled = true;
    };
  }, [canManage]);

  const load = useCallback(async () => {
    if (!wardId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const range = weekFrom(weekStart);
    const [rosterResult, onDutyResult, stockResult] = await Promise.allSettled([
      ipdRosterService.roster({ wardId, from: range.from, to: range.to }),
      ipdRosterService.onDuty(wardId),
      ipdRosterService.stationStock(wardId),
    ]);
    setRoster(rosterResult.status === "fulfilled" ? rosterResult.value : null);
    setOnDuty(onDutyResult.status === "fulfilled" ? onDutyResult.value : null);
    setStock(stockResult.status === "fulfilled" ? stockResult.value : null);
    setLoading(false);
  }, [wardId, weekStart]);

  useEffect(() => {
    void load();
  }, [load]);

  const days = useMemo(() => {
    const range = weekFrom(weekStart);
    return rosterDays(range.from, range.to);
  }, [weekStart]);
  const grid = useMemo(() => rosterGrid(roster?.shifts ?? []), [roster]);
  const gaps = roster?.unstaffed ?? [];
  const stockLines = useMemo(
    () => lowStockFirst(stock?.lines ?? []),
    [stock],
  );

  const openAssign = (shiftDate: string, shift: RosterShift) => {
    setForm({ nurseUserId: "", dutyRole: "Staff", note: "" });
    setAssigning({ shiftDate, shift });
  };

  const submitAssign = async () => {
    if (!assigning || !wardId || !form.nurseUserId) return;
    setSaving(true);
    try {
      await ipdRosterService.assign({
        wardId,
        nurseUserId: form.nurseUserId,
        shiftDate: assigning.shiftDate,
        shift: assigning.shift,
        dutyRole: form.dutyRole,
        note: form.note.trim() || undefined,
      });
      toast.success(
        `Put on the ${assigning.shift.toLowerCase()} shift of ${dayLabel(assigning.shiftDate)}`,
      );
      setAssigning(null);
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not assign the shift",
      );
    } finally {
      setSaving(false);
    }
  };

  const removeShift = async (shift: NurseShift) => {
    const confirmed = await confirmAction({
      title: `Take ${shift.nurseName} off the ${shift.shift.toLowerCase()} shift?`,
      description: `${dayLabel(shift.shiftDate)} on ${shift.wardName}. The shift is left unstaffed until somebody else is put on it.`,
      confirmLabel: "Take off the shift",
      cancelLabel: "Keep on the shift",
    });
    if (!confirmed) return;
    try {
      await ipdRosterService.unassign(shift.id);
      toast.success(`${shift.nurseName} taken off the shift`);
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not change the roster",
      );
    }
  };

  const selectedWard = wards.find((w) => w.id === wardId);

  return (
    <div className="p-4 space-y-4">
      {/* ── Ward, week and who is on now ── */}
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[220px]">
          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-1.5 block">
            Ward
          </Label>
          <Select value={wardId} onValueChange={setWardId}>
            <SelectTrigger className="h-9 text-xs">
              <SelectValue placeholder="Choose a ward" />
            </SelectTrigger>
            <SelectContent>
              {wards.map((ward) => (
                <SelectItem key={ward.id} value={ward.id}>
                  {ward.name} — {ward.floorName}, {ward.buildingName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-1.5 block">
            Week starting
          </Label>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon"
              className="h-9 w-9"
              aria-label="Previous week"
              onClick={() => setWeekStart((w) => shiftWeek(w, -1))}
            >
              <ChevronLeft className="w-4 h-4" />
            </Button>
            <Input
              type="date"
              value={weekStart}
              onChange={(event) => setWeekStart(event.target.value)}
              className="h-9 w-[150px] text-xs"
            />
            <Button
              variant="outline"
              size="icon"
              className="h-9 w-9"
              aria-label="Next week"
              onClick={() => setWeekStart((w) => shiftWeek(w, 1))}
            >
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>
        </div>

        <Button
          variant="outline"
          size="sm"
          className="h-9 text-xs"
          onClick={() => void load()}
        >
          <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
          Refresh
        </Button>
      </div>

      {onDuty && (
        <Card className="p-3 border-gray-200 dark:border-zinc-800">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
              <UserCheck className="w-3.5 h-3.5 inline mr-1.5" style={{ color: "var(--brand-primary)" }} />
              On duty now: {onDuty.shift} shift, {dayLabel(onDuty.shiftDate)}
            </span>
            {onDuty.nurses.length === 0 ? (
              <Badge variant="destructive" className="text-[11px]">
                Nobody is rostered on this shift
              </Badge>
            ) : (
              onDuty.nurses.map((nurse) => (
                <Badge key={nurse.id} variant="secondary" className="text-[11px]">
                  {nurse.nurseName}
                  {nurse.dutyRole === "Incharge" ? " (in charge)" : ""}
                </Badge>
              ))
            )}
            <span className="text-[11px] text-gray-500 dark:text-zinc-400">
              {onDuty.handoversWritten} handover(s) written this shift
            </span>
          </div>
        </Card>
      )}

      {/* ── The week ── */}
      <Card className="border-gray-200 dark:border-zinc-800 overflow-hidden">
        <div className="flex items-center justify-between px-3 py-2 border-b border-gray-200 dark:border-zinc-800">
          <span className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            <CalendarDays className="w-3.5 h-3.5 inline mr-1.5" style={{ color: "var(--brand-primary)" }} />
            Duty roster{selectedWard ? ` — ${selectedWard.name}` : ""}
          </span>
          <span className="text-[11px] text-gray-500 dark:text-zinc-400">
            {gapSummary(gaps, days.length)}
          </span>
        </div>

        {loading ? (
          <p className="p-4 text-xs text-gray-500 dark:text-zinc-400">Loading the roster…</p>
        ) : wards.length === 0 ? (
          <div className="p-4">
            <SetupRequiredNotice
              message="No wards are set up yet. Add a building, its floors and wards, and they appear here."
              link={IPD_SETUP_LINKS.wards}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-xs">
              <thead>
                <tr className="border-b border-gray-200 dark:border-zinc-800">
                  <th className="text-left px-3 py-2 font-medium text-gray-500 dark:text-zinc-400 w-[130px]">
                    Shift
                  </th>
                  {days.map((day) => (
                    <th
                      key={day}
                      className="text-left px-3 py-2 font-medium text-gray-900 dark:text-white"
                    >
                      {dayLabel(day)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {IPD_SHIFTS.map((shift) => (
                  <tr key={shift} className="border-b border-gray-100 dark:border-zinc-900 align-top">
                    <td className="px-3 py-2">
                      <span className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                        {shift}
                      </span>
                      <span className="block text-[11px] text-gray-500 dark:text-zinc-400">
                        {SHIFT_WINDOW[shift]}
                      </span>
                    </td>
                    {days.map((day) => {
                      const cell = cellShifts(grid, day, shift);
                      const gap = isUnstaffed(gaps, day, shift);
                      return (
                        <td key={`${day}-${shift}`} className="px-3 py-2">
                          {gap ? (
                            <span className="inline-flex items-center gap-1 text-[11px] text-red-600 dark:text-red-400">
                              <AlertTriangle className="w-3 h-3" />
                              Nobody on
                            </span>
                          ) : (
                            <div className="space-y-1">
                              {cell.map((entry) => (
                                <div key={entry.id} className="flex items-center gap-1.5">
                                  <span className="text-gray-900 dark:text-white">
                                    {entry.nurseName}
                                    {entry.dutyRole === "Incharge" ? " ★" : ""}
                                  </span>
                                  {canManage && (
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-5 w-5"
                                      aria-label={`Take ${entry.nurseName} off this shift`}
                                      onClick={() => void removeShift(entry)}
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </Button>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                          {canManage && wardId && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 px-1.5 mt-1 text-[11px]"
                              onClick={() => openAssign(day, shift)}
                            >
                              <Plus className="w-3 h-3 mr-1" />
                              Add
                            </Button>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* ── The ward's own shelf ── */}
      <Card className="border-gray-200 dark:border-zinc-800 overflow-hidden">
        <div className="flex items-center justify-between px-3 py-2 border-b border-gray-200 dark:border-zinc-800">
          <span className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            <Package className="w-3.5 h-3.5 inline mr-1.5" style={{ color: "var(--brand-primary)" }} />
            Station stock{stock?.storeName ? ` — ${stock.storeName}` : ""}
          </span>
          <span className="text-[11px] text-gray-500 dark:text-zinc-400">
            {stock ? stationSummary(stock.lowCount, stock.lines.length) : ""}
          </span>
        </div>

        {stock && stock.storeId === null ? (
          <div className="p-4">
            <SetupRequiredNotice
              message="This ward has no station store yet. Create a department store for this ward in Pharmacy; the pharmacy then fills it through an indent, and what it holds appears here."
              link={IPD_SETUP_LINKS.stationStores}
            />
          </div>
        ) : stockLines.length === 0 ? (
          <p className="p-4 text-xs text-gray-500 dark:text-zinc-400">
            Nothing is stocked here yet. Raise an indent on the pharmacy for this store.
          </p>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-gray-200 dark:border-zinc-800">
                <th className="text-left px-3 py-2 font-medium text-gray-500 dark:text-zinc-400">Item</th>
                <th className="text-right px-3 py-2 font-medium text-gray-500 dark:text-zinc-400">On hand</th>
                <th className="text-right px-3 py-2 font-medium text-gray-500 dark:text-zinc-400">Reorder at</th>
              </tr>
            </thead>
            <tbody>
              {stockLines.map((item) => (
                <tr
                  key={item.medicineId}
                  className="border-b border-gray-100 dark:border-zinc-900"
                >
                  <td className="px-3 py-2 text-gray-900 dark:text-white">
                    {item.medicineName}
                    {item.low && (
                      <Badge variant="destructive" className="ml-2 text-[10px]">
                        Running low
                      </Badge>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right text-gray-900 dark:text-white">
                    {item.quantity}
                  </td>
                  <td className="px-3 py-2 text-right text-gray-500 dark:text-zinc-400">
                    {item.reorderLevel ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {/* ── Put a nurse on a shift ── */}
      <Dialog open={assigning !== null} onOpenChange={(open) => !open && setAssigning(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Put a nurse on this shift</DialogTitle>
            <DialogDescription>
              {assigning
                ? `${assigning.shift} shift (${SHIFT_WINDOW[assigning.shift]}), ${dayLabel(assigning.shiftDate)}${selectedWard ? `, ${selectedWard.name}` : ""}.`
                : ""}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div>
              <Label className="text-xs font-medium mb-1.5 block">
                Nurse <span className="text-red-500">*</span>
              </Label>
              <Select
                value={form.nurseUserId}
                onValueChange={(value) => setForm((p) => ({ ...p, nurseUserId: value }))}
              >
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="Choose who is on" />
                </SelectTrigger>
                <SelectContent>
                  {nurses.map((nurse) => (
                    <SelectItem key={nurse.id} value={nurse.id}>
                      {nurse.name}
                      {nurse.roleName ? ` — ${nurse.roleName}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {hasNursingRole === false ? (
                <SetupRequiredNotice
                  compact
                  className="mt-2"
                  message="No one holds a Nurse role yet; anyone active can still be rostered."
                  link={IPD_SETUP_LINKS.staff}
                />
              ) : null}
            </div>

            <div>
              <Label className="text-xs font-medium mb-1.5 block">On the shift as</Label>
              <Select
                value={form.dutyRole}
                onValueChange={(value) =>
                  setForm((p) => ({ ...p, dutyRole: value as DutyRole }))
                }
              >
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {IPD_DUTY_ROLES.map((role) => (
                    <SelectItem key={role} value={role}>
                      {role === "Incharge" ? "In charge of the shift" : "Staff nurse"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="text-xs font-medium mb-1.5 block">Note</Label>
              <Textarea
                value={form.note}
                onChange={(event) => setForm((p) => ({ ...p, note: event.target.value }))}
                placeholder="Covering for another nurse, training, and so on"
                rows={2}
                className="text-xs"
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setAssigning(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={!form.nurseUserId || saving}
              onClick={() => void submitAssign()}
            >
              {saving ? "Saving…" : "Put on the shift"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
