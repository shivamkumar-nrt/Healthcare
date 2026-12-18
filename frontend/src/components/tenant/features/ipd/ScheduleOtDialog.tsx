"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ipdAdmissionsService, type AdmissionResponseDto } from "@/services/ipd-admissions.service";
import {
  ipdOtService,
  OT_ANAESTHESIA_TYPES,
  OT_PRIORITIES,
  OT_ROLES,
  OT_ROLE_LABELS,
  type OtCase,
  type OtRole,
  type OtRoom,
  type OtStaff,
} from "@/services/ipd-ot.service";
import { fromLocalInput, toLocalInput } from "./ot.helpers";
import { SetupRequiredNotice } from "./SetupRequiredNotice";
import { IPD_SETUP_LINKS } from "./setup-links";

const NONE = "none";

const errorText = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

/** Next full hour as a datetime-local value. */
function nextHour(plusHours = 0): string {
  const date = new Date();
  date.setMinutes(0, 0, 0);
  date.setHours(date.getHours() + 1 + plusHours);
  return toLocalInput(date.toISOString());
}

/**
 * Book a theatre case for an admitted patient, or change a booked one. The
 * server refuses a theatre, a patient or a team member who is already booked
 * at that time and says who.
 */
export function ScheduleOtDialog({
  open,
  onClose,
  onSaved,
  admissionId: fixedAdmissionId,
  editing,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (saved: OtCase) => void;
  /** Set when booking from an admission's own page. */
  admissionId?: string;
  editing?: OtCase | null;
}) {
  const [admissions, setAdmissions] = useState<AdmissionResponseDto[]>([]);
  const [rooms, setRooms] = useState<OtRoom[]>([]);
  // True once the theatre list has come back, so an empty one means none is set up.
  const [roomsLoaded, setRoomsLoaded] = useState(false);
  // True once the branch's staff list has come back.
  const [staffLoaded, setStaffLoaded] = useState(false);
  const [staff, setStaff] = useState<OtStaff[]>([]);
  const [admissionId, setAdmissionId] = useState(editing?.admissionId ?? fixedAdmissionId ?? "");
  const [roomId, setRoomId] = useState(editing?.roomId ?? "");
  const [procedureName, setProcedureName] = useState(editing?.procedureName ?? "");
  const [priority, setPriority] = useState<string>(editing?.priority ?? "Elective");
  const [start, setStart] = useState(editing ? toLocalInput(editing.scheduledStart) : nextHour());
  const [end, setEnd] = useState(editing ? toLocalInput(editing.scheduledEnd) : nextHour(2));
  const [anaesthesia, setAnaesthesia] = useState<string>(editing?.anaesthesiaType ?? NONE);
  const [notes, setNotes] = useState(editing?.notes ?? "");
  const [team, setTeam] = useState<Record<OtRole, string>>(() => {
    const initial = Object.fromEntries(OT_ROLES.map((role) => [role, NONE])) as Record<OtRole, string>;
    for (const member of editing?.team ?? []) initial[member.role] = member.userId;
    return initial;
  });
  const [busy, setBusy] = useState(false);

  const admission = admissions.find((a) => a.id === admissionId) ?? null;
  const branchId = admission?.branchId;

  useEffect(() => {
    if (!open) return;
    setRoomsLoaded(false);
    ipdOtService
      .rooms()
      .then((list) => {
        setRooms(list);
        setRoomsLoaded(true);
      })
      .catch(() => setRooms([]));
    if (!fixedAdmissionId && !editing) {
      ipdAdmissionsService.listAdmissions({ status: "Active", limit: 200 }).then(setAdmissions).catch(() => setAdmissions([]));
    } else {
      ipdAdmissionsService.getAdmission(editing?.admissionId ?? (fixedAdmissionId as string)).then((a) => setAdmissions([a])).catch(() => setAdmissions([]));
    }
  }, [open, fixedAdmissionId, editing]);

  useEffect(() => {
    if (!open || !branchId) return;
    setStaffLoaded(false);
    ipdOtService
      .staff(branchId)
      .then((list) => {
        setStaff(list);
        setStaffLoaded(true);
      })
      .catch(() => setStaff([]));
  }, [open, branchId]);

  const branchRooms = useMemo(() => rooms.filter((r) => !branchId || r.branchId === branchId), [rooms, branchId]);
  const startOk = start && end && new Date(end) > new Date(start);
  const canSave = !!admissionId && !!roomId && procedureName.trim().length >= 3 && !!startOk;

  const save = async () => {
    setBusy(true);
    try {
      const payload = {
        roomId,
        procedureName: procedureName.trim(),
        priority: priority as (typeof OT_PRIORITIES)[number],
        scheduledStart: fromLocalInput(start),
        scheduledEnd: fromLocalInput(end),
        ...(anaesthesia !== NONE ? { anaesthesiaType: anaesthesia as (typeof OT_ANAESTHESIA_TYPES)[number] } : {}),
        notes: notes.trim(),
        team: OT_ROLES.filter((role) => team[role] !== NONE).map((role) => ({ role, userId: team[role] })),
      };
      const saved = editing ? await ipdOtService.update(editing.id, payload) : await ipdOtService.schedule(admissionId, payload);
      toast.success(editing ? "Surgery updated." : "Surgery booked.");
      onSaved(saved);
    } catch (error) {
      toast.error(errorText(error, "Could not save the surgery."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{editing ? "Change the surgery" : "Book a surgery"}</DialogTitle>
          <DialogDescription>
            The theatre, the patient and each team member can only be in one surgery at a time. You will be told if there is a clash.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {!fixedAdmissionId && !editing && (
            <div>
              <Label className="mb-1.5 block text-xs">Patient</Label>
              <Select value={admissionId} onValueChange={(v) => { setAdmissionId(v); setRoomId(""); setTeam(Object.fromEntries(OT_ROLES.map((r) => [r, NONE])) as Record<OtRole, string>); }}>
                <SelectTrigger aria-label="Patient">
                  <SelectValue placeholder="Choose an admitted patient" />
                </SelectTrigger>
                <SelectContent>
                  {admissions.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.patientName} — {a.ward}/{a.bedNumber}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label className="mb-1.5 block text-xs">Procedure</Label>
              <Input aria-label="Procedure" value={procedureName} maxLength={255} onChange={(e) => setProcedureName(e.target.value)} placeholder="e.g. Laparoscopic appendicectomy" />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Theatre</Label>
              <Select value={roomId} onValueChange={setRoomId}>
                <SelectTrigger aria-label="Theatre">
                  <SelectValue placeholder={branchRooms.length ? "Choose a theatre" : "No theatre in this branch"} />
                </SelectTrigger>
                <SelectContent>
                  {branchRooms.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {roomsLoaded && branchId && branchRooms.length === 0 ? (
                <SetupRequiredNotice
                  compact
                  className="mt-2"
                  message="No operating theatre in this patient's branch. Add a room of type OT there first."
                  link={IPD_SETUP_LINKS.otRoom}
                />
              ) : null}
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Priority</Label>
              <Select value={priority} onValueChange={setPriority}>
                <SelectTrigger aria-label="Priority">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {OT_PRIORITIES.map((p) => (
                    <SelectItem key={p} value={p}>
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Starts</Label>
              <Input type="datetime-local" aria-label="Starts" value={start} onChange={(e) => setStart(e.target.value)} />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Ends</Label>
              <Input type="datetime-local" aria-label="Ends" value={end} onChange={(e) => setEnd(e.target.value)} />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Anaesthesia</Label>
              <Select value={anaesthesia} onValueChange={setAnaesthesia}>
                <SelectTrigger aria-label="Anaesthesia">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Not decided</SelectItem>
                  {OT_ANAESTHESIA_TYPES.map((t) => (
                    <SelectItem key={t} value={t}>
                      {t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div>
            <Label className="mb-1.5 block text-xs">Team</Label>
            {staffLoaded && staff.length === 0 ? (
              <SetupRequiredNotice
                compact
                className="mb-2"
                message="No staff work at this branch to put on the team."
                link={IPD_SETUP_LINKS.staff}
              />
            ) : null}
            <div className="grid gap-2 sm:grid-cols-2">
              {OT_ROLES.map((role) => (
                <Select key={role} value={team[role]} onValueChange={(v) => setTeam((t) => ({ ...t, [role]: v }))}>
                  <SelectTrigger aria-label={OT_ROLE_LABELS[role]}>
                    <SelectValue placeholder={OT_ROLE_LABELS[role]} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{OT_ROLE_LABELS[role]}: none</SelectItem>
                    {staff.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {OT_ROLE_LABELS[role]}: {s.name}
                        {s.role ? ` (${s.role})` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ))}
            </div>
            <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-400">A surgeon (and an anaesthetist unless it is local or none) is needed before the case can start.</p>
          </div>

          <div>
            <Label className="mb-1.5 block text-xs">Notes</Label>
            <Textarea className="min-h-16 text-sm" maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Equipment, implants or anything the theatre should prepare" />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={busy || !canSave} className="text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
            {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            {editing ? "Save changes" : "Book surgery"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
