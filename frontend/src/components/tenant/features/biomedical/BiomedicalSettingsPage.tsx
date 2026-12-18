"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { biomedicalService, type BmeCategory, type BmeVendor } from "@/services/biomedical.service";
import { BiomedicalLayout } from "./BiomedicalLayout";
import { errorText, Field, FormDialog, Panel, Pill, Table, td, useBmeLoad, useSubmit } from "./shared";

export function BiomedicalSettingsPage() {
  return (
    <BiomedicalLayout title="Biomedical Settings">
      <AlertSettings />
      <Categories />
      <Vendors />
    </BiomedicalLayout>
  );
}

function AlertSettings() {
  const settings = useBmeLoad(() => biomedicalService.settings(), []);
  const [expiry, setExpiry] = useState("");
  const [pmSoon, setPmSoon] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!settings.data) return;
    setExpiry(String(settings.data.expiryAlertDays));
    setPmSoon(String(settings.data.pmDueSoonDays));
  }, [settings.data]);
  const save = async () => {
    setSaving(true);
    try {
      await biomedicalService.updateSettings({ expiryAlertDays: Number(expiry), pmDueSoonDays: Number(pmSoon) });
      toast.success("Alert settings saved");
      void settings.reload();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Panel title="Alerts">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Warn before calibration / contract expiry (days)">
          <Input type="number" min={1} max={365} className="w-40" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
        </Field>
        <Field label="PM counts as due soon within (days)">
          <Input type="number" min={1} max={90} className="w-40" value={pmSoon} onChange={(e) => setPmSoon(e.target.value)} />
        </Field>
        <Button size="sm" disabled={saving || !settings.data} onClick={() => void save()}>
          Save
        </Button>
      </div>
      <p className="mt-2 text-xs text-gray-500">A daily check at 7:15 AM tells the biomedical team about overdue PM, expiring calibration and expiring AMC/CMC.</p>
    </Panel>
  );
}

function Categories() {
  const list = useBmeLoad(() => biomedicalService.categories(true), []);
  const [editing, setEditing] = useState<BmeCategory | "new" | null>(null);
  const toggle = async (c: BmeCategory) => {
    try {
      await biomedicalService.setCategoryActive(c.id, !c.isActive);
      void list.reload();
    } catch (e) {
      toast.error(errorText(e));
    }
  };
  const rows = list.data ?? [];
  return (
    <Panel
      title="Equipment categories"
      actions={
        <Button size="sm" variant="outline" onClick={() => setEditing("new")}>
          <Plus className="mr-1 h-4 w-4" /> Add category
        </Button>
      }
    >
      <Table head={["Category", "PM every", "Calibrate every", "Equipment", "Status", ""]} isEmpty={rows.length === 0} loading={list.loading} empty="No categories.">
        {rows.map((c) => (
          <tr key={c.id}>
            <td className={td}>
              <div style={{ fontWeight: 600 }}>{c.name}</div>
              {c.description && <div className="text-xs text-gray-500">{c.description}</div>}
            </td>
            <td className={td}>{c.pmIntervalDays ? `${c.pmIntervalDays} days` : "—"}</td>
            <td className={td}>{c.calibrationIntervalDays ? `${c.calibrationIntervalDays} days` : "—"}</td>
            <td className={td}>{c.equipmentCount}</td>
            <td className={td}>
              <Pill label={c.isActive ? "Active" : "Inactive"} tone={c.isActive ? "green" : "gray"} />
            </td>
            <td className={`${td} whitespace-nowrap text-right`}>
              <Button size="sm" variant="ghost" onClick={() => setEditing(c)}>
                Edit
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void toggle(c)}>
                {c.isActive ? "Deactivate" : "Activate"}
              </Button>
            </td>
          </tr>
        ))}
      </Table>
      {editing && (
        <CategoryDialog
          category={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            void list.reload();
          }}
        />
      )}
    </Panel>
  );
}

function CategoryDialog({ category, onClose, onDone }: { category: BmeCategory | null; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(category?.name ?? "");
  const [description, setDescription] = useState(category?.description ?? "");
  const [pm, setPm] = useState(category?.pmIntervalDays?.toString() ?? "");
  const [cal, setCal] = useState(category?.calibrationIntervalDays?.toString() ?? "");
  const { busy, error, setError, submit } = useSubmit();
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={category ? "Edit category" : "Add category"}
      description="Intervals are defaults: new equipment gets a PM plan, and calibration validity is worked out from them."
      submitLabel="Save"
      busy={busy}
      error={error}
      onSubmit={() =>
        submit(async () => {
          if (name.trim().length < 2) {
            setError("Give a name.");
            return;
          }
          const body = {
            name: name.trim(),
            description: description.trim() || null,
            pmIntervalDays: pm === "" ? null : Number(pm),
            calibrationIntervalDays: cal === "" ? null : Number(cal),
          };
          if (category) await biomedicalService.updateCategory(category.id, body);
          else await biomedicalService.createCategory(body);
          toast.success("Category saved");
          onDone();
        })
      }
    >
      <Field label="Name" required>
        <Input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Description">
        <Input value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="PM every (days)" hint="Empty for no PM plan.">
          <Input type="number" min={1} max={1825} value={pm} onChange={(e) => setPm(e.target.value)} />
        </Field>
        <Field label="Calibrate every (days)" hint="Empty if not calibrated.">
          <Input type="number" min={1} max={1825} value={cal} onChange={(e) => setCal(e.target.value)} />
        </Field>
      </div>
    </FormDialog>
  );
}

function Vendors() {
  const list = useBmeLoad(() => biomedicalService.vendors(true), []);
  const [editing, setEditing] = useState<BmeVendor | "new" | null>(null);
  const toggle = async (v: BmeVendor) => {
    try {
      await biomedicalService.setVendorActive(v.id, !v.isActive);
      void list.reload();
    } catch (e) {
      toast.error(errorText(e));
    }
  };
  const rows = list.data ?? [];
  return (
    <Panel
      title="Vendors and service agencies"
      actions={
        <Button size="sm" variant="outline" onClick={() => setEditing("new")}>
          <Plus className="mr-1 h-4 w-4" /> Add vendor
        </Button>
      }
    >
      <Table head={["Vendor", "Contact", "Phone", "Email", "GSTIN", "Status", ""]} isEmpty={rows.length === 0} loading={list.loading} empty="No vendors yet.">
        {rows.map((v) => (
          <tr key={v.id}>
            <td className={td}>
              <div style={{ fontWeight: 600 }}>{v.name}</div>
              {v.notes && <div className="text-xs text-gray-500">{v.notes}</div>}
            </td>
            <td className={td}>{v.contactPerson ?? "—"}</td>
            <td className={td}>{v.phone ?? "—"}</td>
            <td className={td}>{v.email ?? "—"}</td>
            <td className={td}>{v.gstin ?? "—"}</td>
            <td className={td}>
              <Pill label={v.isActive ? "Active" : "Inactive"} tone={v.isActive ? "green" : "gray"} />
            </td>
            <td className={`${td} whitespace-nowrap text-right`}>
              <Button size="sm" variant="ghost" onClick={() => setEditing(v)}>
                Edit
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void toggle(v)}>
                {v.isActive ? "Deactivate" : "Activate"}
              </Button>
            </td>
          </tr>
        ))}
      </Table>
      {editing && (
        <VendorDialog
          vendor={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            void list.reload();
          }}
        />
      )}
    </Panel>
  );
}

function VendorDialog({ vendor, onClose, onDone }: { vendor: BmeVendor | null; onClose: () => void; onDone: () => void }) {
  const [form, setForm] = useState({
    name: vendor?.name ?? "",
    contactPerson: vendor?.contactPerson ?? "",
    phone: vendor?.phone ?? "",
    email: vendor?.email ?? "",
    address: vendor?.address ?? "",
    gstin: vendor?.gstin ?? "",
    notes: vendor?.notes ?? "",
  });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const { busy, error, setError, submit } = useSubmit();
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={vendor ? "Edit vendor" : "Add vendor"}
      submitLabel="Save"
      busy={busy}
      error={error}
      onSubmit={() =>
        submit(async () => {
          if (form.name.trim().length < 2) {
            setError("Give a name.");
            return;
          }
          const body = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim() || null])) as Partial<BmeVendor>;
          body.name = form.name.trim();
          if (vendor) await biomedicalService.updateVendor(vendor.id, body);
          else await biomedicalService.createVendor(body);
          toast.success("Vendor saved");
          onDone();
        })
      }
    >
      <Field label="Name" required>
        <Input value={form.name} maxLength={200} onChange={(e) => set({ name: e.target.value })} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Contact person">
          <Input value={form.contactPerson} maxLength={120} onChange={(e) => set({ contactPerson: e.target.value })} />
        </Field>
        <Field label="Phone">
          <Input value={form.phone} maxLength={20} onChange={(e) => set({ phone: e.target.value })} />
        </Field>
        <Field label="Email">
          <Input type="email" value={form.email} maxLength={160} onChange={(e) => set({ email: e.target.value })} />
        </Field>
        <Field label="GSTIN">
          <Input value={form.gstin} maxLength={15} onChange={(e) => set({ gstin: e.target.value.toUpperCase() })} />
        </Field>
      </div>
      <Field label="Address">
        <Textarea rows={2} maxLength={500} value={form.address} onChange={(e) => set({ address: e.target.value })} />
      </Field>
      <Field label="Notes">
        <Textarea rows={2} maxLength={1000} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
      </Field>
    </FormDialog>
  );
}
