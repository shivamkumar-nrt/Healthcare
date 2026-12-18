"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Clock, Video, MapPin, Building2, Stethoscope } from "lucide-react";
import { usePatientPortalData } from "@/components/tenant/features/patient-portal/patient-portal-context";
import {
  Eyebrow,
  KvRow,
  PortalBadge,
  PortalBody,
  PortalCard,
  PortalEmpty,
  PortalPageHead,
} from "@/components/tenant/features/patient-portal/mobile/portal-mobile-ui";
import {
  PORTAL_MARK_TONE,
  PortalCategoryTag,
  PortalChips,
  PortalDesktopShell,
  PortalRegister,
  PortalRegisterEmpty,
  PortalRegisterRow,
  PortalSearch,
} from "@/components/tenant/features/patient-portal/desktop/portal-desktop-ui";
import { patientPortalRoutes } from "@/lib/patient-portal-paths";
import type { PatientPortalAppointment } from "@/services/patient-portal.service";
import { portalAppointmentStatusLabel } from "@/components/tenant/features/patient-portal/patient-appointment-progress.helpers";

/** The register's right-hand marker, coloured the way Home colours outcomes. */
const statusMarkTone: Record<string, string> = {
  Upcoming: PORTAL_MARK_TONE.neutral,
  Completed: PORTAL_MARK_TONE.good,
  Cancelled: PORTAL_MARK_TONE.critical,
};

export function PatientAppointmentsPage() {
  const router = useRouter();
  const { portalData } = usePatientPortalData();
  const { appointments } = portalData;
  const [activeTab, setActiveTab] = useState("all");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const tabs = [
    { id: "all", label: "All", count: appointments.length },
    {
      id: "upcoming",
      label: "Upcoming",
      count: appointments.filter((a) => a.status === "Upcoming").length,
    },
    {
      id: "completed",
      label: "Completed",
      count: appointments.filter((a) => a.status === "Completed").length,
    },
    {
      id: "cancelled",
      label: "Cancelled",
      count: appointments.filter((a) => a.status === "Cancelled").length,
    },
  ];

  const filtered = appointments
    .filter(
      (a) =>
        activeTab === "all" ||
        a.status === tabs.find((t) => t.id === activeTab)?.label,
    )
    .filter(
      (a) =>
        search === "" ||
        a.doctorName.toLowerCase().includes(search.toLowerCase()) ||
        a.clinicName.toLowerCase().includes(search.toLowerCase()) ||
        a.department.toLowerCase().includes(search.toLowerCase()),
    )
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const upcoming = appointments
    .filter((apt) => apt.status === "Upcoming")
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  const past = appointments
    .filter((apt) => apt.status !== "Upcoming")
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const formatWhen = (apt: PatientPortalAppointment) =>
    `${new Date(apt.date).toLocaleDateString("en-IN", {
      weekday: "short",
      day: "2-digit",
      month: "short",
    })} · ${apt.time}`;

  return (
    <>
      {/* ══ Mobile appointments (mockup screen 6) ══ */}
      <div className="min-h-full bg-[var(--journey-canvas)] lg:hidden">
        <PortalPageHead
          title="Appointments"
          backHref={patientPortalRoutes.home}
        />
        <PortalBody>
          {upcoming.length === 0 && (
            <PortalEmpty>You have no upcoming appointments.</PortalEmpty>
          )}

          {upcoming.map((apt) => (
            <PortalCard key={apt.id} accent>
              <div className="mb-2 flex items-start justify-between gap-2">
                <span
                  className="min-w-0 text-[0.875rem] text-[var(--journey-ink)]"
                  style={{ fontWeight: 600 }}
                >
                  {apt.doctorName} · {apt.department}
                </span>
                <PortalBadge tone="ok">
                  {portalAppointmentStatusLabel(apt)}
                </PortalBadge>
              </div>
              <KvRow label="When" value={formatWhen(apt)} />
              <KvRow label="Where" value={apt.clinicName} />
              <KvRow label="Type" value={apt.type} />

              <div className="mt-2.5 flex gap-2.5">
                <button
                  type="button"
                  className="flex-1 rounded-[12px] border-[1.5px] border-[var(--brand-primary)] py-2.5 text-[0.8125rem] text-[var(--brand-primary)] disabled:opacity-50"
                  style={{ fontWeight: 600 }}
                  disabled={!apt.canReschedule}
                  onClick={() =>
                    router.push(`${patientPortalRoutes.appointments}/${apt.id}`)
                  }
                >
                  Reschedule
                </button>
                <button
                  type="button"
                  className="flex-1 rounded-[12px] border-[1.5px] border-[var(--journey-line)] py-2.5 text-[0.8125rem] text-[var(--journey-ink-soft)]"
                  style={{ fontWeight: 600 }}
                  onClick={() =>
                    router.push(`${patientPortalRoutes.appointments}/${apt.id}`)
                  }
                >
                  Manage
                </button>
              </div>
            </PortalCard>
          ))}

          <button
            type="button"
            className="mb-3 w-full rounded-[12px] bg-[var(--brand-primary)] py-[15px] text-[0.96875rem] text-white"
            style={{ fontWeight: 600 }}
            onClick={() => router.push(patientPortalRoutes.book)}
          >
            Book a new appointment
          </button>

          {past.length > 0 && (
            <>
              <Eyebrow className="mb-2 mt-5">Past</Eyebrow>
              {past.map((apt) => (
                <PortalCard
                  key={apt.id}
                  onClick={() =>
                    router.push(`${patientPortalRoutes.appointments}/${apt.id}`)
                  }
                >
                  <KvRow
                    label={`${new Date(apt.date).toLocaleDateString("en-IN", {
                      day: "2-digit",
                      month: "short",
                    })} · ${apt.doctorName}`}
                    value={portalAppointmentStatusLabel(apt)}
                  />
                </PortalCard>
              ))}
            </>
          )}
        </PortalBody>
      </div>

      {/* ══ Desktop — the portal's shared shell, register and chips ══ */}
      <PortalDesktopShell eyebrow="Appointments">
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
            placeholder="Search doctor, clinic…"
          />
        </div>

        <PortalRegister>
          {filtered.length === 0 && (
            <PortalRegisterEmpty>
              {appointments.length === 0
                ? "Your visits will appear here once you book one."
                : "No appointments under this filter."}
            </PortalRegisterEmpty>
          )}

          {filtered.map((apt: PatientPortalAppointment) => {
            const dateObj = new Date(apt.date);
            const open = openId === apt.id;
            return (
              <PortalRegisterRow
                key={apt.id}
                date={dateObj.toLocaleDateString("en-IN", {
                  day: "2-digit",
                  month: "short",
                })}
                category={
                  <PortalCategoryTag
                    tone="consult"
                    icon={apt.type === "Video" ? Video : Stethoscope}
                  >
                    {apt.type === "Video" ? "Video" : "Consult"}
                  </PortalCategoryTag>
                }
                title={`${apt.doctorName} · ${apt.department}`}
                marker={
                  <span
                    className={
                      statusMarkTone[apt.status] ?? PORTAL_MARK_TONE.neutral
                    }
                    style={{ fontWeight: 600 }}
                  >
                    {portalAppointmentStatusLabel(apt)}
                  </span>
                }
                open={open}
                expandable
                onClick={() => setOpenId(open ? null : apt.id)}
              >
                <p className="text-[0.71875rem] text-gray-500 dark:text-zinc-400">
                  {formatWhen(apt)} · {apt.clinicName}
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    {apt.type === "Video" ? (
                      <Video className="h-3 w-3" />
                    ) : (
                      <MapPin className="h-3 w-3" />
                    )}
                    {apt.type}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" /> {apt.time}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Building2 className="h-3 w-3" /> {apt.clinicName}
                  </span>
                </p>
                <div className="mt-2 flex flex-wrap gap-3">
                  <button
                    className="text-[0.6875rem] text-[var(--brand-primary)] hover:underline"
                    style={{ fontWeight: 600 }}
                    onClick={() =>
                      router.push(
                        `${patientPortalRoutes.appointments}/${apt.id}`,
                      )
                    }
                  >
                    Open appointment →
                  </button>
                  {apt.canReschedule && (
                    <button
                      className="text-[0.6875rem] text-gray-500 hover:underline dark:text-zinc-400"
                      style={{ fontWeight: 600 }}
                      onClick={() =>
                        router.push(
                          `${patientPortalRoutes.appointments}/${apt.id}`,
                        )
                      }
                    >
                      Reschedule
                    </button>
                  )}
                </div>
              </PortalRegisterRow>
            );
          })}
        </PortalRegister>
      </PortalDesktopShell>
    </>
  );
}
