"use client";

import { useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import {
  biomedicalService,
  BME_TICKET_PRIORITIES,
  type BmeTicket,
  type BmeTicketPriority,
} from "@/services/biomedical.service";
import { BiomedicalLayout } from "./BiomedicalLayout";
import {
  EquipmentSelect,
  errorText,
  Field,
  FilterBar,
  fmtDateTime,
  fmtMinutes,
  FormDialog,
  SelectField,
  Pager,
  Pill,
  Table,
  td,
  useBmeAccess,
  useBmeBranch,
  useBmeLoad,
  useQueryParams,
  useSubmit,
} from "./shared";

const LIMIT = 25;

export function ComplaintsPage() {
  const params = useQueryParams();
  return params ? (
    <ComplaintsList wanted={params.get("ticket")} />
  ) : (
    <BiomedicalLayout title="Breakdown Complaints">{null}</BiomedicalLayout>
  );
}

function ComplaintsList({ wanted }: { wanted: string | null }) {
  const branchId = useBmeBranch();
  const access = useBmeAccess();
  // A link from an alert names a ticket that may already be resolved.
  const [status, setStatus] = useState(wanted ? "all" : "open");
  const [linkDismissed, setLinkDismissed] = useState(false);
  const [priority, setPriority] = useState("");
  const [mine, setMine] = useState(false);
  const [page, setPage] = useState(1);
  const [raising, setRaising] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useBmeLoad(
    () => biomedicalService.tickets({ branchId, status, priority: priority || undefined, mine: mine || undefined, page, limit: LIMIT }),
    [branchId, status, priority, mine, page],
  );

  const rows = list.data?.items ?? [];
  const linkedId = wanted && !linkDismissed ? rows.find((t) => t.ticketNumber === wanted || t.id === wanted)?.id : undefined;
  const shownId = openId ?? linkedId ?? null;
  return (
    <BiomedicalLayout
      title="Breakdown Complaints"
      onReload={list.reload}
      isReloading={list.loading}
      actions={
        access.raiseTicket ? (
          <Button size="sm" onClick={() => setRaising(true)}>
            <Plus className="mr-1 h-4 w-4" /> Report a problem
          </Button>
        ) : undefined
      }
    >
      <FilterBar>
        <SelectField
          className="w-full md:w-44"
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          options={[
            { value: "open", label: "Open (not resolved)" },
            { value: "Resolved", label: "Resolved" },
            { value: "Closed", label: "Closed" },
            { value: "Cancelled", label: "Cancelled" },
            { value: "all", label: "All" },
          ]}
        />
        <SelectField
          className="w-full md:w-40"
          value={priority}
          onChange={(v) => {
            setPriority(v);
            setPage(1);
          }}
          placeholder="Any priority"
          options={BME_TICKET_PRIORITIES}
        />
        <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-zinc-400">
          <Checkbox
            checked={mine}
            onCheckedChange={(v) => {
              setMine(v === true);
              setPage(1);
            }}
          />
          {access.manageTickets ? "Assigned to me or raised by me" : "Raised by me"}
        </label>
      </FilterBar>
      {list.error && <p className="text-sm text-red-600">{list.error}</p>}
      <Table
        head={["Ticket", "Equipment", "Problem", "Priority", "Status", "Assigned", "Age / downtime"]}
        isEmpty={rows.length === 0}
        loading={list.loading}
        empty={status === "open" ? "No open complaints." : "No complaints match."}
      >
        {rows.map((t) => (
          <tr key={t.id} className="cursor-pointer hover:bg-gray-50 dark:hover:bg-zinc-900" onClick={() => setOpenId(t.id)}>
            <td className={td}>
              <div style={{ fontWeight: 600 }}>{t.ticketNumber}</div>
              <div className="text-xs text-gray-500">{fmtDateTime(t.reportedAt)}</div>
            </td>
            <td className={td}>
              <div>{t.equipmentName}</div>
              <div className="text-xs text-gray-500">
                {t.assetCode}
                {t.wardName ? ` · ${t.wardName}` : ""} · {t.branchName}
              </div>
            </td>
            <td className={`${td} max-w-xs`}>
              <p className="line-clamp-2">{t.problem}</p>
              {t.equipmentDown && <Pill label="Equipment down" tone="red" />}
            </td>
            <td className={td}>
              <Pill label={t.priority} />
            </td>
            <td className={td}>
              <Pill label={t.status} />
            </td>
            <td className={td}>{t.assignedTo ?? t.vendorName ?? <span className="text-gray-400">—</span>}</td>
            <td className={td}>
              {t.downtimeMinutes !== null ? `Down ${fmtMinutes(t.downtimeMinutes)}` : fmtMinutes(t.ageMinutes)}
            </td>
          </tr>
        ))}
      </Table>
      {list.data && <Pager page={page} limit={LIMIT} total={list.data.total} onPage={setPage} />}
      {raising && (
        <RaiseDialog
          onClose={() => setRaising(false)}
          onDone={() => {
            setRaising(false);
            void list.reload();
          }}
        />
      )}
      {shownId && (
        <TicketDialog
          id={shownId}
          onClose={() => {
            setOpenId(null);
            setLinkDismissed(true);
          }}
          onChanged={() => void list.reload()}
        />
      )}
    </BiomedicalLayout>
  );
}

function RaiseDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const branchId = useBmeBranch();
  const [search, setSearch] = useState("");
  const equipment = useBmeLoad(() => biomedicalService.equipment({ branchId, search: search.trim() || undefined, limit: 100 }), [branchId, search]);
  const [equipmentId, setEquipmentId] = useState("");
  const [problem, setProblem] = useState("");
  const [priority, setPriority] = useState<BmeTicketPriority>("Medium");
  const [down, setDown] = useState(false);
  const { busy, error, setError, submit } = useSubmit();
  const items = (equipment.data?.items ?? []).filter((e) => e.status !== "Condemned");
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Report a problem"
      description="The biomedical team is told at once. Mark the item down if it cannot be used."
      submitLabel="Raise complaint"
      busy={busy}
      error={error}
      onSubmit={() =>
        submit(async () => {
          if (!equipmentId || problem.trim().length < 5) {
            setError("Pick the equipment and describe the problem.");
            return;
          }
          const t = await biomedicalService.createTicket({ equipmentId, problem: problem.trim(), priority, equipmentDown: down });
          toast.success(`Complaint ${t.ticketNumber} raised`);
          onDone();
        })
      }
    >
      <Field label="Find equipment">
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Code, name or serial" />
      </Field>
      <Field label="Equipment" required>
        <EquipmentSelect value={equipmentId} onChange={setEquipmentId} items={items} />
      </Field>
      <Field label="What is wrong?" required>
        <Textarea rows={3} maxLength={1000} value={problem} onChange={(e) => setProblem(e.target.value)} />
      </Field>
      <Field label="Priority" required>
        <SelectField value={priority} onChange={(v) => setPriority(v as BmeTicketPriority)} options={BME_TICKET_PRIORITIES} />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={down} onCheckedChange={(v) => setDown(v === true)} /> Equipment cannot be used (breakdown)
      </label>
    </FormDialog>
  );
}

type Step = "assign" | "start" | "resolve" | "close" | "cancel" | null;

function TicketDialog({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const access = useBmeAccess();
  const { user } = useAuth();
  const ticket = useBmeLoad(() => biomedicalService.ticket(id), [id]);
  const [step, setStep] = useState<Step>(null);
  const t = ticket.data;
  const done = () => {
    setStep(null);
    void ticket.reload();
    onChanged();
  };
  const isReporter = !!t && !!user?.id && t.reportedByUserId === user.id;
  const canCancel = !!t && (access.manageTickets ? !["Resolved", "Closed", "Cancelled"].includes(t.status) : isReporter && t.status === "Open");

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t ? `${t.ticketNumber} · ${t.equipmentName}` : "Complaint"}</DialogTitle>
        </DialogHeader>
        {!t ? (
          <div className="flex justify-center p-6">
            {ticket.error ? <p className="text-sm text-red-600">{ticket.error}</p> : <Loader2 className="h-5 w-5 animate-spin" />}
          </div>
        ) : (
          <div className="max-h-[65vh] space-y-4 overflow-y-auto text-sm">
            <div className="flex flex-wrap gap-2">
              <Pill label={t.status} />
              <Pill label={t.priority} />
              {t.equipmentDown && <Pill label="Equipment down" tone="red" />}
              <span className="text-gray-500">
                {t.assetCode} · {t.wardName ?? "No ward"} · {t.branchName}
              </span>
            </div>
            <p className="rounded-md bg-gray-50 p-3 text-gray-800 dark:bg-zinc-900 dark:text-zinc-200">{t.problem}</p>
            <dl className="grid gap-2 sm:grid-cols-2">
              <Info k="Reported" v={`${fmtDateTime(t.reportedAt)} by ${t.reportedBy}`} />
              <Info k="Assigned" v={[t.assignedTo, t.vendorName].filter(Boolean).join(" · ") || "—"} />
              <Info k="Started" v={fmtDateTime(t.startedAt)} />
              <Info k="Resolved" v={fmtDateTime(t.resolvedAt)} />
              {t.rootCause && <Info k="Root cause" v={t.rootCause} />}
              {t.actionTaken && <Info k="Action taken" v={t.actionTaken} />}
              {t.downtimeMinutes !== null && <Info k="Downtime" v={fmtMinutes(t.downtimeMinutes)} />}
              {t.cancelReason && <Info k="Cancelled because" v={t.cancelReason} />}
            </dl>

            <div className="flex flex-wrap gap-2">
              {access.manageTickets && ["Open", "Assigned", "In Progress"].includes(t.status) && (
                <Button size="sm" variant="outline" onClick={() => setStep("assign")}>
                  {t.status === "Open" ? "Assign" : "Reassign"}
                </Button>
              )}
              {access.manageTickets && ["Open", "Assigned"].includes(t.status) && (
                <Button size="sm" variant="outline" onClick={() => setStep("start")}>
                  Start work
                </Button>
              )}
              {access.manageTickets && t.status === "Resolved" && (
                <Button size="sm" variant="outline" onClick={() => setStep("start")}>
                  Reopen
                </Button>
              )}
              {access.manageTickets && ["Assigned", "In Progress"].includes(t.status) && (
                <Button size="sm" onClick={() => setStep("resolve")}>
                  Resolve
                </Button>
              )}
              {access.manageTickets && t.status === "Resolved" && (
                <Button size="sm" onClick={() => setStep("close")}>
                  Close
                </Button>
              )}
              {canCancel && (
                <Button size="sm" variant="ghost" className="text-red-600" onClick={() => setStep("cancel")}>
                  Cancel complaint
                </Button>
              )}
            </div>

            <div>
              <h3 className="mb-2 text-xs uppercase tracking-wide text-gray-500" style={{ fontWeight: 600 }}>
                History
              </h3>
              <ol className="space-y-2 border-l border-gray-200 pl-4 dark:border-zinc-800">
                {(t.history ?? []).map((e, i) => (
                  <li key={i}>
                    <div className="flex flex-wrap items-center gap-2">
                      <Pill label={e.toStatus} />
                      <span className="text-xs text-gray-500">
                        {fmtDateTime(e.at)} · {e.by}
                      </span>
                    </div>
                    {e.note && <p className="text-gray-600 dark:text-zinc-400">{e.note}</p>}
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}
        {t && step && <StepDialog ticket={t} step={step} onClose={() => setStep(null)} onDone={done} />}
      </DialogContent>
    </Dialog>
  );
}

function Info({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt className="text-xs text-gray-500">{k}</dt>
      <dd className="text-gray-900 dark:text-zinc-100">{v}</dd>
    </div>
  );
}

function StepDialog({ ticket, step, onClose, onDone }: { ticket: BmeTicket; step: Exclude<Step, null>; onClose: () => void; onDone: () => void }) {
  const assignees = useBmeLoad(() => (step === "assign" ? biomedicalService.assignees() : Promise.resolve([])), [step]);
  const vendors = useBmeLoad(() => (step === "assign" ? biomedicalService.vendors() : Promise.resolve([])), [step]);
  const [assignedToUserId, setAssignee] = useState(ticket.assignedToUserId ?? "");
  const [vendorId, setVendorId] = useState(ticket.vendorId ?? "");
  const [note, setNote] = useState("");
  const [actionTaken, setActionTaken] = useState("");
  const [rootCause, setRootCause] = useState("");
  const { busy, error, setError, submit } = useSubmit();
  const titles: Record<Exclude<Step, null>, string> = {
    assign: "Assign complaint",
    start: ticket.status === "Resolved" ? "Reopen complaint" : "Start work",
    resolve: "Resolve complaint",
    close: "Close complaint",
    cancel: "Cancel complaint",
  };
  const run = () =>
    submit(async () => {
      try {
        if (step === "assign") {
          if (!assignedToUserId && !vendorId) {
            setError("Pick an engineer or a vendor.");
            return;
          }
          await biomedicalService.assignTicket(ticket.id, { assignedToUserId: assignedToUserId || null, vendorId: vendorId || null, note: note.trim() || null });
        } else if (step === "start") {
          await biomedicalService.startTicket(ticket.id, note.trim());
        } else if (step === "resolve") {
          if (actionTaken.trim().length < 3) {
            setError("Say what was done.");
            return;
          }
          await biomedicalService.resolveTicket(ticket.id, { actionTaken: actionTaken.trim(), rootCause: rootCause.trim() || null });
        } else if (step === "close") {
          await biomedicalService.closeTicket(ticket.id, note.trim());
        } else {
          if (note.trim().length < 3) {
            setError("Give a reason.");
            return;
          }
          await biomedicalService.cancelTicket(ticket.id, note.trim());
        }
        toast.success(`${ticket.ticketNumber} updated`);
        onDone();
      } catch (e) {
        setError(errorText(e));
      }
    });
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={titles[step]}
      description={step === "resolve" && ticket.equipmentDown ? "The equipment goes back In Service and downtime is counted." : undefined}
      submitLabel={titles[step]}
      busy={busy}
      error={error}
      onSubmit={run}
      destructive={step === "cancel"}
    >
      {step === "assign" && (
        <>
          <Field label="Engineer">
            <SelectField
              value={assignedToUserId}
              onChange={setAssignee}
              placeholder="None"
              options={(assignees.data ?? []).map((a) => ({ value: a.id, label: a.name }))}
            />
          </Field>
          <Field label="Vendor">
            <SelectField value={vendorId} onChange={setVendorId} placeholder="None" options={(vendors.data ?? []).map((v) => ({ value: v.id, label: v.name }))} />
          </Field>
        </>
      )}
      {step === "resolve" && (
        <>
          <Field label="Action taken" required>
            <Textarea rows={3} maxLength={1000} value={actionTaken} onChange={(e) => setActionTaken(e.target.value)} />
          </Field>
          <Field label="Root cause">
            <Input maxLength={1000} value={rootCause} onChange={(e) => setRootCause(e.target.value)} />
          </Field>
        </>
      )}
      {step !== "resolve" && (
        <Field label={step === "cancel" ? "Reason" : "Note"} required={step === "cancel"}>
          <Textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      )}
    </FormDialog>
  );
}
