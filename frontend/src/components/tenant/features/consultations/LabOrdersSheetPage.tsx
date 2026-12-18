"use client";

/* eslint-disable @typescript-eslint/no-explicit-any, react/no-unescaped-entities */
// @ts-nocheck
import { useState } from "react";
import {
  ArrowLeft,
  Plus,
  Trash2,
  Save,
  Printer,
  FlaskConical,
  Search,
  Stethoscope,
  Hash,
  Calendar,
  MapPin,
  Clock,
  Copy,
  GripVertical,
  AlertCircle,
  CheckCircle,
  XCircle,
  Upload,
  FileText,
  ExternalLink,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useParams } from "next/navigation";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useOpdConsultationRecord } from "@/components/tenant/features/consultations/consultation-records";
import { appointmentsService } from "@/services/appointments.service";
import { openInlinePdf } from "@/lib/document-pdf";
import { displayRef, joinRefs } from "@/lib/display-ref";

// ── Types ──
interface Vitals { bp: string; pulse: number; temp: number; spo2: number; weight: number; height: number; }
interface Consultation {
  id: string; tokenNo: string; patientId: string; patientName: string; patientAge: number; patientGender: string;
  doctorId: string; doctorName: string; department: string; branch: string; type: string; mode: string; status: string;
  date: string; startTime: string | null; endTime: string | null; duration: string | null; chiefComplaint: string;
  vitals: Vitals | null; diagnosis: string[]; prescriptions: number; labOrders: number; followUp: string | null;
  notes: string; fee: number; paymentStatus: string; appointmentId: string | null;
}

interface LabOrderItem {
  id: string;
  testName: string;
  testCode: string;
  category: string;
  specimen: string;
  priority: string;
  lab: string;
  status: string;
  clinicalNotes: string;
  result: string;
  fasting: boolean;
}

const emptyLabOrder = (): LabOrderItem => ({
  id: `lab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  testName: "",
  testCode: "",
  category: "Pathology",
  specimen: "Blood",
  priority: "Routine",
  lab: "",
  status: "Ordered",
  clinicalNotes: "",
  result: "",
  fasting: false,
});

// ── Seed data ──
const seedLabOrders: Record<string, LabOrderItem[]> = {
  "CON-001": [
    { id: "lab-1", testName: "Lipid Profile", testCode: "LP-001", category: "Biochemistry", specimen: "Blood", priority: "Routine", lab: "MedPath Labs", status: "Completed", clinicalNotes: "Fasting sample required", result: "Total Cholesterol: 198, LDL: 122, HDL: 48, Triglycerides: 156", fasting: true },
  ],
  "CON-005": [
    { id: "lab-1", testName: "Troponin I", testCode: "TRP-001", category: "Biochemistry", specimen: "Blood", priority: "Urgent", lab: "In-house Lab", status: "Completed", clinicalNotes: "Suspected ACS", result: "0.08 ng/mL (Elevated)", fasting: false },
    { id: "lab-2", testName: "Complete Blood Count", testCode: "CBC-001", category: "Hematology", specimen: "Blood", priority: "Urgent", lab: "In-house Lab", status: "Completed", clinicalNotes: "", result: "WBC: 11.2, Hb: 13.8, Platelets: 245", fasting: false },
    { id: "lab-3", testName: "ECG - 12 Lead", testCode: "ECG-001", category: "Cardiology", specimen: "N/A", priority: "Urgent", lab: "In-house Lab", status: "Completed", clinicalNotes: "Chest pain presentation", result: "ST depression in leads V3-V5", fasting: false },
  ],
  "CON-006": [
    { id: "lab-1", testName: "Thyroid Function Test (TSH, T3, T4)", testCode: "TFT-001", category: "Endocrinology", specimen: "Blood", priority: "Routine", lab: "SRL Diagnostics", status: "Pending", clinicalNotes: "Weight gain and fatigue", result: "", fasting: false },
  ],
  "CON-010": [
    { id: "lab-1", testName: "Anomaly Scan (20-week)", testCode: "USG-020", category: "Radiology", specimen: "Ultrasound", priority: "Routine", lab: "Apollo Radiology", status: "Completed", clinicalNotes: "20-week routine scan", result: "Normal fetal anatomy, BPD/FL on track", fasting: false },
    { id: "lab-2", testName: "Glucose Tolerance Test (GTT)", testCode: "GTT-001", category: "Biochemistry", specimen: "Blood", priority: "Routine", lab: "MedPath Labs", status: "Pending", clinicalNotes: "GDM screening", result: "", fasting: true },
  ],
  "CON-011": [
    { id: "lab-1", testName: "2D Echocardiogram", testCode: "ECHO-001", category: "Cardiology", specimen: "N/A", priority: "Routine", lab: "Apollo Diagnostics", status: "Completed", clinicalNotes: "Post-PCI follow-up", result: "EF 58%, no wall motion abnormality", fasting: false },
    { id: "lab-2", testName: "Lipid Profile", testCode: "LP-001", category: "Biochemistry", specimen: "Blood", priority: "Routine", lab: "MedPath Labs", status: "Completed", clinicalNotes: "On statin therapy", result: "Total Cholesterol: 172, LDL: 88, HDL: 52", fasting: true },
  ],
};

const categories = ["Pathology", "Biochemistry", "Hematology", "Microbiology", "Radiology", "Cardiology", "Endocrinology", "Immunology"];
const specimenTypes = ["Blood", "Urine", "Stool", "Sputum", "Swab", "CSF", "Tissue", "Ultrasound", "N/A"];
const priorityOptions = ["Routine", "Urgent", "STAT"];
const labOptions = ["In-house Lab", "MedPath Labs", "SRL Diagnostics", "Apollo Diagnostics", "Apollo Radiology", "Thyrocare", "Metropolis"];
const statusOptions = ["Ordered", "Sample Collected", "Processing", "Completed", "Cancelled", "Pending"];

const statusStyle: Record<string, { bg: string; text: string }> = {
  "Ordered": { bg: "bg-blue-100 dark:bg-blue-900/20", text: "text-blue-700 dark:text-blue-400" },
  "Sample Collected": { bg: "bg-indigo-100 dark:bg-indigo-900/20", text: "text-indigo-700 dark:text-indigo-400" },
  "Processing": { bg: "bg-amber-100 dark:bg-amber-900/20", text: "text-amber-700 dark:text-amber-400" },
  "Completed": { bg: "bg-green-100 dark:bg-green-900/20", text: "text-green-700 dark:text-green-400" },
  "Cancelled": { bg: "bg-red-100 dark:bg-red-900/20", text: "text-red-700 dark:text-red-400" },
  "Pending": { bg: "bg-amber-100 dark:bg-amber-900/20", text: "text-amber-700 dark:text-amber-400" },
};

export function LabOrdersSheetPage() {
  const { id } = useParams();
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const consultationId = Array.isArray(id) ? (id[0] ?? "") : (id ?? "");

  const { consultation, isLoading } = useOpdConsultationRecord(consultationId);

  const [orders, setOrders] = useState<LabOrderItem[]>(() => [emptyLabOrder()]);
  const [additionalNotes, setAdditionalNotes] = useState("");

  if (isLoading) {
    return null;
  }

  if (!consultation) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <FlaskConical className="w-12 h-12 text-gray-200 dark:text-zinc-700 mx-auto mb-3" />
          <h2 className="text-xl text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>Consultation Not Found</h2>
          <p className="text-sm text-gray-600 dark:text-zinc-400 mb-4">The consultation record doesn't exist.</p>
          <Button onClick={() => navigateTo("/opd/consultations")}><ArrowLeft className="w-4 h-4 mr-1.5" />Back</Button>
        </div>
      </div>
    );
  }

  const c = consultation;
  const initials = c.patientName.split(" ").map((n) => n[0]).join("").slice(0, 2);

  const addOrder = () => setOrders((p) => [...p, emptyLabOrder()]);
  const removeOrder = (oid: string) => setOrders((p) => p.filter((o) => o.id !== oid));
  const updateOrder = (oid: string, field: keyof LabOrderItem, value: any) =>
    setOrders((p) => p.map((o) => (o.id === oid ? { ...o, [field]: value } : o)));
  const duplicateOrder = (oid: string) => {
    const src = orders.find((o) => o.id === oid);
    if (src) setOrders((p) => [...p, { ...src, id: `lab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, status: "Ordered", result: "" }]);
  };

  const handleSave = () => {
    const valid = orders.filter((o) => o.testName.trim());
    if (valid.length === 0) { toast.error("Add at least one lab test"); return; }
    toast.success(`${valid.length} lab order(s) saved`);
  };

  const completedCount = orders.filter((o) => o.status === "Completed").length;
  const pendingCount = orders.filter((o) => o.status !== "Completed" && o.status !== "Cancelled").length;

  return (
    <>
      <PageHeader
        title="Lab Orders Sheet"
        breadcrumbs={[
          { label: "OPD", onClick: () => navigateTo("/opd/dashboard") },
          { label: c.displayId, onClick: () => navigateTo(`/opd/consultations/${consultationId}/view`) },
          { label: "Lab Orders" },
        ]}
        actions={[
          { label: "Save", icon: Save, onClick: handleSave, variant: "primary" as const },
          {
            label: "Print",
            icon: Printer,
            onClick: () =>
              openInlinePdf(
                appointmentsService.getAppointmentLabOrdersPdfUrl(
                  consultationId,
                ),
              ),
            variant: "outline" as const,
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-6 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="grid md:grid-cols-[280px_1fr] gap-4">
          {/* ── LEFT: Patient & Info ── */}
          <div className="space-y-4">
            {/* Patient Card */}
            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 p-4">
              <div className="flex items-center gap-3 mb-3">
                <Avatar className="h-10 w-10">
                  <AvatarFallback className="text-white text-xs" style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}>{initials}</AvatarFallback>
                </Avatar>
                <div>
                  <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{c.patientName}</p>
                  <p className="text-xs text-gray-500 dark:text-zinc-400">{joinRefs([displayRef(c.patientCode, c.patientId), `${c.patientAge}y / ${c.patientGender.charAt(0)}`])}</p>
                </div>
              </div>
              <div className="space-y-2 text-xs">
                <InfoRow icon={Hash} label="Consultation" value={c.displayId} />
                <InfoRow icon={Calendar} label="Date" value={new Date(c.date).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })} />
                <InfoRow icon={Stethoscope} label="Doctor" value={c.doctorName} />
                <InfoRow icon={MapPin} label="Branch" value={c.branch} />
              </div>
            </div>

            {/* Diagnosis */}
            {c.diagnosis.length > 0 && (
              <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 p-4">
                <h4 className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-2" style={{ fontWeight: 600 }}>Diagnosis</h4>
                <div className="space-y-1.5">
                  {c.diagnosis.map((d, i) => (
                    <div key={i} className="flex items-start gap-2">
                      <span className="w-4 h-4 rounded-full bg-purple-100 dark:bg-purple-900/20 flex items-center justify-center text-[0.5625rem] text-purple-700 dark:text-purple-400 shrink-0 mt-0.5" style={{ fontWeight: 600 }}>{i + 1}</span>
                      <span className="text-xs text-gray-700 dark:text-zinc-300">{d}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Stats */}
            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 p-4">
              <h4 className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-3" style={{ fontWeight: 600 }}>Order Summary</h4>
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-gray-500 dark:text-zinc-400">Total Orders</span>
                  <Badge variant="outline" className="text-[0.625rem] px-1.5">{orders.filter((o) => o.testName.trim()).length}</Badge>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-gray-500 dark:text-zinc-400 flex items-center gap-1.5"><CheckCircle className="w-3 h-3 text-green-500" />Completed</span>
                  <span className="text-green-600 dark:text-green-400" style={{ fontWeight: 600 }}>{completedCount}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-gray-500 dark:text-zinc-400 flex items-center gap-1.5"><Clock className="w-3 h-3 text-amber-500" />Pending</span>
                  <span className="text-amber-600 dark:text-amber-400" style={{ fontWeight: 600 }}>{pendingCount}</span>
                </div>
              </div>
            </div>

            {/* Fasting Alert */}
            {orders.some((o) => o.fasting) && (
              <div className="border border-amber-200 dark:border-amber-800/50 rounded-lg bg-amber-50 dark:bg-amber-900/10 p-4">
                <div className="flex items-center gap-2 mb-1.5">
                  <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <h4 className="text-[0.6875rem] text-amber-700 dark:text-amber-400 uppercase tracking-wider" style={{ fontWeight: 600 }}>Fasting Required</h4>
                </div>
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  {orders.filter((o) => o.fasting).map((o) => o.testName).join(", ")} — patient must fast for 8-12 hours.
                </p>
              </div>
            )}
          </div>

          {/* ── RIGHT: Lab Orders Form ── */}
          <div className="space-y-4">
            {orders.map((order, idx) => (
              <div
                key={order.id}
                className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 overflow-hidden"
              >
                {/* Order Header */}
                <div className="flex items-center justify-between px-4 py-2.5 border-b border-gray-100 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900/50">
                  <div className="flex items-center gap-2">
                    <GripVertical className="w-3.5 h-3.5 text-gray-300 dark:text-zinc-600" />
                    <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>#{idx + 1}</span>
                    {order.testName && (
                      <>
                        <Badge variant="outline" className="text-[0.625rem] px-1.5 ml-1">{order.category}</Badge>
                        {(() => { const ss = statusStyle[order.status] || statusStyle["Ordered"]; return <Badge className={`text-[0.625rem] px-1.5 ${ss.bg} ${ss.text}`}>{order.status}</Badge>; })()}
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <button onClick={() => duplicateOrder(order.id)} className="w-7 h-7 rounded-md flex items-center justify-center text-gray-400 hover:text-gray-600 dark:hover:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors" title="Duplicate"><Copy className="w-3.5 h-3.5" /></button>
                    {orders.length > 1 && (
                      <button onClick={() => removeOrder(order.id)} className="w-7 h-7 rounded-md flex items-center justify-center text-red-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/10 transition-colors" title="Remove"><Trash2 className="w-3.5 h-3.5" /></button>
                    )}
                  </div>
                </div>

                {/* Order Body */}
                <div className="p-4 space-y-3">
                  {/* Row 1: Test Name + Code */}
                  <div className="grid grid-cols-1 md:grid-cols-[1fr_160px] gap-3">
                    <div>
                      <Label className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mb-1 block">Test Name *</Label>
                      <Input placeholder="Search or type test name…" value={order.testName} onChange={(e) => updateOrder(order.id, "testName", e.target.value)} className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-700" />
                    </div>
                    <div>
                      <Label className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mb-1 block">Test Code</Label>
                      <Input placeholder="e.g. LP-001" value={order.testCode} onChange={(e) => updateOrder(order.id, "testCode", e.target.value)} className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-700" />
                    </div>
                  </div>

                  {/* Row 2: Category + Specimen + Priority */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <Label className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mb-1 block">Category</Label>
                      <Select value={order.category} onValueChange={(v) => updateOrder(order.id, "category", v)}>
                        <SelectTrigger className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-700"><SelectValue /></SelectTrigger>
                        <SelectContent>{categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mb-1 block">Specimen</Label>
                      <Select value={order.specimen} onValueChange={(v) => updateOrder(order.id, "specimen", v)}>
                        <SelectTrigger className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-700"><SelectValue /></SelectTrigger>
                        <SelectContent>{specimenTypes.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mb-1 block">Priority *</Label>
                      <Select value={order.priority} onValueChange={(v) => updateOrder(order.id, "priority", v)}>
                        <SelectTrigger className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-700"><SelectValue /></SelectTrigger>
                        <SelectContent>{priorityOptions.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                  </div>

                  {/* Row 3: Lab + Status + Fasting */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <Label className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mb-1 block">Lab / Facility</Label>
                      <Select value={order.lab} onValueChange={(v) => updateOrder(order.id, "lab", v)}>
                        <SelectTrigger className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-700"><SelectValue placeholder="Select lab…" /></SelectTrigger>
                        <SelectContent>{labOptions.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mb-1 block">Status</Label>
                      <Select value={order.status} onValueChange={(v) => updateOrder(order.id, "status", v)}>
                        <SelectTrigger className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-700"><SelectValue /></SelectTrigger>
                        <SelectContent>{statusOptions.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    <div className="flex items-end">
                      <label className="flex items-center gap-2 cursor-pointer h-9 px-3 rounded-md border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 w-full">
                        <input type="checkbox" checked={order.fasting} onChange={(e) => updateOrder(order.id, "fasting", e.target.checked)} className="rounded border-gray-300 text-[var(--brand-primary)]" />
                        <span className="text-xs text-gray-700 dark:text-zinc-300">Fasting Required</span>
                      </label>
                    </div>
                  </div>

                  {/* Row 4: Clinical Notes */}
                  <div>
                    <Label className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mb-1 block">Clinical Notes</Label>
                    <Input placeholder="Reason for ordering, special instructions…" value={order.clinicalNotes} onChange={(e) => updateOrder(order.id, "clinicalNotes", e.target.value)} className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-700" />
                  </div>

                  {/* Result (if completed) */}
                  {order.status === "Completed" && (
                    <div className="p-3 rounded-lg bg-green-50 dark:bg-green-900/10 border border-green-200 dark:border-green-800/50">
                      <Label className="text-[0.6875rem] text-green-700 dark:text-green-400 mb-1 block" style={{ fontWeight: 600 }}>Result</Label>
                      <Input
                        placeholder="Enter test result…"
                        value={order.result}
                        onChange={(e) => updateOrder(order.id, "result", e.target.value)}
                        className="bg-white dark:bg-zinc-900 border-green-200 dark:border-green-800/50"
                      />
                    </div>
                  )}
                </div>
              </div>
            ))}

            {/* Add Order Button */}
            <button
              onClick={addOrder}
              className="w-full border-2 border-dashed border-gray-200 dark:border-zinc-700 rounded-lg py-3 flex items-center justify-center gap-2 text-sm text-gray-500 dark:text-zinc-400 hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)] transition-colors"
            >
              <Plus className="w-4 h-4" />
              Add Lab Order
            </button>

            {/* Additional Notes */}
            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 p-4">
              <Label className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mb-1.5 block uppercase tracking-wider" style={{ fontWeight: 600 }}>Additional Instructions</Label>
              <Textarea
                rows={3}
                placeholder="General collection instructions, timing notes, patient preparation…"
                value={additionalNotes}
                onChange={(e) => setAdditionalNotes(e.target.value)}
                className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-700"
              />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

function InfoRow({ icon: Icon, label, value }: { icon: any; label: string; value: string }) {
  return (
    <div className="flex items-center gap-2">
      <Icon className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500 shrink-0" />
      <span className="text-gray-400 dark:text-zinc-500 shrink-0">{label}:</span>
      <span className="text-gray-800 dark:text-zinc-200 truncate" style={{ fontWeight: 500 }}>{value}</span>
    </div>
  );
}







