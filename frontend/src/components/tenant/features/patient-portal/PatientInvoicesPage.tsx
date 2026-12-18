"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Receipt } from "lucide-react";
import { usePatientPortalData } from "@/components/tenant/features/patient-portal/patient-portal-context";
import {
  buildPatientPortalRefundSummary,
  getPatientPortalInvoiceTone,
} from "@/components/tenant/features/patient-portal/patient-portal-invoice.helpers";
import { PortalPageHead } from "@/components/tenant/features/patient-portal/mobile/portal-mobile-ui";
import {
  PortalCategoryTag,
  PortalChips,
  PortalDesktopShell,
  PortalPanel,
  PortalRegister,
  PortalRegisterEmpty,
  PortalRegisterRow,
  PortalSearch,
} from "@/components/tenant/features/patient-portal/desktop/portal-desktop-ui";
import { formatCurrencyAmount, formatCurrencySummary } from "@/lib/currency-format";
import { patientPortalRoutes } from "@/lib/patient-portal-paths";

export function PatientInvoicesPage() {
  const router = useRouter();
  const { portalData, loading, refresh } = usePatientPortalData();
  const { invoices } = portalData;

  /*
   * The portal's data is read when the patient signs in; an invoice the clinic
   * sends after that is only announced by a notification. Read it again on
   * opening the list so that invoice is here (A197). Skipped while the first
   * read is still under way, which is fresh anyway.
   */
  useEffect(() => {
    if (!loading) {
      void refresh();
    }
    // Once per visit to the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [activeTab, setActiveTab] = useState("all");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const totalPaid = formatCurrencySummary(
    invoices
      .filter((i) => i.status === "Paid")
      .map((invoice) => ({
        amount: Number(invoice.total ?? 0),
        currency: invoice.currency,
      })),
  );
  const totalPending = formatCurrencySummary(
    invoices
      .filter((i) => i.status === "Pending")
      .map((invoice) => ({
        amount: Number(invoice.amountDue ?? invoice.total ?? 0),
        currency: invoice.currency,
      })),
  );
  const tabs = [
    { id: "all", label: "All", count: invoices.length },
    {
      id: "paid",
      label: "Paid",
      count: invoices.filter((i) => i.status === "Paid").length,
    },
    {
      id: "pending",
      label: "Pending",
      count: invoices.filter((i) => i.status === "Pending").length,
    },
  ];

  const filtered = invoices
    .filter((i) => {
      if (activeTab === "paid") return i.status === "Paid";
      if (activeTab === "pending") return i.status === "Pending";
      return true;
    })
    .filter(
      (i) =>
        search === "" ||
        i.invoiceNo.toLowerCase().includes(search.toLowerCase()) ||
        i.clinicName.toLowerCase().includes(search.toLowerCase()) ||
        i.doctorName.toLowerCase().includes(search.toLowerCase()),
    )
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return (
    <>
      {/* Mobile keeps the plain page head the other phone screens use. */}
      <div className="lg:hidden">
        <PortalPageHead title="Invoices" backHref={patientPortalRoutes.home} />
      </div>

      <PortalDesktopShell eyebrow="Invoices" desktopOnly={false}>
        {/* Summary, in the rail-card vocabulary Home uses for its stats. */}
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <PortalPanel title="Total invoices">
            <p
              className="text-[1.25rem] text-gray-900 dark:text-white"
              style={{ fontWeight: 700 }}
            >
              {invoices.length}
            </p>
          </PortalPanel>
          <PortalPanel title="Total paid">
            <p className="text-[1.25rem] text-emerald-600" style={{ fontWeight: 700 }}>
              {totalPaid}
            </p>
          </PortalPanel>
          <PortalPanel title="Pending" className="col-span-2 px-[18px] py-4 sm:col-span-1">
            <p className="text-[1.25rem] text-amber-600" style={{ fontWeight: 700 }}>
              {totalPending}
            </p>
          </PortalPanel>
        </div>

        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <PortalChips
            chips={tabs.map((tab) => ({
              id: tab.id,
              label: tab.label,
              count: tab.count,
            }))}
            activeId={activeTab}
            onSelect={setActiveTab}
            className="flex flex-wrap gap-[7px]"
          />
          <PortalSearch
            value={search}
            onChange={setSearch}
            placeholder="Search invoices…"
          />
        </div>

        <PortalRegister>
          {filtered.length === 0 && (
            <PortalRegisterEmpty>
              {invoices.length === 0
                ? "Bills raised for your visits will appear here."
                : "No invoices under this filter."}
            </PortalRegisterEmpty>
          )}

          {filtered.map((inv) => {
            const invoiceTone = getPatientPortalInvoiceTone(inv.status);
            const refundSummary = buildPatientPortalRefundSummary({
              currency: inv.currency,
              refundStatus: inv.refundStatus,
              refundAmount: inv.refundAmount,
              refundProcessedDate: inv.refundProcessedDate,
              refundRequestedDate: inv.refundRequestedDate,
              status: inv.status,
            });
            const open = openId === inv.id;

            return (
              <PortalRegisterRow
                key={inv.id}
                date={new Date(inv.date).toLocaleDateString("en-IN", {
                  day: "2-digit",
                  month: "short",
                })}
                category={
                  <PortalCategoryTag tone="payment" icon={Receipt}>
                    Invoice
                  </PortalCategoryTag>
                }
                title={`${inv.invoiceNo} · ${inv.clinicName}`}
                marker={
                  <span className={invoiceTone.amount} style={{ fontWeight: 600 }}>
                    {inv.status === "Pending" && (inv.amountPaid ?? 0) > 0
                      ? `${formatCurrencyAmount(inv.amountDue ?? inv.total, inv.currency)} due`
                      : formatCurrencyAmount(inv.total, inv.currency)}
                  </span>
                }
                open={open}
                expandable
                onClick={() => setOpenId(open ? null : inv.id)}
              >
                <p className="text-[0.71875rem] text-gray-500 dark:text-zinc-400">
                  {inv.status}
                  {inv.doctorName ? ` · ${inv.doctorName}` : ""}
                  {refundSummary
                    ? ` · ${refundSummary}`
                    : inv.paymentMethod
                      ? ` · ${inv.paymentMethod}`
                      : ""}
                </p>
                <button
                  className="mt-2 text-[0.6875rem] text-[var(--brand-primary)] hover:underline"
                  style={{ fontWeight: 600 }}
                  onClick={() =>
                    router.push(`${patientPortalRoutes.invoices}/${inv.id}`)
                  }
                >
                  Open invoice →
                </button>
              </PortalRegisterRow>
            );
          })}
        </PortalRegister>
      </PortalDesktopShell>
    </>
  );
}
