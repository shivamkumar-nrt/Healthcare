"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  biomedicalService,
  type BmeCalibrationStatus,
  type BmePmSchedule,
  type BmeResult,
  type BmeVendor,
} from "@/services/biomedical.service";
import { AttachmentField, uploadAttachment } from "./attachments";
import { BiomedicalLayout } from "./BiomedicalLayout";
import {
  EquipmentSelect,
  Field,
  FilterBar,
  fmtDate,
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
  useQueryParams,
  useSubmit,
} from "./shared";

const LIMIT = 25;
const DEFAULT_CHECKLIST = "Visual inspection and cleaning\nElectrical safety test\nAlarm check\nBattery backup check\nFunction test against spec";

export function MaintenancePage() {
  const params = useQueryParams();
  return params ? <MaintenanceTabs params={params} /> : <BiomedicalLayout title="PM & Calibration">{null}</BiomedicalLayout>;
}

function MaintenanceTabs({ params }: { params: URLSearchParams }) {
  const [tab, setTab] = useState<"pm" | "calibration">(params.get("tab") === "calibration" ? "calibration" : "pm");
  return (
    <BiomedicalLayout title="PM & Calibration">
      <div className="inline-flex rounded-md border border-gray-200 p-0.5 dark:border-zinc-800">
        {(
          [
            ["pm", "Preventive maintenance"],
            ["calibration", "Calibration"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`rounded px-3 py-1.5 text-sm ${tab === key ? "bg-gray-900 text-white dark:bg-white dark:text-gray-900" : "text-gray-600 dark:text-zinc-400"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "pm" ? <PmTab initialDue={params.get("due") ?? ""} /> : <CalibrationTab initialState={params.get("state") ?? ""} />}
    </BiomedicalLayout>
  );
}

function PmTab({ initialDue }: { initialDue: string }) {
  const branchId = useBmeBranch();
  const access = useBmeAccess();
  const [due, setDue] = useState(initialDue === "Overdue" || initialDue === "Due" ? initialDue : "All");
  const [page, setPage] = useState(1);
  const [recording, setRecording] = useState<BmePmSchedule | null>(null);
  const [planning, setPlanning] = useState<BmePmSchedule | "new" | null>(null);
  const vendors = useBmeLoad(() => biomedicalService.vendors(), []);
  const list = useBmeLoad(() => biomedicalService.pm({ branchId, due, page, limit: LIMIT }), [branchId, due, page]);
  const rows = list.data?.items ?? [];
  return (
    <>
      <FilterBar>
        <SelectField
          className="w-full md:w-48"
          value={due}
          onChange={(v) => {
            setDue(v);
            setPage(1);
          }}
          options={[
            { value: "All", label: "All active plans" },
            { value: "Overdue", label: "Overdue" },
            { value: "Due", label: "Overdue and due soon" },
          ]}
        />
        {access.manageMaintenance && (
          <Button size="sm" className="ml-auto" onClick={() => setPlanning("new")}>
            <Plus className="mr-1 h-4 w-4" /> New PM plan
          </Button>
        )}
      </FilterBar>
      {list.error && <p className="text-sm text-red-600">{list.error}</p>}
      <Table
        head={["Equipment", "Plan", "Every", "Last done", "Next due", "State", ""]}
        isEmpty={rows.length === 0}
        loading={list.loading}
        empty={due === "All" ? "No PM plans yet." : "Nothing due. Good."}
      >
        {rows.map((p) => (
          <tr key={p.id}>
            <td className={td}>
              <div style={{ fontWeight: 600 }}>{p.equipmentName}</div>
              <div className="text-xs text-gray-500">
                {p.assetCode}
                {p.wardName ? ` · ${p.wardName}` : ""} · {p.criticality}
              </div>
            </td>
            <td className={td}>
              {p.title}
              {!p.isActive && <span className="ml-1 text-xs text-gray-400">(paused)</span>}
            </td>
            <td className={td}>{p.intervalDays} days</td>
            <td className={td}>{fmtDate(p.lastDoneDate)}</td>
            <td className={td}>
              {fmtDate(p.nextDueDate)}
              <div className="text-xs text-gray-500">
                {p.daysToDue < 0 ? `${-p.daysToDue} days late` : p.daysToDue === 0 ? "today" : `in ${p.daysToDue} days`}
              </div>
            </td>
            <td className={td}>
              <Pill label={p.dueState} />
            </td>
            <td className={`${td} whitespace-nowrap text-right`}>
              {access.manageMaintenance && (
                <>
                  <Button size="sm" variant="outline" disabled={!p.isActive} onClick={() => setRecording(p)}>
                    Record visit
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setPlanning(p)}>
                    Edit
                  </Button>
                </>
              )}
            </td>
          </tr>
        ))}
      </Table>
      {list.data && <Pager page={page} limit={LIMIT} total={list.data.total} onPage={setPage} />}
      {recording && (
        <RecordVisitDialog
          plan={recording}
          vendors={vendors.data ?? []}
          onClose={() => setRecording(null)}
          onDone={() => {
            setRecording(null);
            void list.reload();
          }}
        />
      )}
      {planning && (
        <PlanDialog
          plan={planning === "new" ? null : planning}
          onClose={() => setPlanning(null)}
          onDone={() => {
            setPlanning(null);
            void list.reload();
          }}
        />
      )}
    </>
  );
}

function RecordVisitDialog({
  plan,
  vendors,
  onClose,
  onDone,
}: {
  plan: BmePmSchedule;
  vendors: BmeVendor[];
  onClose: () => void;
  onDone: () => void;
}) {
  const today = todayIso();
  const [doneOn, setDoneOn] = useState(today);
  const [doneByName, setDoneByName] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [checks, setChecks] = useState(plan.checklist.map((item) => ({ item, ok: true, remark: "" })));
  const [notes, setNotes] = useState("");
  const [nextDueDate, setNextDueDate] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const failed = checks.some((c) => !c.ok);
  const result: BmeResult = failed ? "Fail" : "Pass";
  const { busy, error, setError, submit } = useSubmit();
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => !o && onClose()}
      title={`Record PM visit · ${plan.assetCode}`}
      description={`${plan.equipmentName} · ${plan.title}. The next due date moves forward by ${plan.intervalDays} days from the visit unless you set it.`}
      submitLabel={`Save (${result})`}
      busy={busy}
      error={error}
      onSubmit={() =>
        submit(async () => {
          if (failed && notes.trim().length < 3) {
            setError("A failed visit needs a note on what failed and what happens next.");
            return;
          }
          await biomedicalService.recordVisit(plan.id, {
            doneOn,
            doneByName: doneByName.trim() || null,
            vendorId: vendorId || null,
            result,
            checklistResults: checks.map((c) => ({ item: c.item, ok: c.ok, remark: c.remark.trim() || null })),
            notes: notes.trim() || null,
            nextDueDate: nextDueDate || undefined,
            reportFileId: await uploadAttachment(file),
          });
          toast.success("PM visit recorded");
          onDone();
        })
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Done on" required>
          <Input type="date" value={doneOn} max={today} onChange={(e) => setDoneOn(e.target.value)} />
        </Field>
        <Field label="Done by">
          <Input value={doneByName} maxLength={120} onChange={(e) => setDoneByName(e.target.value)} placeholder="Engineer name" />
        </Field>
        <Field label="Vendor">
          <SelectField value={vendorId} onChange={setVendorId} placeholder="In-house" options={vendors.map((v) => ({ value: v.id, label: v.name }))} />
        </Field>
      </div>
      {checks.length > 0 && (
        <div className="rounded-md border border-gray-200 dark:border-zinc-800">
          {checks.map((c, i) => (
            <div key={c.item} className="flex flex-wrap items-center gap-2 border-b border-gray-100 px-3 py-2 text-sm last:border-0 dark:border-zinc-800">
              <label className="flex flex-1 items-center gap-2">
                <Checkbox
                  checked={c.ok}
                  onCheckedChange={(v) => setChecks((list) => list.map((x, j) => (j === i ? { ...x, ok: v === true } : x)))}
                />
                {c.item}
              </label>
              <Input
                className="h-8 w-56"
                placeholder="Remark"
                value={c.remark}
                maxLength={200}
                onChange={(e) => setChecks((list) => list.map((x, j) => (j === i ? { ...x, remark: e.target.value } : x)))}
              />
            </div>
          ))}
        </div>
      )}
      <Field label={failed ? "Notes (required for a failed visit)" : "Notes"} required={failed}>
        <Textarea rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <AttachmentField label="Service report" onChange={setFile} />
      <Field label="Next due date" hint="Leave empty to use the plan interval.">
        <Input type="date" value={nextDueDate} min={doneOn} onChange={(e) => setNextDueDate(e.target.value)} />
      </Field>
    </FormDialog>
  );
}

function PlanDialog({ plan, onClose, onDone }: { plan: BmePmSchedule | null; onClose: () => void; onDone: () => void }) {
  const branchId = useBmeBranch();
  const equipment = useBmeLoad(() => biomedicalService.equipment({ branchId, limit: 100 }), [branchId]);
  const [equipmentId, setEquipmentId] = useState(plan?.equipmentId ?? "");
  const [title, setTitle] = useState(plan?.title ?? "");
  const [intervalDays, setIntervalDays] = useState(String(plan?.intervalDays ?? 180));
  const [checklist, setChecklist] = useState(plan ? plan.checklist.join("\n") : DEFAULT_CHECKLIST);
  const [nextDueDate, setNextDueDate] = useState(plan?.nextDueDate ?? todayIso());
  const [isActive, setIsActive] = useState(plan?.isActive ?? true);
  const { busy, error, setError, submit } = useSubmit();
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={plan ? `Edit PM plan · ${plan.assetCode}` : "New PM plan"}
      submitLabel={plan ? "Save" : "Create plan"}
      busy={busy}
      error={error}
      onSubmit={() =>
        submit(async () => {
          const days = Number(intervalDays);
          if ((!plan && !equipmentId) || title.trim().length < 3 || !Number.isInteger(days) || days < 1) {
            setError("Pick equipment, give a title and a whole number of days.");
            return;
          }
          const items = checklist
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean);
          if (plan) await biomedicalService.updatePm(plan.id, { title: title.trim(), intervalDays: days, checklist: items, nextDueDate, isActive });
          else await biomedicalService.createPm({ equipmentId, title: title.trim(), intervalDays: days, checklist: items, nextDueDate });
          toast.success(plan ? "PM plan updated" : "PM plan created");
          onDone();
        })
      }
    >
      {!plan && (
        <Field label="Equipment" required>
          <EquipmentSelect
            value={equipmentId}
            onChange={setEquipmentId}
            items={(equipment.data?.items ?? []).filter((e) => e.status !== "Condemned")}
          />
        </Field>
      )}
      <Field label="Title" required>
        <Input value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Quarterly ventilator PM" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Every (days)" required>
          <Input type="number" min={1} max={1825} value={intervalDays} onChange={(e) => setIntervalDays(e.target.value)} />
        </Field>
        <Field label="Next due" required>
          <Input type="date" value={nextDueDate} onChange={(e) => setNextDueDate(e.target.value)} />
        </Field>
      </div>
      <Field label="Checklist" hint="One check per line.">
        <Textarea rows={5} value={checklist} onChange={(e) => setChecklist(e.target.value)} />
      </Field>
      {plan && (
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={isActive} onCheckedChange={(v) => setIsActive(v === true)} /> Plan is active
        </label>
      )}
    </FormDialog>
  );
}

function CalibrationTab({ initialState }: { initialState: string }) {
  const branchId = useBmeBranch();
  const access = useBmeAccess();
  const [state, setState] = useState(["Expired", "Expiring", "Valid", "Never", "Attention"].includes(initialState) ? initialState : "");
  const [page, setPage] = useState(1);
  const [recording, setRecording] = useState<BmeCalibrationStatus | null>(null);
  const vendors = useBmeLoad(() => biomedicalService.vendors(), []);
  const list = useBmeLoad(
    () => biomedicalService.calibrationStatus({ branchId, state: state || undefined, page, limit: LIMIT }),
    [branchId, state, page],
  );
  const rows = list.data?.items ?? [];
  return (
    <>
      <FilterBar>
        <SelectField
          className="w-full md:w-56"
          value={state}
          onChange={(v) => {
            setState(v);
            setPage(1);
          }}
          placeholder="All items needing calibration"
          options={[
            { value: "Attention", label: "Needs attention (expired, expiring, never)" },
            { value: "Expired", label: "Expired or failed" },
            { value: "Expiring", label: "Expiring soon" },
            { value: "Never", label: "Never calibrated" },
            { value: "Valid", label: "Valid" },
          ]}
        />
      </FilterBar>
      {list.error && <p className="text-sm text-red-600">{list.error}</p>}
      <Table
        head={["Equipment", "Category", "Last calibrated", "Valid until", "Certificate", "State", ""]}
        isEmpty={rows.length === 0}
        loading={list.loading}
        empty="Nothing here."
      >
        {rows.map((c) => (
          <tr key={c.equipmentId}>
            <td className={td}>
              <div style={{ fontWeight: 600 }}>{c.equipmentName}</div>
              <div className="text-xs text-gray-500">
                {c.assetCode}
                {c.wardName ? ` · ${c.wardName}` : ""} · {c.criticality}
              </div>
            </td>
            <td className={td}>{c.categoryName}</td>
            <td className={td}>
              {fmtDate(c.lastCalibratedOn)}
              {c.lastResult && (
                <span className="ml-1">
                  <Pill label={c.lastResult} />
                </span>
              )}
            </td>
            <td className={td}>
              {fmtDate(c.validUntil)}
              {c.daysLeft !== null && (
                <div className="text-xs text-gray-500">{c.daysLeft < 0 ? `${-c.daysLeft} days ago` : `${c.daysLeft} days left`}</div>
              )}
            </td>
            <td className={td}>{c.certificateNumber ?? "—"}</td>
            <td className={td}>
              <Pill label={c.state} />
            </td>
            <td className={`${td} text-right`}>
              {access.manageMaintenance && (
                <Button size="sm" variant="outline" onClick={() => setRecording(c)}>
                  Record calibration
                </Button>
              )}
            </td>
          </tr>
        ))}
      </Table>
      {list.data && <Pager page={page} limit={LIMIT} total={list.data.total} onPage={setPage} />}
      {recording && (
        <CalibrationDialog
          item={recording}
          vendors={vendors.data ?? []}
          onClose={() => setRecording(null)}
          onDone={() => {
            setRecording(null);
            void list.reload();
          }}
        />
      )}
    </>
  );
}

function CalibrationDialog({
  item,
  vendors,
  onClose,
  onDone,
}: {
  item: BmeCalibrationStatus;
  vendors: BmeVendor[];
  onClose: () => void;
  onDone: () => void;
}) {
  const today = todayIso();
  const [calibratedOn, setCalibratedOn] = useState(today);
  const [validUntil, setValidUntil] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [agencyName, setAgencyName] = useState("");
  const [certificateNumber, setCertificateNumber] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<BmeResult>("Pass");
  const [notes, setNotes] = useState("");
  const { busy, error, setError, submit } = useSubmit();
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Record calibration · ${item.assetCode}`}
      description={`${item.equipmentName}. "Valid until" defaults from the category's calibration interval.`}
      submitLabel="Save certificate"
      busy={busy}
      error={error}
      onSubmit={() =>
        submit(async () => {
          if (!vendorId && agencyName.trim().length < 2) {
            setError("Pick the vendor or type the calibrating agency.");
            return;
          }
          await biomedicalService.recordCalibration({
            equipmentId: item.equipmentId,
            calibratedOn,
            validUntil: validUntil || undefined,
            vendorId: vendorId || null,
            agencyName: agencyName.trim() || null,
            certificateNumber: certificateNumber.trim() || null,
            result,
            notes: notes.trim() || null,
            certificateFileId: await uploadAttachment(file),
          });
          toast.success("Calibration recorded");
          onDone();
        })
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Calibrated on" required>
          <Input type="date" value={calibratedOn} max={today} onChange={(e) => setCalibratedOn(e.target.value)} />
        </Field>
        <Field label="Valid until">
          <Input type="date" value={validUntil} min={calibratedOn} onChange={(e) => setValidUntil(e.target.value)} />
        </Field>
        <Field label="Vendor">
          <SelectField value={vendorId} onChange={setVendorId} placeholder="Other agency" options={vendors.map((v) => ({ value: v.id, label: v.name }))} />
        </Field>
        <Field label="Agency (if not a vendor)">
          <Input value={agencyName} maxLength={200} disabled={!!vendorId} onChange={(e) => setAgencyName(e.target.value)} />
        </Field>
        <Field label="Certificate number">
          <Input value={certificateNumber} maxLength={80} onChange={(e) => setCertificateNumber(e.target.value)} />
        </Field>
        <Field label="Result" required>
          <SelectField value={result} onChange={(v) => setResult(v as BmeResult)} options={["Pass", "Fail"]} />
        </Field>
      </div>
      <AttachmentField label="Certificate file" onChange={setFile} />
      <Field label="Notes">
        <Textarea rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
    </FormDialog>
  );
}
