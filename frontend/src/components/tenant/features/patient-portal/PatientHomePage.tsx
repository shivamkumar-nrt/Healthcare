"use client";
import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CalendarDays,
  Pill,
  FileText,
  CreditCard,
  Stethoscope,
  AlertTriangle,
  MessageCircle,
  ChevronDown,
  FlaskConical,
  Receipt,
  ShoppingBag,
  Sparkles,
  PhoneCall,
  Download,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { usePatientStorefront } from "@/components/tenant/features/patient-portal/use-patient-storefront";
import { usePatientPortalData } from "@/components/tenant/features/patient-portal/patient-portal-context";
import {
  buildActivityFeed,
  formatActivityTime,
  buildActivityFilters,
  buildAttentionItems,
  formatDayMonth,
  formatRelativeDay,
  getUpcomingAppointments,
  groupActivityByYear,
  type PatientHomeActivityKind,
  type PatientHomeActivityPillTone,
} from "@/components/tenant/features/patient-portal/patient-home.helpers";
import { getAppointmentProgress } from "@/components/tenant/features/patient-portal/patient-appointment-progress.helpers";
import {
  Eyebrow,
  HeroCard,
  PortalCard,
  PortalTile,
  StatusSteps,
} from "@/components/tenant/features/patient-portal/mobile/portal-mobile-ui";
import {
  PORTAL_CHIP_ACTIVE,
  PORTAL_CHIP_CLASS,
  PORTAL_CHIP_IDLE,
  PORTAL_VIEWS,
  PortalDesktopShell,
  PortalPharmacyLink,
  PortalTabBar,
  isPortalViewId,
  type PortalViewId,
} from "@/components/tenant/features/patient-portal/desktop/portal-desktop-ui";
import { PatientEMRPage } from "@/components/tenant/features/patient-portal/PatientEMRPage";
import { PortalClinicHistory } from "@/components/tenant/features/patient-portal/PortalClinicHistory";
import { PortalExternalLabReportUpload } from "@/components/tenant/features/patient-portal/PortalExternalLabReportUpload";
import { PatientChatPage } from "@/components/tenant/features/patient-portal/PatientChatPage";
import { formatCurrencyAmount } from "@/lib/currency-format";
import { patientPortalRoutes } from "@/lib/patient-portal-paths";
import { markToneClass } from "@/components/tenant/features/patient-portal/desktop/portal-rail";
import { PortalUnreadBadge } from "@/components/tenant/features/patient-portal/desktop/portal-desktop-ui";
import { useLiveChatUnreadCount } from "@/hooks/useLiveChatUnreadCount";

const REGISTER_PAGE_SIZE = 12;

/* Category chip styles mirror the reference's .cat variants, remapped to the
   portal palette (brand teal instead of plum, amber instead of gold). */
const categoryConfig: Record<
  PatientHomeActivityKind,
  { label: string; icon: typeof CalendarDays; chip: string }
> = {
  consultation: {
    label: "Consult",
    icon: Stethoscope,
    chip: "bg-[#eaf6fb] text-[var(--brand-primary-hover)] dark:bg-[var(--brand-primary)]/15 dark:text-[#7cc7e0]",
  },
  prescription: {
    label: "Rx",
    icon: Pill,
    chip: "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
  },
  report: {
    label: "Report",
    icon: FileText,
    chip: "bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300",
  },
  document: {
    label: "Document",
    icon: FileText,
    chip: "bg-gray-100 text-gray-700 dark:bg-zinc-800 dark:text-zinc-300",
  },
  procedure: {
    label: "Procedure",
    icon: Sparkles,
    chip: "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300",
  },
  communication: {
    label: "Message",
    icon: PhoneCall,
    chip: "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
  },
  payment: {
    label: "Payment",
    icon: CreditCard,
    chip: "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  },
};

const pillToneClass: Record<PatientHomeActivityPillTone, string> = {
  brand:
    "bg-[#eaf6fb] text-[var(--brand-primary-hover)] dark:bg-[var(--brand-primary)]/15 dark:text-[#7cc7e0]",
  good: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  warn: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
  gold: "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  neutral: "bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-300",
};

function PatientHomeSkeleton() {
  return (
    <div>
      <Skeleton className="h-[82px] w-full rounded-none" />
      <div className="mx-auto grid max-w-7xl gap-5 px-4 py-5 sm:px-6 lg:px-8 min-[940px]:grid-cols-[320px_1fr]">
        <div className="flex flex-col gap-3.5">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-32 rounded-[14px]" />
          ))}
        </div>
        <div className="flex flex-col gap-3.5">
          <Skeleton className="h-40 rounded-[14px]" />
          <Skeleton className="h-9 w-2/3 rounded-full" />
          <Skeleton className="h-96 rounded-[14px]" />
        </div>
      </div>
    </div>
  );
}

export function PatientHomePage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { portalData, loading, healthRecords } = usePatientPortalData();
  // Phones have no sub-nav, so the storefront's way in is a Home tile — shown
  // only while the clinic's storefront is open.
  const storefront = usePatientStorefront(searchParams.get("tenantSlug"));
  const storefrontOpen =
    storefront.status === "ready" && storefront.storefront.enabled;

  /*
   * Home is the portal's one screen: the chip row picks what its right-hand
   * column shows - the register (All or one kind of it), the EMR, or
   * Messages - without leaving the page. `?view=` opens it on a chip, for the
   * links back from detail pages.
   */
  const requestedView = searchParams.get("view");
  const unreadMessages = useLiveChatUnreadCount("patient");
  const [view, setView] = useState<PortalViewId>(
    isPortalViewId(requestedView) ? requestedView : "all",
  );
  const activityFilter: PatientHomeActivityKind | "all" =
    view === "emr" || view === "messages" ? "all" : view;
  const [registerLimit, setRegisterLimit] = useState(REGISTER_PAGE_SIZE);
  const [openRowId, setOpenRowId] = useState<string | null>(null);
  const [closedYears, setClosedYears] = useState<string[]>([]);

  const { patient, appointments, invoices, clinics } = portalData;

  const preferredTenantSlug = searchParams.get("tenantSlug");
  const preferredClinicName =
    clinics.find((clinic) => clinic.slug === preferredTenantSlug)?.name ?? null;
  const patientBookPath = preferredTenantSlug
    ? `${patientPortalRoutes.book}?tenantSlug=${encodeURIComponent(preferredTenantSlug)}`
    : patientPortalRoutes.book;

  const upcomingAppointments = useMemo(
    () => getUpcomingAppointments(appointments, preferredClinicName),
    [appointments, preferredClinicName],
  );
  const nextAppointment = upcomingAppointments[0] ?? null;
  const nextMeetingJoinUrl = nextAppointment?.meeting?.joinUrl ?? null;

  /**
   * The mobile hero pairs with a live stepper. Reuses the same progress helper as
   * the appointment detail screen so the two never disagree about which stage a
   * visit is in.
   */
  const nextAppointmentProgress = useMemo(
    () =>
      getAppointmentProgress({
        appointmentStatus: nextAppointment?.status ?? "",
        clinicStatus: nextAppointment?.clinicStatus ?? null,
        invoiceStatus:
          invoices.find(
            (invoice) => invoice.appointmentId === nextAppointment?.id,
          )?.status ?? null,
      }),
    [nextAppointment, invoices],
  );

  const attentionItems = useMemo(
    () =>
      buildAttentionItems(portalData, {
        invoices: patientPortalRoutes.invoices,
        appointments: patientPortalRoutes.appointments,
        prescriptions: patientPortalRoutes.prescriptions,
        records: patientPortalRoutes.records,
        book: patientBookPath,
      }),
    [portalData, patientBookPath],
  );

  const activityEvents = useMemo(
    () =>
      buildActivityFeed(
        portalData,
        {
          appointments: patientPortalRoutes.appointments,
          invoices: patientPortalRoutes.invoices,
          prescriptions: patientPortalRoutes.prescriptions,
          records: patientPortalRoutes.records,
        },
        formatCurrencyAmount,
        healthRecords.flatMap((record) => record.journey.records),
      ),
    [portalData, healthRecords],
  );
  const activityFilters = useMemo(
    () => buildActivityFilters(activityEvents),
    [activityEvents],
  );
  const filteredActivity = useMemo(
    () =>
      activityFilter === "all"
        ? activityEvents
        : activityEvents.filter((event) => event.kind === activityFilter),
    [activityEvents, activityFilter],
  );
  const registerGroups = useMemo(
    () => groupActivityByYear(filteredActivity.slice(0, registerLimit)),
    [filteredActivity, registerLimit],
  );
  /** Header counts describe the whole year, not just the rows currently revealed. */
  const yearTotals = useMemo(
    () =>
      new Map(
        groupActivityByYear(filteredActivity).map((group) => [
          group.year,
          group.events.length,
        ]),
      ),
    [filteredActivity],
  );

  const toggleYear = (year: string) =>
    setClosedYears((years) =>
      years.includes(year)
        ? years.filter((entry) => entry !== year)
        : [...years, year],
    );

  if (loading && !patient.name) {
    return <PatientHomeSkeleton />;
  }

  return (
    <>
      {/* ══ Mobile home (klinivate-patient-portal.html mockup) ══
          A phone-first stack: next appointment as the hero, live progress on it,
          anything needing attention, then the six destinations as a tile grid.
          The desktop register below is untouched. */}
      <div className="min-h-full bg-[var(--journey-canvas)] pb-[calc(96px+env(safe-area-inset-bottom))] lg:hidden">
        <div className="px-[18px] pt-[18px]">
          {nextAppointment ? (
            <HeroCard
              eyebrow="Next appointment"
              title={`${nextAppointment.doctorName} · ${nextAppointment.department}`}
              subtitle={nextAppointment.clinicName}
              meta={`${formatRelativeDay(nextAppointment.date)} · ${formatDayMonth(nextAppointment.date)} · ${nextAppointment.time}`}
              pill={nextAppointment.status}
              onClick={() =>
                router.push(
                  `${patientPortalRoutes.appointments}/${nextAppointment.id}`,
                )
              }
            />
          ) : (
            <PortalCard>
              <Eyebrow>Next appointment</Eyebrow>
              <p className="text-[0.84375rem] text-[var(--journey-ink-soft)]">
                Nothing booked yet.
              </p>
              <button
                type="button"
                className="mt-3 w-full rounded-[12px] bg-[var(--brand-primary)] py-3 text-[0.9375rem] text-white"
                style={{ fontWeight: 600 }}
                onClick={() => router.push(patientBookPath)}
              >
                Book an appointment
              </button>
            </PortalCard>
          )}

          {nextAppointment && (
            <PortalCard>
              <Eyebrow>Visit progress</Eyebrow>
              <div
                className="text-[0.90625rem] text-[var(--journey-ink)]"
                style={{ fontWeight: 600 }}
              >
                {nextAppointment.type} consultation
              </div>
              <StatusSteps
                steps={nextAppointmentProgress.steps.map((step, index) => ({
                  label: step.label,
                  done: index <= nextAppointmentProgress.currentIndex,
                }))}
              />
              {nextMeetingJoinUrl && (
                <button
                  type="button"
                  className="mt-3.5 w-full rounded-[12px] border-[1.5px] border-[var(--brand-primary)] py-2.5 text-[0.8125rem] text-[var(--brand-primary)]"
                  style={{ fontWeight: 600 }}
                  onClick={() =>
                    window.open(
                      nextMeetingJoinUrl,
                      "_blank",
                      "noopener,noreferrer",
                    )
                  }
                >
                  Join video consultation
                </button>
              )}
            </PortalCard>
          )}

          {/* Safety and billing alerts stay on the phone — they are the one thing
              a patient must not have to go looking for. */}
          {attentionItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => router.push(item.href)}
              className={`mb-2.5 flex w-full items-center gap-2.5 rounded-[12px] border px-[13px] py-[11px] text-left text-[0.78125rem] ${
                item.tone === "critical"
                  ? "border-[var(--journey-red)]/30 bg-[var(--journey-red-tint)] text-[var(--journey-red)]"
                  : "border-[var(--brand-accent)]/30 bg-[var(--gold-soft)] text-[var(--gold-foreground)]"
              }`}
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1">
                <b style={{ fontWeight: 600 }}>{item.title}</b>
                {item.detail ? ` · ${item.detail}` : ""}
              </span>
              <span
                className="shrink-0 text-[0.6875rem]"
                style={{ fontWeight: 600 }}
              >
                {item.actionLabel}
              </span>
            </button>
          ))}

          <div className="mt-3.5 grid grid-cols-2 gap-3">
            <PortalTile
              icon={<CalendarDays className="h-5 w-5" />}
              title="Appointments"
              subtitle="Book, reschedule or cancel"
              tone="plum"
              onClick={() => router.push(patientPortalRoutes.appointments)}
            />
            <PortalTile
              icon={<FileText className="h-5 w-5" />}
              title="Prescriptions"
              subtitle="Issued by your care team"
              tone="slate"
              onClick={() => router.push(patientPortalRoutes.prescriptions)}
            />
            <PortalTile
              icon={<FlaskConical className="h-5 w-5" />}
              title="Medical records"
              subtitle="Reports, results & documents"
              tone="gold"
              onClick={() => router.push(patientPortalRoutes.records)}
            />
            <PortalTile
              icon={<Pill className="h-5 w-5" />}
              title="Medications"
              subtitle="Your current medicines"
              tone="green"
              onClick={() =>
                router.push(`${patientPortalRoutes.emr}?tab=medications`)
              }
            />
            <PortalTile
              icon={<Receipt className="h-5 w-5" />}
              title="Invoices"
              subtitle="Bills and payment status"
              tone="slate"
              onClick={() => router.push(patientPortalRoutes.invoices)}
            />
            <PortalTile
              icon={<MessageCircle className="h-5 w-5" />}
              title="Chat"
              subtitle="Message your clinic team"
              tone="plum"
              onClick={() => router.push(patientPortalRoutes.chat)}
            />
            {storefrontOpen ? (
              <PortalTile
                icon={<ShoppingBag className="h-5 w-5" />}
                title="Order medicines"
                subtitle="Over-the-counter, from the pharmacy"
                tone="green"
                onClick={() => router.push(patientPortalRoutes.pharmacy)}
              />
            ) : null}
          </div>
        </div>
      </div>

      {/* ══ Desktop ══
          The identity band, page background and footer are the
          shell's — every tab renders the same ones, so Home cannot drift from
          the rest of the portal. */}
      <PortalDesktopShell sectionNav={false}>
        {/* The rail and the health journey are the shell's, so every tab
            shows them. Below them: the views as in-place filters, then the
            selected view. */}
        <PortalTabBar>
          {PORTAL_VIEWS.map((option) => {
            const active = view === option.id;
            const count = activityFilters.find(
              (filter) => filter.id === option.id,
            )?.count;
            const unread = option.id === "messages" ? unreadMessages : 0;
            return (
              <button
                key={option.id}
                aria-pressed={active}
                className={`${PORTAL_CHIP_CLASS} ${active ? PORTAL_CHIP_ACTIVE : PORTAL_CHIP_IDLE}`}
                style={{ fontWeight: 500 }}
                onClick={() => {
                  setView(option.id);
                  setRegisterLimit(REGISTER_PAGE_SIZE);
                  setOpenRowId(null);
                }}
              >
                <option.icon className="h-3.5 w-3.5" />
                {option.label}
                {count === undefined ? null : (
                  <span className="text-[0.625rem] opacity-70">{count}</span>
                )}
                <PortalUnreadBadge count={unread} onBrand={active} />
              </button>

            );
          })}
          <PortalPharmacyLink />
        </PortalTabBar>

        {/* The selected view: the register (reference .register), the EMR
              or Messages. */}
        {view === "emr" ? (
          <PatientEMRPage embedded />
        ) : view === "messages" ? (
          <div className="h-[calc(100vh-var(--portal-chrome-h,0px)-var(--portal-page-topbar-h,0px)-96px)] min-h-[480px] overflow-hidden rounded-[14px] border border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            <PatientChatPage embedded />
          </div>
        ) : (
          <>
          {/* The clinic's AI history and advised plans, above everything. */}
          {view === "all" ? <PortalClinicHistory /> : null}
          {/* A report from another lab, for the clinic to check and add —
              under Reports, where lab reports are (user request 26-10-2026). */}
          {view === "report" ? <PortalExternalLabReportUpload /> : null}
          <div className="overflow-hidden rounded-[14px] border border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            {activityEvents.length === 0 && (
              <div className="px-[18px] py-10 text-center">
                <p className="text-[0.8125rem] text-gray-500 dark:text-zinc-400">
                  Your visits, prescriptions, reports and payments will appear
                  here.
                </p>
              </div>
            )}

            {activityEvents.length > 0 && filteredActivity.length === 0 && (
              <div className="px-[18px] py-10 text-center">
                <p className="text-[0.8125rem] text-gray-500 dark:text-zinc-400">
                  Nothing recorded under this filter yet.
                </p>
              </div>
            )}

            {registerGroups.map((group) => {
              const closed = closedYears.includes(group.year);
              return (
                <div key={group.year}>
                  <button
                    className="flex w-full select-none items-center gap-2.5 border-t border-gray-200 bg-[#eef1f5] px-[18px] py-2.5 text-left text-[0.75rem] uppercase tracking-[1.3px] text-gray-700 first:border-t-0 dark:border-zinc-800 dark:bg-zinc-800/60 dark:text-zinc-200"
                    style={{ fontWeight: 600 }}
                    onClick={() => toggleYear(group.year)}
                    aria-expanded={!closed}
                  >
                    {group.year}
                    <span
                      className="text-[0.6875rem] normal-case tracking-[0.3px] text-gray-500 dark:text-zinc-400"
                      style={{ fontWeight: 400 }}
                    >
                      {yearTotals.get(group.year) ?? group.events.length} record
                      {(yearTotals.get(group.year) ?? group.events.length) === 1
                        ? ""
                        : "s"}
                    </span>
                    <ChevronDown
                      className={`ml-auto h-3.5 w-3.5 text-gray-400 transition-transform ${closed ? "-rotate-90" : ""}`}
                    />
                  </button>

                  {!closed &&
                    group.events.map((event) => {
                      const config = categoryConfig[event.kind];
                      const CategoryIcon = config.icon;
                      const open = openRowId === event.id;
                      const expandable = Boolean(
                        event.detail || event.pills.length > 0,
                      );

                      return (
                        <div
                          key={event.id}
                          className="border-t border-gray-100 dark:border-zinc-800/60"
                        >
                          <button
                            className={`grid w-full grid-cols-[74px_1fr_auto_20px] items-center gap-2.5 px-[18px] py-2.5 text-left text-[0.8125rem] transition-colors sm:grid-cols-[88px_118px_1fr_auto_22px] ${
                              open
                                ? "bg-[#eaf6fb] dark:bg-[var(--brand-primary)]/10"
                                : "hover:bg-gray-50 dark:hover:bg-zinc-800/40"
                            }`}
                            onClick={() =>
                              expandable
                                ? setOpenRowId(open ? null : event.id)
                                : event.href
                                  ? router.push(event.href)
                                  : undefined
                            }
                            aria-expanded={expandable ? open : undefined}
                          >
                            {/* Date and time: the list runs newest first by
                                both (27-10-2026). */}
                            <span className="flex flex-col text-[0.71875rem] leading-tight text-gray-500 tabular-nums dark:text-zinc-400">
                              <span>{formatDayMonth(event.date)}</span>
                              {formatActivityTime(event.time) ? (
                                <span className="text-[0.65625rem] opacity-80">
                                  {formatActivityTime(event.time)}
                                </span>
                              ) : null}
                            </span>
                            <span
                              className={`hidden w-fit items-center gap-[5px] rounded-[11px] px-2.5 py-[3px] text-[0.65625rem] sm:inline-flex ${config.chip}`}
                              style={{ fontWeight: 600 }}
                            >
                              <CategoryIcon className="h-2.5 w-2.5" />
                              {config.label}
                            </span>
                            <span
                              className="min-w-0 truncate text-gray-900 dark:text-white"
                              style={{ fontWeight: 500 }}
                            >
                              {event.title}
                            </span>
                            <span
                              className={`whitespace-nowrap text-[0.65625rem] ${markToneClass[event.outcomeTone]}`}
                              style={{ fontWeight: 600 }}
                            >
                              {event.outcome}
                            </span>
                            <ChevronDown
                              className={`h-3 w-3 text-gray-400 transition-transform ${open ? "rotate-180" : ""} ${expandable ? "" : "opacity-0"}`}
                            />
                          </button>

                          {open && expandable && (
                            <div className="bg-gray-50/70 px-[18px] pb-[15px] pt-1 text-[0.8125rem] leading-[1.6] text-gray-600 sm:pl-[116px] dark:bg-zinc-800/30 dark:text-zinc-300">
                              <p className="text-[0.71875rem] text-gray-500 dark:text-zinc-400">
                                {event.meta}
                              </p>
                              {event.detail && (
                                <p className="mt-1">{event.detail}</p>
                              )}
                              {event.pills.length > 0 && (
                                <div className="mt-1.5 flex flex-wrap gap-1.5">
                                  {event.pills.map((pill) => (
                                    <span
                                      key={pill.label}
                                      className={`inline-flex items-center rounded-[12px] px-2.5 py-[3px] text-[0.65625rem] ${pillToneClass[pill.tone]}`}
                                      style={{ fontWeight: 500 }}
                                    >
                                      {pill.label}
                                    </span>
                                  ))}
                                </div>
                              )}
                              {event.fileUrl ? (
                                <div className="mt-2 flex items-center gap-4">
                                  <a
                                    href={event.fileUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[0.6875rem] text-[var(--brand-primary)] hover:underline"
                                    style={{ fontWeight: 600 }}
                                  >
                                    View →
                                  </a>
                                  <a
                                    href={event.fileUrl}
                                    download
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-[0.6875rem] text-[var(--brand-primary)] hover:underline"
                                    style={{ fontWeight: 600 }}
                                  >
                                    <Download className="h-3 w-3" />
                                    Download
                                  </a>
                                </div>
                              ) : event.href ? (
                                <button
                                  className="mt-2 text-[0.6875rem] text-[var(--brand-primary)] hover:underline"
                                  style={{ fontWeight: 600 }}
                                  onClick={() => router.push(event.href)}
                                >
                                  Open record →
                                </button>
                              ) : null}
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              );
            })}

            {filteredActivity.length > registerLimit && (
              <button
                className="w-full border-t border-gray-200 py-2.5 text-[0.6875rem] text-[var(--brand-primary)] transition-colors hover:bg-gray-50 dark:border-zinc-800 dark:hover:bg-zinc-800/40"
                style={{ fontWeight: 600 }}
                onClick={() =>
                  setRegisterLimit((limit) => limit + REGISTER_PAGE_SIZE)
                }
              >
                Show{" "}
                {Math.min(
                  REGISTER_PAGE_SIZE,
                  filteredActivity.length - registerLimit,
                )}{" "}
                more
              </button>
            )}
          </div>
          </>
        )}
      </PortalDesktopShell>
    </>
  );
}
