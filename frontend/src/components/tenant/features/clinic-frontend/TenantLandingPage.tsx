"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Award,
  Baby,
  Bone,
  Brain,
  Calendar,
  CalendarHeart,
  Clock,
  Heart,
  Mail,
  MapPin,
  Navigation,
  Phone,
  Quote,
  Shield,
  Sparkles,
  Star,
  Stethoscope,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import "@/styles/clinic-site.css";
import BurnText from "@/components/marketing/BurnText";
import { Button } from "@/components/ui/button";
import { ImageWithFallback } from "@/components/tenant/features/clinic-frontend/components/ImageWithFallback";
import { useClinicInfo } from "@/components/tenant/features/clinic-frontend/TenantFrontendLayout";
import {
  buildDirectionsUrl,
  ensureDoctorDisplayName,
  type PublicDoctorListItem,
} from "@/services/clinic-public.service";
import {
  DEFAULT_CMS_LANDING,
  getCmsSection,
  type AboutContent,
  type CmsLandingResponse,
  type CtaContent,
  type DoctorsContent,
  type HeroContent,
  type ServicesContent,
  type TestimonialsContent,
} from "@/services/cms-landing.service";

/*
 * The clinic's public home page.
 *
 * Every word comes from the clinic's CMS (Website › Landing) and each section
 * honours its on/off switch there; doctors, address, phone and hours come from
 * the clinic's own records. Colours follow the clinic's brand.
 */

const iconMap: Record<string, LucideIcon> = {
  Heart,
  Brain,
  Bone,
  Baby,
  Stethoscope,
  Sparkles,
  Shield,
  Calendar,
  Users,
  Clock,
};

/** The colour each CMS service card picked, as a soft warm tint. */
const serviceTint: Record<string, string> = {
  red: "#ef4444",
  pink: "#ec4899",
  orange: "#f97316",
  blue: "#3b82f6",
  purple: "#a855f7",
  teal: "#14b8a6",
  green: "#22c55e",
  amber: "#f59e0b",
};

const WARM_BG = "color-mix(in srgb, var(--brand-primary) 6%, #fffaf5)";
const brandTint = (pct: number) =>
  `color-mix(in srgb, var(--brand-primary) ${pct}%, transparent)`;

function SectionIntro({
  badge,
  title,
  description,
  align = "center",
}: {
  badge?: string;
  title: string;
  description?: string;
  align?: "center" | "left";
}) {
  return (
    <div className={align === "center" ? "mx-auto max-w-2xl text-center" : "max-w-2xl"}>
      {badge && (
        <span
          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
          style={{ backgroundColor: brandTint(10), color: "var(--brand-primary)" }}
        >
          <Heart className="h-3 w-3" />
          {badge}
        </span>
      )}
      <h2 className="mt-4 text-3xl font-bold tracking-tight text-gray-900 md:text-4xl dark:text-white">
        {title}
      </h2>
      {description && (
        <p className="mt-4 text-lg leading-relaxed text-gray-600 dark:text-zinc-400">
          {description}
        </p>
      )}
    </div>
  );
}

export function TenantLandingPage({
  doctors,
  landing = DEFAULT_CMS_LANDING,
}: {
  doctors: PublicDoctorListItem[];
  landing?: CmsLandingResponse;
}) {
  const router = useRouter();
  const clinic = useClinicInfo();
  const heroSection = getCmsSection<HeroContent>(landing, "hero");
  const servicesSection = getCmsSection<ServicesContent>(landing, "services");
  const doctorsSection = getCmsSection<DoctorsContent>(landing, "doctors");
  const aboutSection = getCmsSection<AboutContent>(landing, "about");
  const testimonialsSection = getCmsSection<TestimonialsContent>(landing, "testimonials");
  const ctaSection = getCmsSection<CtaContent>(landing, "cta");
  const hero = heroSection.content;
  const services = servicesSection.content;
  const doctorsContent = doctorsSection.content;
  const about = aboutSection.content;
  const testimonials = testimonialsSection.content;
  const cta = ctaSection.content;

  const featuredDoctors = useMemo(() => {
    const featuredIds = doctorsContent.featuredDoctorIds ?? [];
    if (!featuredIds.length) return doctors;
    const featured = featuredIds
      .map((id) => doctors.find((doctor) => doctor.id === id))
      .filter((doctor): doctor is PublicDoctorListItem => Boolean(doctor));
    return [...featured, ...doctors.filter((doctor) => !featuredIds.includes(doctor.id))];
  }, [doctors, doctorsContent.featuredDoctorIds]);

  const phone = clinic.phone || cta.phone || "";
  const bookAppointment = (doctorId?: string) =>
    router.push(
      doctorId
        ? `/book-appointment?doctor=${doctorId}&restart=1`
        : "/book-appointment?restart=1",
    );

  return (
    <div className="clinic-site bg-white dark:bg-gray-950">
      {/* ── Hero ─────────────────────────────────────────────── */}
      {heroSection.enabled && (
        <section className="relative">
          <div className="relative min-h-[560px] overflow-hidden md:min-h-[620px]">
            <ImageWithFallback
              src={hero.heroImage}
              alt={hero.heroImageAlt || clinic.name}
              className="absolute inset-0 h-full w-full object-cover"
            />
            {/* Warm wash so the text stays readable over any photo */}
            <div
              className="absolute inset-0"
              style={{
                background:
                  "linear-gradient(90deg, #fffaf5 0%, rgba(255,250,245,0.94) 38%, rgba(255,250,245,0.55) 62%, rgba(255,250,245,0.05) 100%)",
              }}
            />
            <div className="relative mx-auto flex min-h-[560px] max-w-7xl items-center px-4 pb-28 pt-16 sm:px-6 md:min-h-[620px] lg:px-8">
              <div className="max-w-xl">
                {hero.badge && (
                  <span
                    className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--cs-line)] bg-white/80 px-3 py-1.5 font-mono text-[11px] font-medium uppercase tracking-wider"
                    style={{ color: "var(--brand-primary)" }}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {hero.badge}
                  </span>
                )}
                <h1 className="mt-5 font-display text-4xl font-semibold leading-[1.05] tracking-[-0.03em] text-gray-900 md:text-5xl lg:text-6xl">
                  <BurnText text={String(hero.title)} />{" "}
                  <span style={{ color: "var(--brand-primary)" }}>{hero.titleHighlight}</span>
                </h1>
                {hero.subtitle && (
                  <p className="mt-5 text-lg leading-relaxed text-gray-700">{hero.subtitle}</p>
                )}
                <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                  <Button
                    size="lg"
                    className="rounded-sm bg-stone-900 px-7 text-white hover:bg-[var(--brand-primary)]"
                    onClick={() => bookAppointment()}
                  >
                    <CalendarHeart className="mr-2 h-4 w-4" />
                    {hero.ctaPrimary}
                  </Button>
                  <Button
                    size="lg"
                    variant="outline"
                    className="rounded-sm border-gray-300 bg-white/80 px-7"
                    onClick={() => router.push("/doctors")}
                  >
                    {hero.ctaSecondary}
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                </div>
                {hero.stats?.length > 0 && (
                  <dl className="mt-10 flex flex-wrap gap-x-8 gap-y-4">
                    {hero.stats.map((stat) => (
                      <div key={stat.id || stat.label}>
                        <dt className="sr-only">{stat.label}</dt>
                        <dd className="font-display text-3xl font-semibold tracking-tight text-gray-900">{stat.value}</dd>
                        <dd className="font-mono text-[11px] uppercase tracking-wider text-gray-500">{stat.label}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            </div>
          </div>

          {/* Quick booking + reach-us cards, overlapping the hero */}
          <div className="relative z-10 mx-auto -mt-20 max-w-7xl px-4 sm:px-6 lg:px-8">
            <QuickBooking doctors={doctors} onBook={bookAppointment} phone={phone} hours={clinic.hours} />
          </div>
        </section>
      )}

      {!heroSection.enabled && (
        <div className="mx-auto max-w-7xl px-4 pt-10 sm:px-6 lg:px-8">
          <QuickBooking doctors={doctors} onBook={bookAppointment} phone={phone} hours={clinic.hours} />
        </div>
      )}

      {/* ── Departments ──────────────────────────────────────── */}
      {servicesSection.enabled && services.items?.length > 0 && (
        <section id="services" className="py-20 md:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <SectionIntro badge={services.badge} title={services.title} description={services.description} />
            <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {services.items.map((dept) => {
                const Icon = iconMap[dept.icon] || Heart;
                const tint = serviceTint[dept.color] || "var(--brand-primary)";
                return (
                  <div
                    key={dept.id || dept.name}
                    className="group rounded-3xl border border-gray-100 bg-white p-7 shadow-sm transition-all hover:-translate-y-1 hover:shadow-xl hover:shadow-gray-200/60 dark:border-zinc-800 dark:bg-gray-900"
                  >
                    <div
                      className="flex h-14 w-14 items-center justify-center rounded-2xl"
                      style={{
                        backgroundColor: `color-mix(in srgb, ${tint} 12%, white)`,
                        color: tint,
                      }}
                    >
                      <Icon className="h-6 w-6" />
                    </div>
                    <h3 className="mt-5 text-lg font-semibold text-gray-900 dark:text-white">{dept.name}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-gray-600 dark:text-zinc-400">{dept.description}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* ── Doctors ──────────────────────────────────────────── */}
      {doctorsSection.enabled && (
        <section className="py-20 md:py-24" style={{ backgroundColor: WARM_BG }}>
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-end">
              <SectionIntro badge={doctorsContent.badge} title={doctorsContent.title} align="left" />
              {featuredDoctors.length > 0 && (
                <Button variant="outline" className="rounded-full bg-white" onClick={() => router.push("/doctors")}>
                  View all doctors <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              )}
            </div>

            {featuredDoctors.length > 0 ? (
              <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
                {featuredDoctors.slice(0, 4).map((doc) => (
                  <div
                    key={doc.id}
                    role="link"
                    tabIndex={0}
                    onClick={() => router.push(`/doctors/${doc.id}`)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") router.push(`/doctors/${doc.id}`);
                    }}
                    className="group cursor-pointer rounded-3xl bg-white p-6 text-center shadow-sm transition-all hover:-translate-y-1 hover:shadow-xl hover:shadow-gray-200/70 dark:bg-gray-900"
                  >
                    <div
                      className="mx-auto flex h-24 w-24 items-center justify-center rounded-full text-2xl font-bold text-white ring-8"
                      style={
                        {
                          backgroundColor: "var(--brand-primary)",
                          "--tw-ring-color": brandTint(12),
                        } as React.CSSProperties
                      }
                    >
                      {doc.avatar}
                    </div>
                    <h3 className="mt-5 font-semibold text-gray-900 dark:text-white">
                      {ensureDoctorDisplayName(doc.name)}
                    </h3>
                    <p className="mt-1 text-sm font-medium" style={{ color: "var(--brand-primary)" }}>
                      {doc.department || doc.specialization || "General Medicine"}
                    </p>
                    {doc.qualification && <p className="mt-1 text-xs text-gray-500">{doc.qualification}</p>}
                    <div className="mt-4 flex items-center justify-center gap-4 text-xs text-gray-500">
                      {doc.experience && (
                        <span className="flex items-center gap-1">
                          <Award className="h-3.5 w-3.5" />
                          {doc.experience}
                        </span>
                      )}
                      {doc.workingDays && (
                        <span className="flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" />
                          {doc.workingDays}
                        </span>
                      )}
                    </div>
                    <Button
                      size="sm"
                      className="mt-5 w-full rounded-full bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary)]/90"
                      onClick={(event) => {
                        event.stopPropagation();
                        router.push(`/book-appointment?doctor=${doc.id}&restart=1`);
                      }}
                    >
                      Book appointment
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-12 flex flex-col items-center rounded-3xl bg-white px-6 py-12 text-center shadow-sm">
                <div
                  className="flex h-14 w-14 items-center justify-center rounded-2xl"
                  style={{ backgroundColor: brandTint(12), color: "var(--brand-primary)" }}
                >
                  <Stethoscope className="h-6 w-6" />
                </div>
                <p className="mt-4 max-w-md text-gray-600">
                  Our doctors&apos; profiles will appear here soon. You can still book a visit
                  {phone ? " or call us" : ""} and we will match you with the right specialist.
                </p>
                <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                  <Button className="rounded-full bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary)]/90" onClick={() => bookAppointment()}>
                    Book an appointment
                  </Button>
                  {phone && (
                    <Button variant="outline" className="rounded-full" asChild>
                      <a href={`tel:${phone}`}>
                        <Phone className="mr-2 h-4 w-4" /> {phone}
                      </a>
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ── About / why choose us ────────────────────────────── */}
      {aboutSection.enabled && (
        <section id="about" className="py-20 md:py-24">
          <div className="mx-auto grid max-w-7xl items-center gap-14 px-4 sm:px-6 md:grid-cols-2 lg:px-8">
            <div className="relative">
              <div
                aria-hidden
                className="absolute -left-4 -top-4 h-full w-full rounded-[2rem]"
                style={{ backgroundColor: brandTint(10) }}
              />
              <ImageWithFallback
                src={about.image}
                alt={about.imageAlt || clinic.name}
                className="relative h-[420px] w-full rounded-[2rem] object-cover shadow-xl"
              />
            </div>
            <div>
              <SectionIntro badge={about.sectionBadge} title={about.title} description={about.description} align="left" />
              <div className="mt-8 grid gap-4 sm:grid-cols-2">
                {about.features?.map((item) => {
                  const FeatureIcon = iconMap[item.icon] || Shield;
                  return (
                    <div key={item.id || item.title} className="rounded-2xl p-4" style={{ backgroundColor: WARM_BG }}>
                      <div
                        className="flex h-10 w-10 items-center justify-center rounded-xl bg-white"
                        style={{ color: "var(--brand-primary)" }}
                      >
                        <FeatureIcon className="h-5 w-5" />
                      </div>
                      <h4 className="mt-3 text-sm font-semibold text-gray-900 dark:text-white">{item.title}</h4>
                      <p className="mt-1 text-xs leading-relaxed text-gray-600 dark:text-zinc-400">{item.description}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ── Testimonials ─────────────────────────────────────── */}
      {testimonialsSection.enabled && testimonials.items?.length > 0 && (
        <section className="py-20 md:py-24" style={{ backgroundColor: WARM_BG }}>
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <SectionIntro badge={testimonials.badge} title={testimonials.title} />
            <div className="mt-14 grid gap-6 md:grid-cols-3">
              {testimonials.items.map((t, i) => (
                <figure key={t.id || i} className="relative rounded-3xl bg-white p-7 shadow-sm dark:bg-gray-900">
                  <Quote className="absolute right-6 top-6 h-8 w-8" style={{ color: brandTint(18) }} />
                  <div className="flex gap-0.5">
                    {Array.from({ length: 5 }).map((_, j) => (
                      <Star
                        key={j}
                        className={`h-4 w-4 ${j < t.rating ? "fill-amber-400 text-amber-400" : "text-gray-300"}`}
                      />
                    ))}
                  </div>
                  <blockquote className="mt-4 text-sm leading-relaxed text-gray-700 dark:text-zinc-300">
                    &ldquo;{t.text}&rdquo;
                  </blockquote>
                  <figcaption className="mt-5 flex items-center gap-3">
                    <span
                      className="flex h-9 w-9 items-center justify-center rounded-full text-xs font-semibold"
                      style={{ backgroundColor: brandTint(12), color: "var(--brand-primary)" }}
                    >
                      {t.name
                        .split(" ")
                        .map((n) => n[0])
                        .join("")
                        .slice(0, 2)}
                    </span>
                    <span className="text-sm font-medium text-gray-900 dark:text-white">{t.name}</span>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ── Contact & timings (from the clinic's branches) ───── */}
      <ContactAndTimings phone={phone} />

      {/* ── Closing CTA ──────────────────────────────────────── */}
      {ctaSection.enabled && (
        <section id="contact" className="pb-20 md:pb-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div
              className="relative overflow-hidden rounded-[2rem] px-6 py-14 text-center sm:px-16"
              style={{ backgroundColor: "var(--brand-primary)" }}
            >
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 opacity-25"
                style={{
                  background:
                    "radial-gradient(circle at 10% 10%, white, transparent 40%), radial-gradient(circle at 90% 90%, #fde68a, transparent 45%)",
                }}
              />
              <h2 className="relative text-3xl font-bold text-white md:text-4xl">{cta.title}</h2>
              {cta.subtitle && <p className="relative mx-auto mt-4 max-w-2xl text-lg text-white/85">{cta.subtitle}</p>}
              <div className="relative mt-8 flex flex-col justify-center gap-3 sm:flex-row">
                <Button
                  size="lg"
                  className="rounded-full bg-white px-8 text-[var(--brand-primary)] hover:bg-white/90"
                  onClick={() => bookAppointment()}
                >
                  <Calendar className="mr-2 h-4 w-4" />
                  {cta.ctaPrimary}
                </Button>
                {phone && (
                  <Button
                    size="lg"
                    variant="outline"
                    className="rounded-full border-white/50 bg-transparent px-8 text-white hover:bg-white/10 hover:text-white"
                    asChild
                  >
                    <a href={`tel:${phone}`}>
                      <Phone className="mr-2 h-4 w-4" />
                      {cta.ctaSecondary}: {phone}
                    </a>
                  </Button>
                )}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

/**
 * Pick a department, then a doctor, and go straight to booking. With no
 * doctors listed yet it still offers booking and a call.
 */
function QuickBooking({
  doctors,
  onBook,
  phone,
  hours,
}: {
  doctors: PublicDoctorListItem[];
  onBook: (doctorId?: string) => void;
  phone: string;
  hours: string;
}) {
  const [department, setDepartment] = useState("");
  const [doctorId, setDoctorId] = useState("");
  const departments = useMemo(
    () =>
      Array.from(
        new Set(
          doctors
            .map((doctor) => doctor.department || doctor.specialization || "")
            .filter(Boolean),
        ),
      ).sort(),
    [doctors],
  );
  const doctorOptions = doctors.filter(
    (doctor) => !department || (doctor.department || doctor.specialization) === department,
  );
  const selectClass =
    "h-12 w-full rounded-2xl border border-gray-200 bg-white px-4 text-sm text-gray-800 outline-none transition focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--brand-primary)_20%,transparent)]";

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <form
        className="flex flex-col justify-center rounded-3xl bg-white p-6 shadow-xl shadow-gray-200/70 lg:col-span-2 dark:bg-gray-900"
        onSubmit={(event) => {
          event.preventDefault();
          onBook(doctorId || undefined);
        }}
      >
        <p className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-white">
          <CalendarHeart className="h-4 w-4" style={{ color: "var(--brand-primary)" }} />
          Book an appointment
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
          {doctors.length > 0 ? (
            <>
              <label className="sr-only" htmlFor="quick-department">Department</label>
              <select
                id="quick-department"
                className={selectClass}
                value={department}
                onChange={(event) => {
                  setDepartment(event.target.value);
                  setDoctorId("");
                }}
              >
                <option value="">All departments</option>
                {departments.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
              <label className="sr-only" htmlFor="quick-doctor">Doctor</label>
              <select
                id="quick-doctor"
                className={selectClass}
                value={doctorId}
                onChange={(event) => setDoctorId(event.target.value)}
              >
                <option value="">Any doctor</option>
                {doctorOptions.map((doctor) => (
                  <option key={doctor.id} value={doctor.id}>
                    {ensureDoctorDisplayName(doctor.name)}
                  </option>
                ))}
              </select>
            </>
          ) : (
            <p className="flex items-center text-sm text-gray-600 sm:col-span-2">
              Choose a convenient time online and we will confirm your visit.
            </p>
          )}
          <Button
            type="submit"
            className="h-12 rounded-2xl bg-[var(--brand-primary)] px-6 text-white hover:bg-[var(--brand-primary)]/90"
          >
            Continue <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
        </div>
      </form>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
        {phone && (
          <a
            href={`tel:${phone}`}
            className="flex items-center gap-4 rounded-3xl p-5 text-white shadow-xl shadow-gray-200/70 transition hover:opacity-95"
            style={{ backgroundColor: "var(--brand-primary)" }}
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/20">
              <Phone className="h-5 w-5" />
            </span>
            <span>
              <span className="block text-xs text-white/80">Call us</span>
              <span className="block font-semibold">{phone}</span>
            </span>
          </a>
        )}
        {hours && (
          <div className="flex items-center gap-4 rounded-3xl bg-white p-5 shadow-xl shadow-gray-200/70 dark:bg-gray-900">
            <span
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
              style={{ backgroundColor: brandTint(12), color: "var(--brand-primary)" }}
            >
              <Clock className="h-5 w-5" />
            </span>
            <span>
              <span className="block text-xs text-gray-500">Opening hours</span>
              <span className="block text-sm font-semibold text-gray-900 dark:text-white">{hours}</span>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

/** Each branch's address, phone and hours, with a directions link. */
function ContactAndTimings({ phone }: { phone: string }) {
  const clinic = useClinicInfo();
  const branches = clinic.branches.filter(
    (branch) => branch.address || branch.phone || branch.operatingHours,
  );
  if (branches.length === 0 && !phone && !clinic.email) return null;

  return (
    <section className="py-20 md:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionIntro
          badge="Visit us"
          title={branches.length > 1 ? "Our locations & timings" : "Location & timings"}
          description="Walk in, call ahead or book online — we are here to help."
        />
        <div
          className={`mx-auto mt-14 grid gap-6 ${
            branches.length > 1 ? "md:grid-cols-2 lg:grid-cols-3" : "max-w-2xl"
          }`}
        >
          {branches.map((branch) => {
            const directions = buildDirectionsUrl(branch);
            const branchPhone = branch.phone || phone;
            return (
              <div key={branch.name} className="rounded-3xl border border-gray-100 bg-white p-7 shadow-sm dark:border-zinc-800 dark:bg-gray-900">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{branch.name}</h3>
                  {branch.isPrimary && branches.length > 1 && (
                    <span
                      className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                      style={{ backgroundColor: brandTint(10), color: "var(--brand-primary)" }}
                    >
                      Main
                    </span>
                  )}
                </div>
                <div className="mt-5 space-y-3.5 text-sm text-gray-600 dark:text-zinc-400">
                  {branch.address && (
                    <p className="flex items-start gap-3">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0" style={{ color: "var(--brand-primary)" }} />
                      {branch.address}
                    </p>
                  )}
                  {branch.operatingHours && (
                    <p className="flex items-start gap-3">
                      <Clock className="mt-0.5 h-4 w-4 shrink-0" style={{ color: "var(--brand-primary)" }} />
                      {branch.operatingHours}
                    </p>
                  )}
                  {branchPhone && (
                    <a href={`tel:${branchPhone}`} className="flex items-center gap-3 hover:text-[var(--brand-primary)]">
                      <Phone className="h-4 w-4 shrink-0" style={{ color: "var(--brand-primary)" }} />
                      {branchPhone}
                    </a>
                  )}
                  {branch.email && (
                    <a href={`mailto:${branch.email}`} className="flex items-center gap-3 hover:text-[var(--brand-primary)]">
                      <Mail className="h-4 w-4 shrink-0" style={{ color: "var(--brand-primary)" }} />
                      <span className="break-all">{branch.email}</span>
                    </a>
                  )}
                </div>
                {directions && (
                  <Button variant="outline" className="mt-6 w-full rounded-full" asChild>
                    <a href={directions} target="_blank" rel="noreferrer">
                      <Navigation className="mr-2 h-4 w-4" /> Get directions
                    </a>
                  </Button>
                )}
              </div>
            );
          })}

          {branches.length === 0 && (
            <div className="rounded-3xl p-8 text-center" style={{ backgroundColor: WARM_BG }}>
              <p className="text-gray-700">Reach us any time during working hours.</p>
              <div className="mt-5 flex flex-col justify-center gap-3 sm:flex-row">
                {phone && (
                  <Button variant="outline" className="rounded-full bg-white" asChild>
                    <a href={`tel:${phone}`}>
                      <Phone className="mr-2 h-4 w-4" /> {phone}
                    </a>
                  </Button>
                )}
                {clinic.email && (
                  <Button variant="outline" className="rounded-full bg-white" asChild>
                    <a href={`mailto:${clinic.email}`}>
                      <Mail className="mr-2 h-4 w-4" /> {clinic.email}
                    </a>
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
