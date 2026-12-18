"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { biomedicalService, BME_CONTRACT_TYPES, type BmeContract, type BmeContractType } from "@/services/biomedical.service";
import { AttachmentField, AttachmentLink, uploadAttachment } from "./attachments";
import { BiomedicalLayout } from "./BiomedicalLayout";
import { allPages } from "./csv";
import {
  EquipmentSelect,
  Field,
  FilterBar,
  fmtDate,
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
  useQueryParams,
  useSubmit,
} from "./shared";

const LIMIT = 25;

export function ContractsPage() {
  const params = useQueryParams();
  return params ? <ContractsList initial={params.get("state") ?? ""} /> : <BiomedicalLayout title="AMC / CMC Contracts">{null}</BiomedicalLayout>;
}

function ContractsList({ initial }: { initial: string }) {
  const branchId = useBmeBranch();
  const access = useBmeAccess();
  const [state, setState] = useState(["Active", "Expiring", "Expired", "Renewal", "Cancelled"].includes(initial) ? initial : "");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<BmeContract | "new" | null>(null);
  const [cancelling, setCancelling] = useState<BmeContract | null>(null);
  const list = useBmeLoad(() => biomedicalService.contracts({ branchId, state: state || undefined, page, limit: LIMIT }), [branchId, state, page]);
  const rows = list.data?.items ?? [];
  return (
    <BiomedicalLayout
      title="AMC / CMC Contracts"
      onReload={list.reload}
      isReloading={list.loading}
      actions={
        access.manageMaintenance ? (
          <Button size="sm" onClick={() => setEditing("new")}>
            <Plus className="mr-1 h-4 w-4" /> Add contract
          </Button>
        ) : undefined
      }
    >
      <FilterBar>
        <SelectField
          className="w-full md:w-52"
          value={state}
          onChange={(v) => {
            setState(v);
            setPage(1);
          }}
          placeholder="All contracts"
          options={[
            { value: "Active", label: "Active" },
            { value: "Expiring", label: "Expiring soon" },
            { value: "Expired", label: "Expired" },
            { value: "Renewal", label: "Needs renewal" },
            { value: "Cancelled", label: "Cancelled" },
          ]}
        />
      </FilterBar>
      {list.error && <p className="text-sm text-red-600">{list.error}</p>}
      <Table
        head={["Equipment", "Type", "Vendor", "Contract no.", "Period", "Value", "State", ""]}
        isEmpty={rows.length === 0}
        loading={list.loading}
        empty="No contracts."
      >
        {rows.map((c) => (
          <tr key={c.id}>
            <td className={td}>
              <div style={{ fontWeight: 600 }}>{c.equipmentName}</div>
              <div className="text-xs text-gray-500">{c.assetCode}</div>
            </td>
            <td className={td}>
              <Pill label={c.contractType} />
            </td>
            <td className={td}>{c.vendorName ?? "—"}</td>
            <td className={td}>
              <div>{c.contractNumber ?? "—"}</div>
              <AttachmentLink fileId={c.documentFileId} label="Document" />
            </td>
            <td className={td}>
              {fmtDate(c.startDate)} – {fmtDate(c.endDate)}
              {c.state !== "Cancelled" && (
                <div className="text-xs text-gray-500">{c.daysLeft < 0 ? `ended ${-c.daysLeft} days ago` : `${c.daysLeft} days left`}</div>
              )}
            </td>
            <td className={td}>
              {fmtMoney(c.contractValue)}
              {c.visitsPerYear !== null && <div className="text-xs text-gray-500">{c.visitsPerYear} PM visits / year</div>}
            </td>
            <td className={td}>
              <Pill label={c.state} />
              {c.cancelReason && <div className="text-xs text-gray-500">{c.cancelReason}</div>}
            </td>
            <td className={`${td} text-right`}>
              {access.manageMaintenance && c.state !== "Cancelled" && (
                <div className="flex justify-end gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setEditing(c)}>
                    Edit
                  </Button>
                  <Button size="sm" variant="ghost" className="text-red-600" onClick={() => setCancelling(c)}>
                    Cancel
                  </Button>
                </div>
              )}
            </td>
          </tr>
        ))}
      </Table>
      {list.data && <Pager page={page} limit={LIMIT} total={list.data.total} onPage={setPage} />}
      {editing && (
        <ContractDialog
          contract={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            void list.reload();
          }}
        />
      )}
      {cancelling && (
        <CancelContractDialog
          contract={cancelling}
          onClose={() => setCancelling(null)}
          onDone={() => {
            setCancelling(null);
            void list.reload();
          }}
        />
      )}
    </BiomedicalLayout>
  );
}

function ContractDialog({ contract, onClose, onDone }: { contract: BmeContract | null; onClose: () => void; onDone: () => void }) {
  const branchId = useBmeBranch();
  const equipment = useBmeLoad(async () => (contract ? [] : allPages((page, limit) => biomedicalService.equipment({ branchId, page, limit }))), [branchId, contract]);
  const vendors = useBmeLoad(() => biomedicalService.vendors(), []);
  const today = todayIso();
  const [form, setForm] = useState({
    equipmentId: contract?.equipmentId ?? "",
    contractType: contract?.contractType ?? ("AMC" as BmeContractType),
    vendorId: contract?.vendorId ?? "",
    contractNumber: contract?.contractNumber ?? "",
    startDate: contract?.startDate ?? today,
    endDate: contract?.endDate ?? "",
    contractValue: contract?.contractValue?.toString() ?? "",
    visitsPerYear: contract ? (contract.visitsPerYear?.toString() ?? "") : "4",
    terms: contract?.terms ?? "",
  });
  const [file, setFile] = useState<File | null>(null);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const { busy, error, setError, submit } = useSubmit();
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={contract ? `Edit ${contract.contractType} · ${contract.assetCode}` : "Add contract"}
      description="Warranty, AMC (labour and PM) or CMC (parts and labour). Periods of the same kind cannot overlap for one item."
      submitLabel={contract ? "Save changes" : "Add contract"}
      busy={busy}
      error={error}
      onSubmit={() =>
        submit(async () => {
          if (!form.equipmentId || !form.startDate || !form.endDate) {
            setError("Pick equipment and give start and end dates.");
            return;
          }
          if (form.contractType !== "Warranty" && !form.vendorId) {
            setError("An AMC or CMC needs a vendor.");
            return;
          }
          const documentFileId = await uploadAttachment(file);
          const body = {
            contractType: form.contractType,
            vendorId: form.vendorId || null,
            contractNumber: form.contractNumber.trim() || null,
            startDate: form.startDate,
            endDate: form.endDate,
            contractValue: form.contractValue === "" ? null : Number(form.contractValue),
            visitsPerYear: form.visitsPerYear === "" || form.contractType === "Warranty" ? null : Number(form.visitsPerYear),
            terms: form.terms.trim() || null,
            // Left out on an edit, the document on file stays.
            documentFileId: documentFileId ?? undefined,
          };
          if (contract) await biomedicalService.updateContract(contract.id, body);
          else await biomedicalService.createContract({ ...body, equipmentId: form.equipmentId });
          toast.success(contract ? "Contract updated" : "Contract added");
          onDone();
        })
      }
    >
      <Field label="Equipment" required>
        {contract ? (
          <Input value={`${contract.assetCode} · ${contract.equipmentName}`} disabled />
        ) : (
          <EquipmentSelect value={form.equipmentId} onChange={(v) => set({ equipmentId: v })} items={(equipment.data ?? []).filter((e) => e.status !== "Condemned")} />
        )}
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Type" required>
          <SelectField value={form.contractType} onChange={(v) => set({ contractType: v as BmeContractType })} options={BME_CONTRACT_TYPES} />
        </Field>
        <Field label="Vendor" required={form.contractType !== "Warranty"}>
          <SelectField
            value={form.vendorId}
            onChange={(v) => set({ vendorId: v })}
            prompt="Select vendor"
            options={(vendors.data ?? []).filter((v) => v.isActive || v.id === contract?.vendorId).map((v) => ({ value: v.id, label: v.name }))}
          />
        </Field>
        <Field label="Start date" required>
          <Input type="date" value={form.startDate} onChange={(e) => set({ startDate: e.target.value })} />
        </Field>
        <Field label="End date" required>
          <Input type="date" value={form.endDate} min={form.startDate} onChange={(e) => set({ endDate: e.target.value })} />
        </Field>
        <Field label="Contract number">
          <Input value={form.contractNumber} maxLength={80} onChange={(e) => set({ contractNumber: e.target.value })} />
        </Field>
        <Field label="Value (₹)">
          <Input type="number" min={0} step="0.01" value={form.contractValue} onChange={(e) => set({ contractValue: e.target.value })} />
        </Field>
        {form.contractType !== "Warranty" && (
          <Field label="PM visits per year">
            <Input type="number" min={0} max={52} value={form.visitsPerYear} onChange={(e) => set({ visitsPerYear: e.target.value })} />
          </Field>
        )}
      </div>
      <AttachmentField label={contract?.documentFileId ? "Replace contract document" : "Contract document"} onChange={setFile} />
      <Field label="Terms">
        <Textarea rows={2} maxLength={2000} value={form.terms} onChange={(e) => set({ terms: e.target.value })} placeholder="Response time, what is covered, exclusions" />
      </Field>
    </FormDialog>
  );
}

function CancelContractDialog({ contract, onClose, onDone }: { contract: BmeContract; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const { busy, error, setError, submit } = useSubmit();
  return (
    <FormDialog
      open
      destructive
      onOpenChange={(o) => !o && onClose()}
      title={`Cancel ${contract.contractType} · ${contract.assetCode}`}
      submitLabel="Cancel contract"
      busy={busy}
      error={error}
      onSubmit={() =>
        submit(async () => {
          if (reason.trim().length < 3) {
            setError("Give a reason.");
            return;
          }
          await biomedicalService.cancelContract(contract.id, reason.trim());
          toast.success("Contract cancelled");
          onDone();
        })
      }
    >
      <Field label="Reason" required>
        <Textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </FormDialog>
  );
}
