"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Search, X } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { getPatients, type PatientListItem } from "@/services/patients.service";
import {
  ipdAdmissionsService,
  type IpdBedResponseDto,
} from "@/services/ipd-admissions.service";
import { formatRupees } from "./bed-board.helpers";

/** Holds a vacant bed for a patient who is about to be admitted. */
export function ReserveBedDialog({
  bed,
  onClose,
  onReserved,
}: {
  bed: IpdBedResponseDto | null;
  onClose: () => void;
  onReserved: () => void;
}) {
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<PatientListItem[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [patient, setPatient] = useState<PatientListItem | null>(null);
  const [note, setNote] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    if (!bed) return;
    setSearch("");
    setResults([]);
    setPatient(null);
    setNote("");
  }, [bed]);

  useEffect(() => {
    const term = search.trim();
    if (term.length < 2 || patient) {
      setResults([]);
      setIsSearching(false);
      return;
    }
    const current = ++seq.current;
    setIsSearching(true);
    const handle = setTimeout(() => {
      getPatients({ search: term }, { page: 1, pageSize: 8 })
        .then((page) => current === seq.current && setResults(page.data))
        .catch(() => current === seq.current && setResults([]))
        .finally(() => current === seq.current && setIsSearching(false));
    }, 300);
    return () => clearTimeout(handle);
  }, [search, patient]);

  const submit = async () => {
    if (!bed || !patient) return;
    setIsSaving(true);
    try {
      await ipdAdmissionsService.reserveBed(bed.id, {
        patientId: patient.id,
        note: note.trim() || undefined,
      });
      toast.success(`Bed ${bed.bedNumber} reserved for ${patient.name}`);
      onReserved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not reserve the bed");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={!!bed} onOpenChange={(open) => !open && !isSaving && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reserve bed {bed?.bedNumber}</DialogTitle>
          <DialogDescription>
            {bed ? `${bed.wardName} · ${bed.roomName} · ${formatRupees(bed.ratePerDay)}/day` : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label className="mb-1.5 block text-xs">
              Patient <span className="text-red-500">*</span>
            </Label>
            {patient ? (
              <div className="flex items-center justify-between rounded-md border border-gray-200 px-3 py-2 dark:border-zinc-800">
                <div>
                  <div className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                    {patient.name}
                  </div>
                  <div className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                    UHID {patient.patientNumber} · {patient.phone}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPatient(null)}
                  className="flex h-7 w-7 items-center justify-center rounded hover:bg-gray-100 dark:hover:bg-zinc-800"
                  aria-label="Change patient"
                >
                  <X className="h-4 w-4 text-gray-500" />
                </button>
              </div>
            ) : (
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" />
                <Input
                  autoFocus
                  className="pl-8"
                  placeholder="Search by name, phone or UHID"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                {(isSearching || results.length > 0) && (
                  <div className="absolute z-10 mt-1 max-h-60 w-full overflow-y-auto rounded-md border border-gray-200 bg-white shadow-lg dark:border-zinc-800 dark:bg-zinc-950">
                    {isSearching ? (
                      <div className="flex items-center gap-2 px-3 py-2 text-xs text-gray-500">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Searching...
                      </div>
                    ) : (
                      results.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setPatient(item);
                            setSearch("");
                          }}
                          className="block w-full px-3 py-2 text-left hover:bg-gray-50 dark:hover:bg-zinc-900"
                        >
                          <div className="text-sm text-gray-900 dark:text-white">{item.name}</div>
                          <div className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                            UHID {item.patientNumber} · {item.phone}
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
          <div>
            <Label className="mb-1.5 block text-xs">Note</Label>
            <Textarea
              rows={2}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Planned surgery tomorrow 9 AM"
            />
          </div>
          <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
            Only this patient can be admitted to a reserved bed. The hold clears
            when they are admitted, or cancel it from the bed.
          </p>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button
            onClick={submit}
            disabled={!patient || isSaving}
            style={{ backgroundColor: "var(--brand-primary)" }}
            className="text-white"
          >
            {isSaving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Reserve
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
