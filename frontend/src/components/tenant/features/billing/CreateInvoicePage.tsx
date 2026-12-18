"use client";

 
import { useEffect, useState, useRef } from "react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  Plus,
  Trash2,
  Save,
  X,
  Printer,
  Eye,
  FileText,
  Send,
  ChevronDown,
  Building2,
  Phone,
  Mail,
  MapPin,
  Calendar,
  Hash,
  Percent,
  IndianRupee,
  Stethoscope,
  User,
  Clock,
  CreditCard,
  Download,
  CheckCircle2,
  ArrowLeft,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { toast } from "sonner";
import {
  appointmentsService,
  AppointmentDoctorMeta,
  AppointmentPatientMeta,
} from "@/services/appointments.service";
import {
  billingService,
  BillableVisit,
  BillingInvoice,
  BillingServiceItem,
} from "@/services/billing.service";
import { settingsService, GeneralSettings } from "@/services/settings.service";
import { displayRef, joinRefs } from "@/lib/display-ref";
import { TaxRateSelect } from "@/components/tenant/features/settings/TaxRateSelect";
import { taxRateForMaster } from "@/components/tenant/features/settings/tax-rates.helpers";
import { useTaxRates } from "@/components/tenant/features/settings/use-tax-rates";
import { computeInvoiceTax } from "./invoice-tax.helpers";

// ── Types ──
interface LineItem {
  id: string;
  code: string;
  description: string;
  hsnSac: string;
  qty: number;
  rate: number;
  amount: number;
  /** The tax picked for this line; null until one is picked. */
  taxRateId: string | null;
}

// ── Mock Data ──
const paymentMethods = ["Cash", "Card", "UPI", "Bank Transfer", "Insurance", "Wallet"];

const defaultClinicInfo = {
  name: "Klinivate Health Clinic",
  tagline: "Advanced Healthcare Solutions",
  address: "",
  phone: "",
  email: "",
  gstin: "",
  website: "",
};

const NO_VISIT = "none";

const visitKey = (visit: BillableVisit) => `${visit.kind}:${visit.id}`;

const formatVisitDate = (value: string) => {
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

// ── Generate Invoice Number ──
export function CreateInvoicePage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo, activeBranch } = useTenantDashboardContext();
  const activeBranchId = activeBranch?.id ?? null;
  const printRef = useRef<HTMLDivElement>(null);

  // ── State ──
  const [patients, setPatients] = useState<AppointmentPatientMeta[]>([]);
  const [doctors, setDoctors] = useState<AppointmentDoctorMeta[]>([]);
  const [serviceItems, setServiceItems] = useState<BillingServiceItem[]>([]);
  const [generalSettings, setGeneralSettings] = useState<GeneralSettings | null>(null);
  const [savedInvoice, setSavedInvoice] = useState<BillingInvoice | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [selectedPatient, setSelectedPatient] = useState("");
  const [selectedDoctor, setSelectedDoctor] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState(() => {
    const date = new Date();
    date.setDate(date.getDate() + 7);
    return date.toISOString().slice(0, 10);
  });
  const [paymentMethod, setPaymentMethod] = useState("");
  const [discountType, setDiscountType] = useState("none");
  const [discountValue, setDiscountValue] = useState("");
  // Each line's GST, picked from GST & Taxes (04-11-2026). A line nobody has
  // picked for is at the 18% the bill always opened on.
  const { rates: taxRates } = useTaxRates();
  const defaultTax = taxRateForMaster(taxRates, { gstPercent: "18" });
  const taxOf = (item: LineItem) =>
    taxRates.find((rate) => rate.id === item.taxRateId) ?? defaultTax;
  const taxLabelOf = (item: LineItem) => {
    const tax = taxOf(item);
    return !tax || tax.isExempt ? "Exempt" : `${Number(tax.ratePercent)}%`;
  };
  const [notes, setNotes] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [items, setItems] = useState<LineItem[]>([
    { id: "1", code: "", description: "", hsnSac: "", qty: 1, rate: 0, amount: 0, taxRateId: null },
  ]);
  const [visits, setVisits] = useState<BillableVisit[]>([]);
  const [selectedVisitKey, setSelectedVisitKey] = useState(NO_VISIT);

  useEffect(() => {
    const loadInvoiceMeta = async () => {
      try {
        const [patientData, doctorData, settingsData] = await Promise.all([
          appointmentsService.getAppointmentPatients("", 50),
          appointmentsService.getAppointmentDoctors(),
          settingsService.getGeneralSettings(),
        ]);
        setPatients(patientData);
        setDoctors(doctorData);
        setGeneralSettings(settingsData);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to load invoice data");
      }
    };

    void loadInvoiceMeta();
  }, []);

  // The catalogue is priced for the active branch, so it reloads on a switch.
  useEffect(() => {
    let cancelled = false;
    const loadServiceItems = async () => {
      try {
        const serviceData = await billingService.getServiceItems();
        if (!cancelled) setServiceItems(serviceData);
      } catch (error) {
        if (!cancelled) {
          toast.error(error instanceof Error ? error.message : "Failed to load services");
        }
      }
    };
    void loadServiceItems();
    return () => {
      cancelled = true;
    };
  }, [activeBranchId]);

  // The patient's visits in the active branch, to link the invoice to one.
  useEffect(() => {
    setSelectedVisitKey(NO_VISIT);
    setVisits([]);
    if (!selectedPatient) return;
    let cancelled = false;
    const loadVisits = async () => {
      try {
        const visitData = await billingService.getBillableVisits(selectedPatient);
        if (!cancelled) setVisits(visitData);
      } catch (error) {
        if (!cancelled) {
          toast.error(error instanceof Error ? error.message : "Failed to load patient visits");
        }
      }
    };
    void loadVisits();
    return () => {
      cancelled = true;
    };
  }, [selectedPatient, activeBranchId]);

  const selectedVisit = visits.find((visit) => visitKey(visit) === selectedVisitKey) ?? null;

  const selectVisit = (key: string) => {
    setSelectedVisitKey(key);
    const visit = visits.find((v) => visitKey(v) === key);
    // A billed visit is pointed at its invoice below; nothing is pre-filled.
    if (!visit || visit.invoice) return;
    if (visit.doctorId && doctors.some((d) => d.id === visit.doctorId)) {
      setSelectedDoctor(visit.doctorId);
    }
    if (visit.suggestedItems.length > 0) {
      const now = Date.now();
      setItems(
        visit.suggestedItems.map((suggested, index) => ({
          id: `${now}-${index}`,
          code: suggested.code ?? "",
          description: suggested.description,
          hsnSac: suggested.hsnSac,
          qty: suggested.qty,
          rate: suggested.rate,
          amount: suggested.qty * suggested.rate,
          // What the visit was charged at; exempt when it names none.
          taxRateId:
            suggested.taxRateId ??
            taxRates.find((rate) => rate.isExempt)?.id ??
            null,
        })),
      );
    }
  };

  const patient = patients.find((p) => p.id === selectedPatient);
  const doctor = doctors.find((d) => d.id === selectedDoctor);
  const invoiceNo = savedInvoice?.invoiceNumber ?? "Generated on save";
  const clinicInfo = {
    ...defaultClinicInfo,
    name: generalSettings?.clinicName ?? defaultClinicInfo.name,
    tagline: generalSettings?.tagline ?? defaultClinicInfo.tagline,
    phone: generalSettings?.phoneNumber ?? "",
    email: generalSettings?.emailAddress ?? "",
    website: generalSettings?.website ?? "",
  };

  // ── Item handlers ──
  const updateItem = (id: string, field: keyof LineItem, value: string | number) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const updated = { ...item, [field]: value };
        if (field === "qty" || field === "rate") {
          updated.amount = Number(updated.qty) * Number(updated.rate);
        }
        return updated;
      })
    );
  };

  const selectServiceItem = (id: string, serviceCode: string) => {
    const service = serviceItems.find((s) => s.code === serviceCode);
    if (service) {
      setItems((prev) =>
        prev.map((item) => {
          if (item.id !== id) return item;
          return {
            ...item,
            code: service.code,
            description: service.description,
            hsnSac: service.hsnSac,
            rate: service.rate,
            amount: item.qty * service.rate,
            taxRateId: taxRateForMaster(taxRates, service)?.id ?? null,
          };
        })
      );
    }
  };

  const addItem = () => {
    setItems((prev) => [
      ...prev,
      { id: String(Date.now()), code: "", description: "", hsnSac: "", qty: 1, rate: 0, amount: 0, taxRateId: null },
    ]);
  };

  const removeItem = (id: string) => {
    if (items.length <= 1) return;
    setItems((prev) => prev.filter((i) => i.id !== id));
  };

  // ── Calculations ──
  const subtotal = items.reduce((sum, i) => sum + i.amount, 0);
  const discount =
    discountType === "flat"
      ? Number(discountValue) || 0
      : discountType === "percent"
      ? (subtotal * (Number(discountValue) || 0)) / 100
      : 0;
  // Worked out as the server charges it: the discount off first, then each
  // line taxed at its own GST.
  const taxed = computeInvoiceTax(
    items.map((item) => {
      const tax = taxOf(item);
      return {
        amount: item.amount,
        gstPercent: tax ? Number(tax.ratePercent) : 0,
        taxTreatment: tax && !tax.isExempt ? ("taxable" as const) : ("exempt" as const),
      };
    }),
    discount,
  );
  const taxableAmount = taxed.subtotal - taxed.discount;
  const cgst = taxed.lines.reduce((sum, line) => sum + line.cgstAmount, 0);
  const sgst = taxed.lines.reduce((sum, line) => sum + line.sgstAmount, 0);
  const totalTax = taxed.tax;
  const grandTotal = taxed.total;

  const formatCurrency = (n: number) =>
    "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const formatCurrencyShort = (n: number) =>
    "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

  const validItems = items.filter((i) => i.description && i.amount > 0);

  // ── Handlers ──
  const handleSave = async (asDraft: boolean) => {
    if (!selectedPatient) { toast.error("Please select a patient"); return; }
    if (!selectedDoctor) { toast.error("Please select a doctor"); return; }
    if (validItems.length === 0) { toast.error("Add at least one line item with amount"); return; }
    if (selectedVisit?.invoice) {
      toast.error(`This visit is already billed on invoice ${selectedVisit.invoice.invoiceNumber}`);
      return;
    }
    try {
      setIsSaving(true);
      const invoice = await billingService.createInvoice({
        patientId: selectedPatient,
        doctorId: selectedDoctor,
        appointmentId: selectedVisit?.kind === "appointment" ? selectedVisit.id : undefined,
        procedureBookingId: selectedVisit?.kind === "procedure" ? selectedVisit.id : undefined,
        invoiceDate,
        dueDate,
        paymentMethod: paymentMethod || undefined,
        discount,
        notes,
        finalize: !asDraft,
        items: validItems.map((item) => ({
          code: item.code || undefined,
          description: item.description,
          qty: item.qty,
          rate: item.rate,
          amount: item.amount,
          taxRateId: taxOf(item)?.id ?? null,
        })),
      });
      setSavedInvoice(invoice);
      toast.success(asDraft ? "Invoice saved" : "Invoice generated successfully");
      navigateTo("/billing/invoices");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save invoice");
    } finally {
      setIsSaving(false);
    }
  };

  const handlePrint = () => {
    if (!savedInvoice) {
      toast.error("Save the invoice first, then print the backend PDF");
      return;
    }
    window.open(billingService.getInvoicePdfUrl(savedInvoice.id), "_blank", "noopener,noreferrer");
  };

  // ── Number to words (Indian) ──
  const numberToWords = (num: number): string => {
    if (num === 0) return "Zero";
    const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
      "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
    const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
    const convert = (n: number): string => {
      if (n < 20) return ones[n];
      if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? " " + ones[n % 10] : "");
      if (n < 1000) return ones[Math.floor(n / 100)] + " Hundred" + (n % 100 ? " and " + convert(n % 100) : "");
      if (n < 100000) return convert(Math.floor(n / 1000)) + " Thousand" + (n % 1000 ? " " + convert(n % 1000) : "");
      if (n < 10000000) return convert(Math.floor(n / 100000)) + " Lakh" + (n % 100000 ? " " + convert(n % 100000) : "");
      return convert(Math.floor(n / 10000000)) + " Crore" + (n % 10000000 ? " " + convert(n % 10000000) : "");
    };
    const rupees = Math.floor(num);
    const paise = Math.round((num - rupees) * 100);
    let result = "Rupees " + convert(rupees);
    if (paise > 0) result += " and " + convert(paise) + " Paise";
    return result + " Only";
  };

  const formatDate = (d: string) => {
    if (!d) return "—";
    const date = new Date(d + "T00:00:00");
    return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  };

  // ── Invoice Preview Component ──
  const InvoicePreview = ({ forPrint = false }: { forPrint?: boolean }) => (
    <div
      className={`bg-white text-gray-900 ${forPrint ? "w-full" : "border border-gray-200 dark:border-zinc-700 rounded-lg shadow-lg overflow-hidden"}`}
      style={{ fontFamily: "'Segoe UI', system-ui, sans-serif" }}
    >
      {/* Header Band */}
      <div
        className="px-6 py-4 flex items-start justify-between"
        style={{ backgroundColor: "var(--brand-primary)", color: "white" }}
      >
        <div>
          <h1 className="text-xl" style={{ fontWeight: 700, letterSpacing: "0.02em" }}>{clinicInfo.name}</h1>
          <p className="text-xs mt-0.5 opacity-80">{clinicInfo.tagline}</p>
        </div>
        <div className="text-right text-xs space-y-0.5 opacity-90">
          <div className="flex items-center justify-end gap-1.5">
            <Phone className="w-3 h-3" /> {clinicInfo.phone}
          </div>
          <div className="flex items-center justify-end gap-1.5">
            <Mail className="w-3 h-3" /> {clinicInfo.email}
          </div>
          <div className="flex items-center justify-end gap-1.5">
            <MapPin className="w-3 h-3" /> {clinicInfo.address}
          </div>
        </div>
      </div>

      {/* Invoice Title */}
      <div className="px-6 py-3 border-b border-gray-200 flex items-center justify-between">
        <div>
          <h2 className="text-lg text-gray-900" style={{ fontWeight: 700 }}>TAX INVOICE</h2>
          <p className="text-[0.6875rem] text-gray-500 mt-0.5">GSTIN: {clinicInfo.gstin}</p>
        </div>
        <div className="text-right">
          <div className="flex items-center gap-2 text-sm">
            <span className="text-gray-500">Invoice #</span>
            <span style={{ fontWeight: 600, color: "var(--brand-primary)" }}>{invoiceNo}</span>
          </div>
          <div className="flex items-center gap-4 text-xs mt-1 text-gray-500">
            <span>Date: <span className="text-gray-700" style={{ fontWeight: 500 }}>{formatDate(invoiceDate)}</span></span>
            <span>Due: <span className="text-gray-700" style={{ fontWeight: 500 }}>{formatDate(dueDate)}</span></span>
          </div>
        </div>
      </div>

      {/* Bill To / Doctor */}
      <div className="px-6 py-3 grid grid-cols-2 gap-6 border-b border-gray-200 bg-gray-50">
        <div>
          <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 mb-1" style={{ fontWeight: 600 }}>Bill To</p>
          {patient ? (
            <div className="text-xs space-y-0.5">
              <p className="text-sm text-gray-900" style={{ fontWeight: 600 }}>{patient.fullName}</p>
              <p className="text-gray-500">{displayRef(patient.patientNumber, patient.id)}</p>
              <p className="text-gray-500">{patient.phone}</p>
              <p className="text-gray-500">{patient.email}</p>
            </div>
          ) : (
            <p className="text-xs text-gray-400 italic">No patient selected</p>
          )}
        </div>
        <div>
          <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 mb-1" style={{ fontWeight: 600 }}>Attending Doctor</p>
          {doctor ? (
            <div className="text-xs space-y-0.5">
              <p className="text-sm text-gray-900" style={{ fontWeight: 600 }}>{doctor.fullName}</p>
              <p className="text-gray-500">{doctor.departmentName ?? doctor.specialization ?? "Doctor"}</p>
              <p className="text-gray-500">{doctor.branchName ?? ""}</p>
            </div>
          ) : (
            <p className="text-xs text-gray-400 italic">No doctor selected</p>
          )}
        </div>
      </div>

      {/* Items Table */}
      <div className="px-6 py-3">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b-2" style={{ borderColor: "var(--brand-primary)" }}>
              <th className="text-left py-2 pr-2 text-gray-500 w-8" style={{ fontWeight: 600 }}>#</th>
              <th className="text-left py-2 pr-2 text-gray-500" style={{ fontWeight: 600 }}>Code</th>
              <th className="text-left py-2 pr-2 text-gray-500" style={{ fontWeight: 600 }}>Description</th>
              <th className="text-center py-2 px-2 text-gray-500 w-14" style={{ fontWeight: 600 }}>HSN/SAC</th>
              <th className="text-center py-2 px-2 text-gray-500 w-10" style={{ fontWeight: 600 }}>Qty</th>
              <th className="text-right py-2 px-2 text-gray-500 w-20" style={{ fontWeight: 600 }}>Rate</th>
              <th className="text-right py-2 px-2 text-gray-500 w-14" style={{ fontWeight: 600 }}>GST</th>
              <th className="text-right py-2 pl-2 text-gray-500 w-24" style={{ fontWeight: 600 }}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {(validItems.length > 0 ? validItems : items).map((item, idx) => (
              <tr key={item.id} className="border-b border-gray-100">
                <td className="py-2 pr-2 text-gray-400">{idx + 1}</td>
                <td className="py-2 pr-2 text-gray-600" style={{ fontWeight: 500 }}>{item.code || "—"}</td>
                <td className="py-2 pr-2 text-gray-900">{item.description || <span className="text-gray-300 italic">Empty</span>}</td>
                <td className="py-2 px-2 text-center text-gray-500">{item.hsnSac || "—"}</td>
                <td className="py-2 px-2 text-center text-gray-700">{item.qty}</td>
                <td className="py-2 px-2 text-right text-gray-700">{formatCurrencyShort(item.rate)}</td>
                <td className="py-2 px-2 text-right text-gray-500">{taxLabelOf(item)}</td>
                <td className="py-2 pl-2 text-right text-gray-900" style={{ fontWeight: 500 }}>{formatCurrency(item.amount)}</td>
              </tr>
            ))}
            {validItems.length === 0 && (
              <tr>
                <td colSpan={8} className="py-6 text-center text-gray-300 italic">
                  Add items to see them here
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Totals Section */}
      <div className="px-6 pb-3">
        <div className="flex justify-between items-start">
          {/* Amount in words */}
          <div className="flex-1 pr-8">
            {grandTotal > 0 && (
              <div className="bg-gray-50 rounded p-3 border border-gray-100">
                <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 mb-1" style={{ fontWeight: 600 }}>Amount in Words</p>
                <p className="text-xs text-gray-700 italic">{numberToWords(grandTotal)}</p>
              </div>
            )}
          </div>

          {/* Summary */}
          <div className="w-64 space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-gray-500">Subtotal</span>
              <span className="text-gray-700" style={{ fontWeight: 500 }}>{formatCurrency(subtotal)}</span>
            </div>
            {discount > 0 && (
              <div className="flex justify-between text-xs">
                <span className="text-green-600">
                  Discount {discountType === "percent" ? `(${discountValue}%)` : "(Flat)"}
                </span>
                <span className="text-green-600" style={{ fontWeight: 500 }}>- {formatCurrency(discount)}</span>
              </div>
            )}
            <div className="border-t border-gray-200 pt-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-gray-500">Taxable Amount</span>
                <span className="text-gray-700" style={{ fontWeight: 500 }}>{formatCurrency(taxableAmount)}</span>
              </div>
            </div>
            {cgst > 0 && (
              <div className="flex justify-between text-xs">
                <span className="text-gray-500">CGST</span>
                <span className="text-gray-700">{formatCurrency(cgst)}</span>
              </div>
            )}
            {sgst > 0 && (
              <div className="flex justify-between text-xs">
                <span className="text-gray-500">SGST</span>
                <span className="text-gray-700">{formatCurrency(sgst)}</span>
              </div>
            )}
            <div
              className="flex justify-between items-center pt-2 mt-1 border-t-2"
              style={{ borderColor: "var(--brand-primary)" }}
            >
              <span className="text-sm text-gray-900" style={{ fontWeight: 700 }}>Grand Total</span>
              <span className="text-lg" style={{ fontWeight: 800, color: "var(--brand-primary)" }}>
                {formatCurrency(grandTotal)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="px-6 py-3 border-t border-gray-200 bg-gray-50">
        <div className="grid grid-cols-3 gap-4 text-[0.6875rem]">
          <div>
            <p className="text-gray-400 mb-1" style={{ fontWeight: 600 }}>Payment Method</p>
            <p className="text-gray-700">{paymentMethod || "—"}</p>
          </div>
          <div>
            <p className="text-gray-400 mb-1" style={{ fontWeight: 600 }}>Notes</p>
            <p className="text-gray-600">{notes || "No additional notes"}</p>
          </div>
          <div className="text-right">
            <p className="text-gray-400 mb-1" style={{ fontWeight: 600 }}>Authorized Signatory</p>
            <div className="mt-4 pt-1 border-t border-gray-300 inline-block px-4">
              <p className="text-gray-500 text-[0.625rem]">{clinicInfo.name}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Band */}
      <div
        className="px-6 py-2 text-center text-[0.625rem] text-white opacity-90"
        style={{ backgroundColor: "var(--brand-primary)" }}
      >
        This is a computer-generated invoice. &middot; {clinicInfo.website} &middot; Thank you for choosing {clinicInfo.name}
      </div>
    </div>
  );

  return (
    <>
      <PageHeader
        title="Generate Invoice"
        breadcrumbs={[
          { label: "Billing", onClick: () => navigateTo("/billing/invoices") },
          { label: "Invoices", onClick: () => navigateTo("/billing/invoices") },
          { label: "Generate Invoice" },
        ]}
        actions={[
          {
            label: "Cancel",
            icon: X,
            onClick: () => navigateTo("/billing/invoices"),
            variant: "outline",
          },
          {
            label: "Preview",
            icon: Eye,
            onClick: () => setShowPreview(true),
            variant: "outline",
          },
          {
            label: "Save Draft",
            icon: Save,
            onClick: () => handleSave(true),
            disabled: isSaving,
            variant: "outline",
          },
          {
            label: "Generate Invoice",
            icon: FileText,
            onClick: () => handleSave(false),
            disabled: isSaving,
            variant: "primary",
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="space-y-4">

            {/* Invoice Metadata Bar */}
            <Card className="p-3 border-gray-200 dark:border-zinc-800">
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2">
                  <div
                    className="w-8 h-8 rounded flex items-center justify-center"
                    style={{ backgroundColor: "color-mix(in srgb, var(--brand-primary) 15%, transparent)" }}
                  >
                    <Hash className="w-4 h-4" style={{ color: "var(--brand-primary)" }} />
                  </div>
                  <div>
                    <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider">Invoice No</p>
                    <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{invoiceNo}</p>
                  </div>
                </div>
                <div className="h-8 w-px bg-gray-200 dark:bg-zinc-800 hidden sm:block" />
                <div className="flex items-center gap-3 flex-1 flex-wrap">
                  <div className="space-y-1 min-w-[140px]">
                    <Label className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider">Invoice Date</Label>
                    <Input
                      type="date"
                      value={invoiceDate}
                      onChange={(e) => setInvoiceDate(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1 min-w-[140px]">
                    <Label className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider">Due Date</Label>
                    <Input
                      type="date"
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1 min-w-[140px]">
                    <Label className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider">Payment Method</Label>
                    <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="Select..." />
                      </SelectTrigger>
                      <SelectContent>
                        {paymentMethods.map((m) => (
                          <SelectItem key={m} value={m}>{m}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            </Card>

            {/* Patient & Doctor Selection */}
            <div className="grid sm:grid-cols-2 gap-4">
              <Card className="p-4 border-gray-200 dark:border-zinc-800">
                <div className="flex items-center gap-2 mb-3">
                  <div
                    className="w-7 h-7 rounded flex items-center justify-center"
                    style={{ backgroundColor: "color-mix(in srgb, var(--brand-primary) 15%, transparent)" }}
                  >
                    <User className="w-3.5 h-3.5" style={{ color: "var(--brand-primary)" }} />
                  </div>
                  <span className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 600 }}>
                    Bill To (Patient)
                  </span>
                </div>
                <Select value={selectedPatient} onValueChange={setSelectedPatient}>
                  <SelectTrigger className="text-xs">
                    <SelectValue placeholder="Select patient..." />
                  </SelectTrigger>
                  <SelectContent>
                    {patients.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        <span style={{ fontWeight: 500 }}>{p.fullName}</span>
                        {displayRef(p.patientNumber, p.id) ? <span className="text-gray-400 ml-1.5">({displayRef(p.patientNumber, p.id)})</span> : null}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {patient && (
                  <div className="mt-2.5 p-2.5 rounded bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800 space-y-1">
                    <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{patient.fullName}</p>
                    <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                      {joinRefs([displayRef(patient.patientNumber, patient.id), patient.phone ?? "No phone"])}
                    </p>
                    <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">{patient.email ?? "No email"}</p>
                  </div>
                )}
                {patient && (
                  <div className="mt-2.5">
                    <Select value={selectedVisitKey} onValueChange={selectVisit}>
                      <SelectTrigger className="text-xs">
                        <SelectValue placeholder="Link to visit..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NO_VISIT}>
                          <span style={{ fontWeight: 500 }}>No visit</span>
                          <span className="text-gray-400 ml-1.5">(manual invoice)</span>
                        </SelectItem>
                        {visits.map((v) => (
                          <SelectItem key={visitKey(v)} value={visitKey(v)}>
                            <span style={{ fontWeight: 500 }}>{v.label}</span>
                            <span className="text-gray-400 ml-1.5">
                              {formatVisitDate(v.date)}
                              {v.doctorName ? ` · ${v.doctorName}` : ""}
                              {v.invoice ? ` · Billed ${v.invoice.invoiceNumber}` : ""}
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {selectedVisit?.invoice && (
                      <p className="mt-1.5 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                        Already billed on {selectedVisit.invoice.invoiceNumber}.{" "}
                        <button
                          type="button"
                          className="underline"
                          style={{ color: "var(--brand-primary)" }}
                          onClick={() => navigateTo(`/billing/invoices/${selectedVisit.invoice?.id}`)}
                        >
                          Open invoice
                        </button>
                      </p>
                    )}
                  </div>
                )}
              </Card>

              <Card className="p-4 border-gray-200 dark:border-zinc-800">
                <div className="flex items-center gap-2 mb-3">
                  <div
                    className="w-7 h-7 rounded flex items-center justify-center"
                    style={{ backgroundColor: "rgba(16,185,129,0.15)" }}
                  >
                    <Stethoscope className="w-3.5 h-3.5" style={{ color: "#10b981" }} />
                  </div>
                  <span className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 600 }}>
                    Attending Doctor
                  </span>
                </div>
                <Select value={selectedDoctor} onValueChange={setSelectedDoctor}>
                  <SelectTrigger className="text-xs">
                    <SelectValue placeholder="Select doctor..." />
                  </SelectTrigger>
                  <SelectContent>
                    {doctors.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        <span style={{ fontWeight: 500 }}>{d.fullName}</span>
                        <span className="text-gray-400 ml-1.5">{d.departmentName ?? d.specialization ?? "Doctor"}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {doctor && (
                  <div className="mt-2.5 p-2.5 rounded bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800 space-y-1">
                    <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{doctor.fullName}</p>
                    <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                      {doctor.departmentName ?? doctor.specialization ?? "Doctor"} &middot; {doctor.branchName ?? ""}
                    </p>
                  </div>
                )}
              </Card>
            </div>

            {/* Line Items */}
            <Card className="border-gray-200 dark:border-zinc-800 overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900/50">
                <span className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 600 }}>
                  Line Items ({items.length})
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs gap-1"
                  style={{ color: "var(--brand-primary)" }}
                  onClick={addItem}
                >
                  <Plus className="w-3.5 h-3.5" /> Add Item
                </Button>
              </div>

              {/* Table Header */}
              <div className="hidden sm:grid grid-cols-[minmax(160px,1fr)_minmax(160px,2fr)_60px_120px_120px_90px_36px] gap-2 px-4 py-2 border-b border-gray-100 dark:border-zinc-800/50">
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>Service</span>
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>Description</span>
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-center" style={{ fontWeight: 600 }}>Qty</span>
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-right" style={{ fontWeight: 600 }}>Rate (₹)</span>
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>GST</span>
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-right" style={{ fontWeight: 600 }}>Amount</span>
                <span />
              </div>

              <div className="p-3 space-y-2">
                {items.map((item, idx) => (
                  <div
                    key={item.id}
                    className="grid sm:grid-cols-[minmax(160px,1fr)_minmax(160px,2fr)_60px_120px_120px_90px_36px] gap-2 items-center p-2 rounded bg-gray-50/50 dark:bg-zinc-900/30 border border-gray-100 dark:border-zinc-800/50"
                  >
                    {/* Service Select */}
                    <div>
                      <Label className="sm:hidden text-[0.625rem] text-gray-400 dark:text-zinc-500 mb-1">Service</Label>
                      <Select
                        value={item.code}
                        onValueChange={(val) => selectServiceItem(item.id, val)}
                      >
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue placeholder="Select service..." />
                        </SelectTrigger>
                        <SelectContent>
                          {serviceItems.map((s) => (
                            <SelectItem key={s.code} value={s.code}>
                              {s.description}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {/* Description */}
                    <div>
                      <Label className="sm:hidden text-[0.625rem] text-gray-400 dark:text-zinc-500 mb-1">Description</Label>
                      <Input
                        placeholder="Custom description..."
                        value={item.description}
                        onChange={(e) => updateItem(item.id, "description", e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>

                    {/* Qty */}
                    <div>
                      <Label className="sm:hidden text-[0.625rem] text-gray-400 dark:text-zinc-500 mb-1">Qty</Label>
                      <Input
                        type="number"
                        min={1}
                        value={item.qty}
                        onChange={(e) => updateItem(item.id, "qty", Number(e.target.value))}
                        className="h-8 text-xs text-center"
                      />
                    </div>

                    {/* Rate */}
                    <div>
                      <Label className="sm:hidden text-[0.625rem] text-gray-400 dark:text-zinc-500 mb-1">Rate</Label>
                      <Input
                        type="number"
                        min={0}
                        value={item.rate || ""}
                        onChange={(e) => updateItem(item.id, "rate", Number(e.target.value))}
                        className="h-8 text-xs text-right"
                        placeholder="0"
                      />
                    </div>

                    {/* GST */}
                    <div>
                      <Label className="sm:hidden text-[0.625rem] text-gray-400 dark:text-zinc-500 mb-1">GST</Label>
                      <TaxRateSelect
                        rates={taxRates}
                        ariaLabel={`GST for line ${idx + 1}`}
                        value={taxOf(item)?.id ?? null}
                        onPick={(rate) => updateItem(item.id, "taxRateId", rate.id)}
                        className="h-8 text-xs"
                      />
                    </div>

                    {/* Amount */}
                    <div
                      className="h-8 flex items-center justify-end px-2 rounded bg-gray-100 dark:bg-zinc-800 text-xs"
                      style={{ fontWeight: 600, color: item.amount > 0 ? "var(--brand-primary)" : undefined }}
                    >
                      {formatCurrency(item.amount)}
                    </div>

                    {/* Delete */}
                    <button
                      onClick={() => removeItem(item.id)}
                      disabled={items.length <= 1}
                      className="w-8 h-8 rounded flex items-center justify-center text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/10 disabled:opacity-20 disabled:cursor-not-allowed transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Quick Add */}
              <div className="px-4 pb-3">
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full text-xs border-dashed border-gray-300 dark:border-zinc-700 h-8"
                  onClick={addItem}
                >
                  <Plus className="w-3 h-3 mr-1" /> Add Another Item
                </Button>
              </div>
            </Card>

            {/* Discount, Tax & Notes */}
            <div className="grid sm:grid-cols-2 gap-4">
              {/* Discount & Tax */}
              <Card className="p-4 border-gray-200 dark:border-zinc-800 space-y-3">
                <div className="flex items-center gap-2 mb-1">
                  <Percent className="w-3.5 h-3.5 text-gray-400" />
                  <span className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 600 }}>
                    Discount & Tax
                  </span>
                </div>
                <div className="space-y-2.5">
                  <div className="flex gap-2">
                    <div className="flex-1">
                      <Label className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mb-1">Discount Type</Label>
                      <Select value={discountType} onValueChange={setDiscountType}>
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">No Discount</SelectItem>
                          <SelectItem value="flat">Flat (₹)</SelectItem>
                          <SelectItem value="percent">Percentage (%)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {discountType !== "none" && (
                      <div className="w-24">
                        <Label className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mb-1">
                          {discountType === "flat" ? "Amount" : "Percent"}
                        </Label>
                        <Input
                          type="number"
                          min={0}
                          value={discountValue}
                          onChange={(e) => setDiscountValue(e.target.value)}
                          className="h-8 text-xs"
                          placeholder="0"
                        />
                      </div>
                    )}
                  </div>
                </div>
              </Card>

              {/* Notes */}
              <Card className="p-4 border-gray-200 dark:border-zinc-800">
                <div className="flex items-center gap-2 mb-2">
                  <FileText className="w-3.5 h-3.5 text-gray-400" />
                  <span className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 600 }}>
                    Notes & Instructions
                  </span>
                </div>
                <Textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Payment terms, insurance details, special instructions..."
                  rows={4}
                  className="resize-none text-xs"
                />
              </Card>
            </div>

            {/* Summary Bar with Preview Button */}
            <Card className="p-4 border-gray-200 dark:border-zinc-800">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-6">
                  <div>
                    <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase">Subtotal</p>
                    <p className="text-sm text-gray-700 dark:text-zinc-300" style={{ fontWeight: 500 }}>{formatCurrency(subtotal)}</p>
                  </div>
                  {discount > 0 && (
                    <div>
                      <p className="text-[0.625rem] text-green-600 uppercase">Discount</p>
                      <p className="text-sm text-green-600" style={{ fontWeight: 500 }}>- {formatCurrency(discount)}</p>
                    </div>
                  )}
                  {totalTax > 0 && (
                    <div>
                      <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase">Tax (GST)</p>
                      <p className="text-sm text-gray-700 dark:text-zinc-300" style={{ fontWeight: 500 }}>+ {formatCurrency(totalTax)}</p>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-4">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-9 text-xs gap-1.5 border-gray-200 dark:border-zinc-700"
                    onClick={() => setShowPreview(true)}
                  >
                    <Eye className="w-3.5 h-3.5" /> Preview Invoice
                  </Button>
                  <div className="text-right">
                    <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase">Grand Total</p>
                    <p className="text-xl" style={{ fontWeight: 800, color: "var(--brand-primary)" }}>{formatCurrency(grandTotal)}</p>
                  </div>
                </div>
              </div>
            </Card>

        </div>
      </div>

      {/* ═══════ FULL-SCREEN INVOICE PREVIEW OVERLAY ═══════ */}
      {showPreview && (
        <div
          className="fixed inset-0 z-50 flex flex-col"
          style={{ backgroundColor: "rgba(0,0,0,0.85)" }}
        >
          {/* Preview Top Bar */}
          <div
            className="h-12 flex items-center justify-between px-4 flex-shrink-0"
            style={{ backgroundColor: "rgba(0,0,0,0.95)", borderBottom: "1px solid rgba(255,255,255,0.1)" }}
          >
            <div className="flex items-center gap-3">
              <button
                onClick={() => setShowPreview(false)}
                className="flex items-center gap-1.5 text-zinc-400 hover:text-white transition-colors text-xs"
              >
                <ArrowLeft className="w-4 h-4" />
                <span className="hidden sm:inline">Back to Editor</span>
              </button>
              <div className="h-5 w-px bg-zinc-700" />
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-zinc-500" />
                <span className="text-xs text-zinc-300" style={{ fontWeight: 600 }}>Invoice Preview</span>
                <span className="text-[0.625rem] text-zinc-500 hidden sm:inline">— {invoiceNo}</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-xs gap-1.5 border-zinc-700 text-zinc-300 hover:text-white hover:border-zinc-500 bg-transparent"
                onClick={handlePrint}
              >
                <Printer className="w-3 h-3" /> <span className="hidden sm:inline">Print</span>
              </Button>
              <Button
                size="sm"
                className="h-7 text-xs gap-1.5 text-white"
                style={{ backgroundColor: "var(--brand-primary)" }}
                onClick={() => { setShowPreview(false); handleSave(false); }}
              >
                <FileText className="w-3 h-3" /> <span className="hidden sm:inline">Generate Invoice</span>
              </Button>
              <button
                onClick={() => setShowPreview(false)}
                className="w-7 h-7 rounded flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors ml-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Invoice Document - Centered & Scrollable */}
          <div
            className="flex-1 overflow-y-auto p-4 sm:p-6 flex justify-center"
            style={{ scrollbarWidth: "thin" }}
          >
            <div className="w-full max-w-[800px]" ref={printRef}>
              <InvoicePreview />

              {/* Preview note */}
              <div className="text-center mt-4 mb-8">
                <p className="text-[0.6875rem] text-zinc-600 italic">
                  This is a preview. Click &quot;Generate Invoice&quot; to finalize.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}





