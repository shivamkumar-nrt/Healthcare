"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, FileInput, MoreHorizontal, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  biomedicalService,
  BME_CRITICALITIES,
  BME_EQUIPMENT_STATUSES,
  BME_MANUAL_STATUSES,
  BME_TICKET_PRIORITIES,
  type BmeCalibration,
  type BmeCategory,
  type BmeContract,
  type BmeCriticality,
  type BmeEquipment,
  type BmeLocations,
  type BmePmVisit,
  type BmeProcedureAsset,
  type BmeTicket,
  type BmeTicketPriority,
  type BmeVendor,
  type SaveBmeEquipment,
} from "@/services/biomedical.service";
import { AttachmentLink } from "./attachments";
import { BiomedicalLayout } from "./BiomedicalLayout";
import { allPages, downloadCsv } from "./csv";
import {
  DueDate,
  Field,
  FilterBar,
  fmtDate,
  fmtDateTime,
  fmtMinutes,
  fmtMoney,
  FormDialog,
  SelectField,
  Pager,
  Pill,
  Table,
  td,
  todayIso,
  useBmeAccess,
  useBmeBranch,
  useBmeLoad,
  useSubmit,
} from "./shared";

const LIMIT = 25;

export function EquipmentRegisterPage() {
  const branchId = useBmeBranch();
  const access = useBmeAccess();
  const today = todayIso();
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [wardPick, setWardPick] = useState("");
  const [exporting, setExporting] = useState(false);
  const [status, setStatus] = useState("");
  const [criticality, setCriticality] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<BmeEquipment | "new" | null>(null);
  const [viewing, setViewing] = useState<BmeEquipment | null>(null);
  const [condemning, setCondemning] = useState<BmeEquipment | null>(null);
  const [reporting, setReporting] = useState<BmeEquipment | null>(null);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const categories = useBmeLoad(() => biomedicalService.categories(), []);
  const vendors = useBmeLoad(() => biomedicalService.vendors(), []);
  // Wards belong to a branch; with no branch picked, offer those of every branch.
  const { availableBranches } = useTenantDashboardContext();
  const wardBranches = branchId ? availableBranches.filter((b) => b.id === branchId) : availableBranches;
  const wards = useBmeLoad(
    async () => {
      const perBranch = await Promise.all(
        wardBranches.map(async (b) => {
          const found = await biomedicalService.locations(b.id);
          return found.wards.map((w) => ({ value: w.id, label: wardBranches.length > 1 ? `${w.name} · ${b.name}` : w.name }));
        }),
      );
      return perBranch.flat();
    },
    [wardBranches.map((b) => b.id).join()],
  );
  // A ward of the branch that was open before must not hide the new branch's items.
  const wardId = (wards.data ?? []).some((w) => w.value === wardPick) ? wardPick : "";
  const filters = {
    branchId,
    search: query || undefined,
    categoryId: categoryId || undefined,
    wardId: wardId || undefined,
    status: status || undefined,
    criticality: criticality || undefined,
  };
  const list = useBmeLoad(
    () => biomedicalService.equipment({ ...filters, page, limit: LIMIT }),
    [branchId, query, categoryId, wardId, status, criticality, page],
  );

  const exportCsv = async () => {
    setExporting(true);
    try {
      const items = await allPages((p, limit) => biomedicalService.equipment({ ...filters, page: p, limit }));
      downloadCsv(
        `equipment-register-${today}.csv`,
        [
          "Asset code", "Equipment", "Category", "Make", "Model", "Serial number", "Branch", "Department", "Ward", "Room",
          "Criticality", "Status", "Next PM", "Calibration valid until", "Contract", "Contract end", "Open complaints",
        ],
        items.map((e) => [
          e.assetCode, e.name, e.categoryName, e.make, e.model, e.serialNumber, e.branchName, e.departmentName, e.wardName, e.roomName,
          e.criticality, e.status, e.nextPmDue, e.calibrationValidUntil, e.contractType, e.contractEndDate, e.openTickets,
        ]),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not prepare the file");
    } finally {
      setExporting(false);
    }
  };

  const setItemStatus = async (item: BmeEquipment, next: string) => {
    try {
      await biomedicalService.setEquipmentStatus(item.id, next);
      toast.success(`${item.assetCode} marked ${next}`);
      void list.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not change status");
    }
  };

  const remove = async (item: BmeEquipment) => {
    const confirmed = await confirmAction({
      title: `Delete ${item.assetCode} · ${item.name}?`,
      description: "Only an item with no history can be deleted. Condemn it instead if it has been used.",
      confirmLabel: "Delete",
    });
    if (!confirmed) return;
    try {
      await biomedicalService.deleteEquipment(item.id);
      toast.success("Equipment deleted");
      void list.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not delete");
    }
  };

  const rows = list.data?.items ?? [];

  return (
    <BiomedicalLayout
      title="Equipment Register"
      onReload={list.reload}
      isReloading={list.loading}
      actions={
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={exporting || !list.data?.total} onClick={() => void exportCsv()}>
            <Download className="mr-1 h-4 w-4" /> {exporting ? "Preparing…" : "Download CSV"}
          </Button>
          {access.manageEquipment && (
            <>
              <Button size="sm" variant="outline" onClick={() => setImporting(true)}>
                <FileInput className="mr-1 h-4 w-4" /> Import from Procedures
              </Button>
              <Button size="sm" onClick={() => setEditing("new")}>
                <Plus className="mr-1 h-4 w-4" /> Add equipment
              </Button>
            </>
          )}
        </div>
      }
    >
      <FilterBar>
        <div className="relative w-full md:min-w-[220px] md:flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input className="h-9 pl-9 text-sm" placeholder="Search code, name, serial, make" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <SelectField
          className="w-full md:w-48"
          value={categoryId}
          onChange={(v) => {
            setCategoryId(v);
            setPage(1);
          }}
          placeholder="All categories"
          options={(categories.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
        />
        <SelectField
          className="w-full md:w-48"
          value={wardId}
          onChange={(v) => {
            setWardPick(v);
            setPage(1);
          }}
          placeholder="All wards"
          options={wards.data ?? []}
        />
        <SelectField
          className="w-full md:w-44"
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          placeholder="All in use"
          options={BME_EQUIPMENT_STATUSES}
        />
        <SelectField
          className="w-full md:w-36"
          value={criticality}
          onChange={(v) => {
            setCriticality(v);
            setPage(1);
          }}
          placeholder="Any criticality"
          options={BME_CRITICALITIES}
        />
      </FilterBar>
      {list.error && <p className="text-sm text-red-600">{list.error}</p>}

      <Table
        head={["Asset", "Category", "Location", "Criticality", "Status", "Next PM", "Calibration", "Contract", ""]}
        isEmpty={rows.length === 0}
        loading={list.loading}
        empty="No equipment matches. Add equipment or import it from the Procedures register."
      >
        {rows.map((e) => (
          <tr key={e.id} className="hover:bg-gray-50 dark:hover:bg-zinc-900">
            <td className={td}>
              <button type="button" className="text-left" onClick={() => setViewing(e)}>
                <div className="text-gray-900 hover:underline dark:text-white" style={{ fontWeight: 600 }}>
                  {e.name}
                </div>
                <div className="text-xs text-gray-500">
                  {e.assetCode}
                  {e.make ? ` · ${e.make}` : ""}
                  {e.model ? ` ${e.model}` : ""}
                </div>
              </button>
            </td>
            <td className={td}>{e.categoryName}</td>
            <td className={td}>
              <div>{e.wardName ?? "—"}</div>
              <div className="text-xs text-gray-500">
                {[e.roomName, e.branchName].filter(Boolean).join(" · ")}
              </div>
            </td>
            <td className={td}>
              <Pill label={e.criticality} />
            </td>
            <td className={td}>
              <Pill label={e.status} />
              {e.openTickets > 0 && <div className="mt-1 text-xs text-amber-600">{e.openTickets} open complaint(s)</div>}
            </td>
            <td className={td}>
              <DueDate date={e.nextPmDue} today={today} soonDays={7} />
            </td>
            <td className={td}>
              <DueDate date={e.calibrationValidUntil} today={today} />
            </td>
            <td className={td}>
              {e.contractType ? (
                <div className="space-y-0.5">
                  <Pill label={e.contractType} />
                  <div className="text-xs">
                    <DueDate date={e.contractEndDate} today={today} />
                  </div>
                </div>
              ) : (
                <span className="text-xs text-gray-400">None</span>
              )}
            </td>
            <td className={`${td} text-right`}>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Actions">
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => setViewing(e)}>View history</DropdownMenuItem>
                  {access.raiseTicket && e.status !== "Condemned" && (
                    <DropdownMenuItem onClick={() => setReporting(e)}>Report a problem</DropdownMenuItem>
                  )}
                  {access.manageEquipment && e.status !== "Condemned" && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => setEditing(e)}>Edit</DropdownMenuItem>
                      {BME_MANUAL_STATUSES.filter((s) => s !== e.status).map((s) => (
                        <DropdownMenuItem key={s} onClick={() => void setItemStatus(e, s)}>
                          Mark {s}
                        </DropdownMenuItem>
                      ))}
                      <DropdownMenuItem className="text-red-600" onClick={() => setCondemning(e)}>
                        Condemn
                      </DropdownMenuItem>
                      <DropdownMenuItem className="text-red-600" onClick={() => void remove(e)}>
                        Delete
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </td>
          </tr>
        ))}
      </Table>
      {list.data && <Pager page={page} limit={LIMIT} total={list.data.total} onPage={setPage} />}

      {editing && (
        <EquipmentDialog
          item={editing === "new" ? null : editing}
          categories={(categories.data ?? []).filter((c) => c.isActive)}
          vendors={(vendors.data ?? []).filter((v) => v.isActive)}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void list.reload();
          }}
        />
      )}
      {viewing && <EquipmentHistoryDialog item={viewing} onClose={() => setViewing(null)} />}
      {condemning && (
        <CondemnDialog
          item={condemning}
          onClose={() => setCondemning(null)}
          onDone={() => {
            setCondemning(null);
            void list.reload();
          }}
        />
      )}
      {reporting && (
        <ReportProblemDialog
          equipment={reporting}
          onClose={() => setReporting(null)}
          onDone={() => {
            setReporting(null);
            void list.reload();
          }}
        />
      )}
      {importing && (
        <ImportDialog
          categories={(categories.data ?? []).filter((c) => c.isActive)}
          onClose={() => setImporting(false)}
          onDone={() => {
            setImporting(false);
            void list.reload();
          }}
        />
      )}
    </BiomedicalLayout>
  );
}

function EquipmentDialog({
  item,
  categories,
  vendors,
  onClose,
  onSaved,
}: {
  item: BmeEquipment | null;
  categories: BmeCategory[];
  vendors: BmeVendor[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { availableBranches, activeBranch } = useTenantDashboardContext();
  const { busy, error, setError, submit } = useSubmit();
  const [form, setForm] = useState({
    branchId: item?.branchId ?? activeBranch?.id ?? availableBranches[0]?.id ?? "",
    name: item?.name ?? "",
    categoryId: item?.categoryId ?? "",
    make: item?.make ?? "",
    model: item?.model ?? "",
    serialNumber: item?.serialNumber ?? "",
    departmentId: item?.departmentId ?? "",
    wardId: item?.wardId ?? "",
    roomId: item?.roomId ?? "",
    locationNote: item?.locationNote ?? "",
    criticality: (item?.criticality ?? "Normal") as BmeCriticality,
    purchaseDate: item?.purchaseDate ?? "",
    purchaseCost: item?.purchaseCost?.toString() ?? "",
    installationDate: item?.installationDate ?? "",
    supplierVendorId: item?.supplierVendorId ?? "",
    notes: item?.notes ?? "",
  });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const [locations, setLocations] = useState<BmeLocations | null>(null);

  useEffect(() => {
    if (!form.branchId) return;
    let live = true;
    biomedicalService
      .locations(form.branchId)
      .then((l) => live && setLocations(l))
      .catch(() => live && setLocations({ wards: [], rooms: [], departments: [] }));
    return () => {
      live = false;
    };
  }, [form.branchId]);

  const rooms = useMemo(
    () => (locations?.rooms ?? []).filter((r) => !form.wardId || !r.wardId || r.wardId === form.wardId),
    [locations, form.wardId],
  );

  const save = () =>
    submit(async () => {
      if (!form.branchId || !form.name.trim() || !form.categoryId) {
        setError("Branch, name and category are required.");
        return;
      }
      const body: SaveBmeEquipment = {
        branchId: form.branchId,
        name: form.name.trim(),
        categoryId: form.categoryId,
        make: form.make.trim() || null,
        model: form.model.trim() || null,
        serialNumber: form.serialNumber.trim() || null,
        departmentId: form.departmentId || null,
        wardId: form.wardId || null,
        roomId: form.roomId || null,
        locationNote: form.locationNote.trim() || null,
        criticality: form.criticality,
        purchaseDate: form.purchaseDate || null,
        purchaseCost: form.purchaseCost === "" ? null : Number(form.purchaseCost),
        installationDate: form.installationDate || null,
        supplierVendorId: form.supplierVendorId || null,
        notes: form.notes.trim() || null,
      };
      if (item) await biomedicalService.updateEquipment(item.id, body);
      else await biomedicalService.createEquipment(body);
      toast.success(item ? "Equipment updated" : "Equipment added");
      onSaved();
    });

  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => !o && onClose()}
      title={item ? `Edit ${item.assetCode}` : "Add equipment"}
      description={item ? undefined : "An asset code is given automatically. A PM plan is created when the category has a PM interval."}
      submitLabel={item ? "Save changes" : "Add equipment"}
      busy={busy}
      error={error}
      onSubmit={save}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Branch" required>
          <SelectField
            value={form.branchId}
            disabled={!!item}
            onChange={(v) => set({ branchId: v, wardId: "", roomId: "", departmentId: "" })}
            options={availableBranches.map((b) => ({ value: b.id, label: b.name }))}
          />
        </Field>
        <Field label="Category" required>
          <SelectField
            value={form.categoryId}
            onChange={(v) => set({ categoryId: v })}
            prompt="Select category"
            options={categories.map((c) => ({ value: c.id, label: c.name }))}
          />
        </Field>
        <Field label="Name" required>
          <Input value={form.name} maxLength={200} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Ventilator - ICU Bed 3" />
        </Field>
        <Field label="Criticality" required hint="Critical items raise urgent alerts when they break down.">
          <SelectField value={form.criticality} onChange={(v) => set({ criticality: v as BmeCriticality })} options={BME_CRITICALITIES} />
        </Field>
        <Field label="Make">
          <Input value={form.make} maxLength={120} onChange={(e) => set({ make: e.target.value })} />
        </Field>
        <Field label="Model">
          <Input value={form.model} maxLength={120} onChange={(e) => set({ model: e.target.value })} />
        </Field>
        <Field label="Serial number">
          <Input value={form.serialNumber} maxLength={120} onChange={(e) => set({ serialNumber: e.target.value })} />
        </Field>
        <Field label="Department">
          <SelectField
            value={form.departmentId}
            onChange={(v) => set({ departmentId: v })}
            placeholder="None"
            options={(locations?.departments ?? []).map((d) => ({ value: d.id, label: d.name }))}
          />
        </Field>
        <Field label="Ward">
          <SelectField
            value={form.wardId}
            onChange={(v) => set({ wardId: v, roomId: "" })}
            placeholder="None"
            options={(locations?.wards ?? []).map((w) => ({ value: w.id, label: w.name }))}
          />
        </Field>
        <Field label="Room / bay">
          <SelectField
            value={form.roomId}
            onChange={(v) => set({ roomId: v })}
            placeholder="None"
            options={rooms.map((r) => ({ value: r.id, label: r.name }))}
          />
        </Field>
        <Field label="Location note">
          <Input value={form.locationNote} maxLength={200} onChange={(e) => set({ locationNote: e.target.value })} placeholder="e.g. Crash cart, bed 4" />
        </Field>
        <Field label="Supplier">
          <SelectField
            value={form.supplierVendorId}
            onChange={(v) => set({ supplierVendorId: v })}
            placeholder="None"
            options={vendors.map((v) => ({ value: v.id, label: v.name }))}
          />
        </Field>
        <Field label="Purchase date">
          <Input type="date" value={form.purchaseDate} max={todayIso()} onChange={(e) => set({ purchaseDate: e.target.value })} />
        </Field>
        <Field label="Purchase cost (₹)">
          <Input type="number" min={0} step="0.01" value={form.purchaseCost} onChange={(e) => set({ purchaseCost: e.target.value })} />
        </Field>
        <Field label="Installation date">
          <Input type="date" value={form.installationDate} onChange={(e) => set({ installationDate: e.target.value })} />
        </Field>
      </div>
      <Field label="Notes">
        <Textarea rows={2} maxLength={1000} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
      </Field>
    </FormDialog>
  );
}

function CondemnDialog({ item, onClose, onDone }: { item: BmeEquipment; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const { busy, error, setError, submit } = useSubmit();
  return (
    <FormDialog
      open
      destructive
      onOpenChange={(o) => !o && onClose()}
      title={`Condemn ${item.assetCode}`}
      description="The item leaves service for good and its PM plans stop. This cannot be undone."
      submitLabel="Condemn"
      busy={busy}
      error={error}
      onSubmit={() =>
        submit(async () => {
          if (reason.trim().length < 3) {
            setError("Give a reason.");
            return;
          }
          await biomedicalService.condemnEquipment(item.id, reason.trim());
          toast.success(`${item.assetCode} condemned`);
          onDone();
        })
      }
    >
      <Field label="Reason" required>
        <Textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Beyond economical repair, BER report attached" />
      </Field>
    </FormDialog>
  );
}

export function ReportProblemDialog({
  equipment,
  onClose,
  onDone,
}: {
  equipment: Pick<BmeEquipment, "id" | "assetCode" | "name" | "criticality">;
  onClose: () => void;
  onDone: () => void;
}) {
  const [problem, setProblem] = useState("");
  const [priority, setPriority] = useState<BmeTicketPriority>(equipment.criticality === "Critical" ? "High" : "Medium");
  const [down, setDown] = useState(false);
  const { busy, error, setError, submit } = useSubmit();
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Report a problem · ${equipment.assetCode}`}
      description={equipment.name}
      submitLabel="Raise complaint"
      busy={busy}
      error={error}
      onSubmit={() =>
        submit(async () => {
          if (problem.trim().length < 5) {
            setError("Describe the problem in a few words.");
            return;
          }
          const ticket = await biomedicalService.createTicket({ equipmentId: equipment.id, problem: problem.trim(), priority, equipmentDown: down });
          toast.success(`Complaint ${ticket.ticketNumber} raised`);
          onDone();
        })
      }
    >
      <Field label="What is wrong?" required>
        <Textarea rows={3} maxLength={1000} value={problem} onChange={(e) => setProblem(e.target.value)} placeholder="e.g. Alarm keeps sounding, screen blank, not charging" />
      </Field>
      <Field label="Priority" required>
        <SelectField value={priority} onChange={(v) => setPriority(v as BmeTicketPriority)} options={BME_TICKET_PRIORITIES} />
      </Field>
      <label className="flex items-start gap-2 text-sm">
        <Checkbox className="mt-1" checked={down} onCheckedChange={(v) => setDown(v === true)} />
        <span>
          Equipment cannot be used (breakdown)
          <span className="block text-xs text-gray-500">The item is marked Breakdown and downtime is counted until the complaint is resolved.</span>
        </span>
      </label>
    </FormDialog>
  );
}

function ImportDialog({ categories, onClose, onDone }: { categories: BmeCategory[]; onClose: () => void; onDone: () => void }) {
  const { availableBranches, activeBranch } = useTenantDashboardContext();
  const assets = useBmeLoad(() => biomedicalService.importable(), []);
  const [branchId, setBranchId] = useState(activeBranch?.id ?? availableBranches[0]?.id ?? "");
  const [categoryId, setCategoryId] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const { busy, error, setError, submit } = useSubmit();
  const visible = (assets.data ?? []).filter((a: BmeProcedureAsset) => !a.branchId || a.branchId === branchId);
  const toggle = (id: string) =>
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => !o && onClose()}
      title="Import from Procedures equipment"
      description="Brings items from the Procedures register into the hospital-wide register. Warranty dates come across as warranty contracts."
      submitLabel={`Import ${picked.size || ""}`.trim()}
      busy={busy}
      error={error}
      onSubmit={() =>
        submit(async () => {
          if (!branchId || !categoryId || picked.size === 0) {
            setError("Pick a branch, a category and at least one item.");
            return;
          }
          const result = await biomedicalService.importAssets({ assetIds: [...picked], branchId, categoryId });
          const parts = [`Imported ${result.imported}`];
          if (result.alreadyImported) parts.push(`${result.alreadyImported} already in the register`);
          if (result.notFound) parts.push(`${result.notFound} not found in Procedures`);
          toast.success(parts.join(" · "));
          onDone();
        })
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Branch" required>
          <SelectField value={branchId} onChange={setBranchId} options={availableBranches.map((b) => ({ value: b.id, label: b.name }))} />
        </Field>
        <Field label="Category for these items" required>
          <SelectField value={categoryId} onChange={setCategoryId} prompt="Select category" options={categories.map((c) => ({ value: c.id, label: c.name }))} />
        </Field>
      </div>
      <div className="max-h-72 overflow-y-auto rounded-md border border-gray-200 dark:border-zinc-800">
        {assets.loading ? (
          <p className="p-4 text-sm text-gray-500">Loading…</p>
        ) : visible.length === 0 ? (
          <p className="p-4 text-sm text-gray-500">Nothing left to import for this branch.</p>
        ) : (
          visible.map((a) => (
            <label key={a.id} className="flex cursor-pointer items-center gap-3 border-b border-gray-100 px-3 py-2 text-sm last:border-0 dark:border-zinc-800">
              <Checkbox checked={picked.has(a.id)} onCheckedChange={() => toggle(a.id)} />
              <span className="flex-1">
                <span style={{ fontWeight: 600 }}>{a.name}</span>{" "}
                <span className="text-xs text-gray-500">
                  {a.code} · {a.category}
                  {a.serialNumber ? ` · SN ${a.serialNumber}` : ""}
                  {a.locationLabel ? ` · ${a.locationLabel}` : ""}
                </span>
              </span>
              <span className="text-xs text-gray-500">{a.status}</span>
            </label>
          ))
        )}
      </div>
    </FormDialog>
  );
}

function EquipmentHistoryDialog({ item, onClose }: { item: BmeEquipment; onClose: () => void }) {
  const [tab, setTab] = useState<"details" | "pm" | "calibration" | "contracts" | "complaints">("details");
  const history = useBmeLoad(
    async () => {
      const [visits, calibrations, contracts, tickets] = await Promise.all([
        biomedicalService.visits(item.id),
        biomedicalService.calibrations(item.id),
        biomedicalService.contracts({ equipmentId: item.id, limit: 100 }),
        biomedicalService.tickets({ equipmentId: item.id, status: "all", limit: 100 }),
      ]);
      return { visits, calibrations, contracts: contracts.items, tickets: tickets.items };
    },
    [item.id],
  );
  const tabs = [
    ["details", "Details"],
    ["pm", `PM visits (${history.data?.visits.length ?? 0})`],
    ["calibration", `Calibration (${history.data?.calibrations.length ?? 0})`],
    ["contracts", `Contracts (${history.data?.contracts.length ?? 0})`],
    ["complaints", `Complaints (${history.data?.tickets.length ?? 0})`],
  ] as const;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>
            {item.assetCode} · {item.name}
          </DialogTitle>
        </DialogHeader>
        <div className="flex flex-wrap gap-1 border-b border-gray-200 dark:border-zinc-800">
          {tabs.map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`border-b-2 px-3 py-1.5 text-sm ${tab === key ? "border-primary" : "border-transparent text-gray-500"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="max-h-[60vh] overflow-y-auto">
          {tab === "details" && <Details item={item} />}
          {tab !== "details" && history.loading && <p className="p-4 text-sm text-gray-500">Loading…</p>}
          {tab === "pm" && history.data && <VisitList visits={history.data.visits} />}
          {tab === "calibration" && history.data && <CalibrationList calibrations={history.data.calibrations} />}
          {tab === "contracts" && history.data && <ContractList contracts={history.data.contracts} />}
          {tab === "complaints" && history.data && <TicketList tickets={history.data.tickets} />}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Details({ item }: { item: BmeEquipment }) {
  const rows: Array<[string, string]> = [
    ["Category", item.categoryName],
    ["Status", item.status],
    ["Criticality", item.criticality],
    ["Make / model", [item.make, item.model].filter(Boolean).join(" ") || "—"],
    ["Serial number", item.serialNumber ?? "—"],
    ["Branch", item.branchName],
    ["Department", item.departmentName ?? "—"],
    ["Ward / room", [item.wardName, item.roomName].filter(Boolean).join(" · ") || "—"],
    ["Location note", item.locationNote ?? "—"],
    ["Supplier", item.supplierVendorName ?? "—"],
    ["Purchase", `${fmtDate(item.purchaseDate)} · ${fmtMoney(item.purchaseCost)}`],
    ["Installed", fmtDate(item.installationDate)],
    ["From Procedures register", item.procedureAssetId ? "Yes" : "No"],
    ["Notes", item.notes ?? "—"],
  ];
  if (item.condemnedAt) rows.push(["Condemned", `${fmtDateTime(item.condemnedAt)} · ${item.condemnReason ?? ""}`]);
  return (
    <dl className="grid gap-x-6 gap-y-2 p-1 text-sm sm:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt className="text-xs text-gray-500">{k}</dt>
          <dd className="text-gray-900 dark:text-zinc-100">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function VisitList({ visits }: { visits: BmePmVisit[] }) {
  if (visits.length === 0) return <p className="p-4 text-sm text-gray-500">No PM visits recorded.</p>;
  return (
    <ul className="divide-y divide-gray-100 text-sm dark:divide-zinc-800">
      {visits.map((v) => (
        <li key={v.id} className="py-2">
          <div className="flex flex-wrap items-center gap-2">
            <span style={{ fontWeight: 600 }}>{fmtDate(v.doneOn)}</span>
            <Pill label={v.result} />
            <span className="text-gray-500">{v.scheduleTitle}</span>
            <span className="text-gray-500">by {v.doneByName ?? v.vendorName ?? v.recordedBy}</span>
            <AttachmentLink fileId={v.reportFileId} label="Report" />
            <span className="ml-auto text-xs text-gray-500">next due {fmtDate(v.nextDueDate)}</span>
          </div>
          {v.notes && <p className="text-gray-600 dark:text-zinc-400">{v.notes}</p>}
          {v.checklistResults.some((c) => !c.ok) && (
            <p className="text-xs text-red-600">Failed: {v.checklistResults.filter((c) => !c.ok).map((c) => c.item).join(", ")}</p>
          )}
        </li>
      ))}
    </ul>
  );
}

function CalibrationList({ calibrations }: { calibrations: BmeCalibration[] }) {
  if (calibrations.length === 0) return <p className="p-4 text-sm text-gray-500">No calibration recorded.</p>;
  return (
    <ul className="divide-y divide-gray-100 text-sm dark:divide-zinc-800">
      {calibrations.map((c) => (
        <li key={c.id} className="flex flex-wrap items-center gap-2 py-2">
          <span style={{ fontWeight: 600 }}>{fmtDate(c.calibratedOn)}</span>
          <Pill label={c.result} />
          <span>valid until {fmtDate(c.validUntil)}</span>
          <span className="text-gray-500">{c.vendorName ?? c.agencyName}</span>
          {c.certificateNumber && <span className="text-xs text-gray-500">Cert {c.certificateNumber}</span>}
          <AttachmentLink fileId={c.certificateFileId} label="Certificate" />
          {c.notes && <span className="w-full text-gray-600 dark:text-zinc-400">{c.notes}</span>}
        </li>
      ))}
    </ul>
  );
}

function ContractList({ contracts }: { contracts: BmeContract[] }) {
  if (contracts.length === 0) return <p className="p-4 text-sm text-gray-500">No contracts.</p>;
  return (
    <ul className="divide-y divide-gray-100 text-sm dark:divide-zinc-800">
      {contracts.map((c) => (
        <li key={c.id} className="flex flex-wrap items-center gap-2 py-2">
          <Pill label={c.contractType} />
          <Pill label={c.state} />
          <span>
            {fmtDate(c.startDate)} – {fmtDate(c.endDate)}
          </span>
          <span className="text-gray-500">{c.vendorName ?? "—"}</span>
          <AttachmentLink fileId={c.documentFileId} label="Document" />
          <span className="ml-auto">{fmtMoney(c.contractValue)}</span>
        </li>
      ))}
    </ul>
  );
}

function TicketList({ tickets }: { tickets: BmeTicket[] }) {
  if (tickets.length === 0) return <p className="p-4 text-sm text-gray-500">No complaints.</p>;
  return (
    <ul className="divide-y divide-gray-100 text-sm dark:divide-zinc-800">
      {tickets.map((t) => (
        <li key={t.id} className="py-2">
          <div className="flex flex-wrap items-center gap-2">
            <span style={{ fontWeight: 600 }}>{t.ticketNumber}</span>
            <Pill label={t.status} />
            <Pill label={t.priority} />
            {t.equipmentDown && <Pill label="Down" tone="red" />}
            <span className="text-gray-500">{fmtDateTime(t.reportedAt)}</span>
            {t.downtimeMinutes !== null && <span className="ml-auto text-xs">Downtime {fmtMinutes(t.downtimeMinutes)}</span>}
          </div>
          <p className="text-gray-700 dark:text-zinc-300">{t.problem}</p>
          {t.actionTaken && <p className="text-xs text-gray-500">Fix: {t.actionTaken}</p>}
        </li>
      ))}
    </ul>
  );
}
