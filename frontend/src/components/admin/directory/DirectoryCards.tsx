import type { ReactNode } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Award,
  Building2,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  Languages,
  MapPin,
  SearchX,
  Stethoscope,
  Users,
  Video,
} from "lucide-react";
import { SpotlightCard } from "@/components/admin/landing/MarketingPrimitives";
import { directoryHref, doctorPath, hospitalPath } from "@/lib/directory-paths";
import type {
  DirectoryDoctor,
  DirectoryHospital,
} from "@/services/public-directory.server";

/*
 * Result cards of the public directory. Server components: they render into
 * the server-built page; only the spotlight effect inside is client-side.
 * Each hospital keeps its own brand colour for its monogram, everything else
 * follows the platform's brand.
 */

export function HospitalLogo({
  name,
  logoUrl,
  color,
  initials,
  size = "md",
}: {
  name: string;
  logoUrl: string | null;
  color: string;
  initials?: string;
  size?: "md" | "lg";
}) {
  const box =
    size === "lg"
      ? "h-20 w-20 rounded-2xl text-2xl"
      : "h-14 w-14 rounded-xl text-lg";
  if (logoUrl) {
    return (
      // Plain img: the logo is served from the hospital's own site.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={logoUrl}
        alt={`${name} logo`}
        loading="lazy"
        className={`${box} shrink-0 border border-gray-200 bg-white object-contain p-1.5`}
      />
    );
  }
  const letters =
    initials ??
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join("")
      .toUpperCase();
  return (
    <span
      aria-hidden
      className={`${box} flex shrink-0 items-center justify-center font-semibold text-white shadow-lg`}
      style={{
        backgroundColor: color,
        boxShadow: `0 10px 24px -10px ${color}`,
      }}
    >
      {letters || "H"}
    </span>
  );
}

export function DoctorAvatar({
  initials,
  size = "md",
}: {
  initials: string;
  size?: "md" | "lg";
}) {
  const box = size === "lg" ? "h-24 w-24 text-3xl" : "h-14 w-14 text-lg";
  return (
    <span
      aria-hidden
      className={`${box} flex shrink-0 items-center justify-center rounded-full font-semibold`}
      style={{
        color: "var(--brand-primary)",
        backgroundColor: "color-mix(in srgb, var(--brand-primary) 12%, white)",
        boxShadow:
          "inset 0 0 0 1px color-mix(in srgb, var(--brand-primary) 25%, transparent)",
      }}
    >
      {initials}
    </span>
  );
}

export function Chip({
  children,
  href,
}: {
  children: ReactNode;
  href?: string;
}) {
  const className =
    "inline-flex items-center rounded-full border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-700";
  return href ? (
    <Link
      href={href}
      className={`${className} transition-colors hover:border-[color-mix(in_srgb,var(--brand-primary)_40%,transparent)] hover:text-gray-900`}
    >
      {children}
    </Link>
  ) : (
    <span className={className}>{children}</span>
  );
}

export function formatFee(
  amount: number | null,
  currency: string,
): string | null {
  if (amount === null || amount === undefined) return null;
  return `${currency}${amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

export function HospitalCard({ hospital }: { hospital: DirectoryHospital }) {
  const shown = hospital.specialties.slice(0, 4);
  const more = hospital.specialties.length - shown.length;
  return (
    <Link href={hospitalPath(hospital)} className="block h-full min-w-0">
      <SpotlightCard className="flex flex-col p-6">
        <div className="flex h-full flex-col">
          <div className="flex items-start gap-4">
            <HospitalLogo
              name={hospital.name}
              logoUrl={hospital.logoUrl}
              color={hospital.primaryColor}
            />
            <div className="min-w-0">
              <h2 className="truncate text-lg font-semibold text-gray-900">
                {hospital.name}
              </h2>
              {hospital.tagline && (
                <p className="mt-0.5 line-clamp-1 text-sm text-gray-500">
                  {hospital.tagline}
                </p>
              )}
              {(hospital.cities.length > 0 || hospital.address) && (
                <p className="mt-2 flex items-start gap-1.5 text-sm text-gray-600">
                  <MapPin
                    className="mt-0.5 h-3.5 w-3.5 shrink-0"
                    style={{ color: "var(--brand-primary)" }}
                  />
                  <span className="line-clamp-1">
                    {hospital.cities.join(", ") || hospital.address}
                  </span>
                </p>
              )}
            </div>
          </div>

          {shown.length > 0 && (
            <div className="mt-5 flex flex-wrap gap-1.5">
              {shown.map((specialty) => (
                <Chip key={specialty}>{specialty}</Chip>
              ))}
              {more > 0 && <Chip>+{more} more</Chip>}
            </div>
          )}

          <div className="min-h-5 flex-1" />
          <div className="flex items-center justify-between border-t border-gray-100 pt-4 text-sm">
            <div className="flex items-center gap-4 text-gray-600">
              <span className="flex items-center gap-1.5">
                <Users className="h-4 w-4 text-gray-400" />
                {hospital.doctorCount}{" "}
                {hospital.doctorCount === 1 ? "doctor" : "doctors"}
              </span>
              {hospital.branchCount > 1 && (
                <span className="flex items-center gap-1.5">
                  <Building2 className="h-4 w-4 text-gray-400" />
                  {hospital.branchCount} branches
                </span>
              )}
            </div>
            <span
              className="inline-flex items-center gap-1 font-semibold"
              style={{ color: "var(--brand-primary)" }}
            >
              View
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </span>
          </div>
        </div>
      </SpotlightCard>
    </Link>
  );
}

export function DoctorCard({
  doctor,
  showHospital = true,
  headingLevel = "h2",
}: {
  doctor: DirectoryDoctor;
  showHospital?: boolean;
  headingLevel?: "h2" | "h3";
}) {
  const Heading = headingLevel;
  const fee = formatFee(doctor.consultationFee, doctor.hospital.currencySymbol);
  const role = doctor.specialization ?? doctor.department ?? doctor.designation;
  return (
    <Link href={doctorPath(doctor)} className="block h-full min-w-0">
      <SpotlightCard className="flex flex-col p-6">
        <div className="flex h-full flex-col">
          <div className="flex items-start gap-4">
            <DoctorAvatar initials={doctor.initials} />
            <div className="min-w-0">
              <Heading className="truncate text-lg font-semibold text-gray-900">
                Dr. {doctor.name.replace(/^dr\.?\s+/i, "")}
              </Heading>
              {role && (
                <p
                  className="mt-0.5 flex items-center gap-1.5 text-sm font-medium"
                  style={{ color: "var(--brand-primary)" }}
                >
                  <Stethoscope className="h-3.5 w-3.5" />
                  {role}
                </p>
              )}
              {doctor.teleconsultation && (
                <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                  <Video className="h-3 w-3" />
                  Video consult
                </span>
              )}
            </div>
          </div>

          <ul className="mt-5 space-y-2 text-sm text-gray-600">
            {doctor.qualification && (
              <li className="flex items-start gap-2">
                <GraduationCap className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                <span className="line-clamp-1">{doctor.qualification}</span>
              </li>
            )}
            {doctor.experience && (
              <li className="flex items-start gap-2">
                <Award className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                <span>{doctor.experience} experience</span>
              </li>
            )}
            {doctor.languages.length > 0 && (
              <li className="flex items-start gap-2">
                <Languages className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                <span className="line-clamp-1">
                  {doctor.languages.join(", ")}
                </span>
              </li>
            )}
            {showHospital && (
              <li className="flex items-start gap-2">
                <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                <span className="line-clamp-1">
                  {doctor.hospital.name}
                  {(doctor.cities?.length ? doctor.cities : [doctor.city])
                    .filter(Boolean)
                    .map((city) => ` · ${city}`)
                    .join("")}
                </span>
              </li>
            )}
          </ul>

          <div className="min-h-5 flex-1" />
          <div className="flex items-center justify-between border-t border-gray-100 pt-4 text-sm">
            <span className="text-gray-600">
              {fee ? (
                <>
                  <span className="font-semibold text-gray-900">{fee}</span>{" "}
                  consultation
                </>
              ) : (
                "View timings"
              )}
            </span>
            <span
              className="inline-flex items-center gap-1 font-semibold"
              style={{ color: "var(--brand-primary)" }}
            >
              Profile
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </span>
          </div>
        </div>
      </SpotlightCard>
    </Link>
  );
}

/** Numbered pages as real links, so crawlers can reach every result page. */
export function DirectoryPagination({
  base,
  params,
  currentPage,
  totalPages,
}: {
  base: "/hospitals" | "/doctors";
  params: Record<string, string | number | undefined>;
  currentPage: number;
  totalPages: number;
}) {
  if (totalPages <= 1) return null;
  const href = (page: number) => directoryHref(base, { ...params, page });
  const pages = new Set<number>([1, totalPages]);
  for (let p = currentPage - 1; p <= currentPage + 1; p += 1) {
    if (p >= 1 && p <= totalPages) pages.add(p);
  }
  const sorted = [...pages].sort((a, b) => a - b);
  const item =
    "flex h-10 min-w-10 items-center justify-center rounded-xl border px-3 text-sm font-medium transition-colors";

  return (
    <nav
      aria-label="Pagination"
      className="mt-12 flex flex-wrap items-center justify-center gap-2"
    >
      {currentPage > 1 ? (
        <Link
          href={href(currentPage - 1)}
          rel="prev"
          className={`${item} border-gray-200 bg-white text-gray-700 hover:border-gray-300`}
        >
          <ChevronLeft className="mr-1 h-4 w-4" />
          Previous
        </Link>
      ) : null}
      {sorted.map((page, i) => (
        <span key={page} className="flex items-center gap-2">
          {i > 0 && page - sorted[i - 1] > 1 && (
            <span className="px-1 text-gray-400">…</span>
          )}
          {page === currentPage ? (
            <span
              aria-current="page"
              className={`${item} border-transparent text-white`}
              style={{ backgroundColor: "var(--brand-primary)" }}
            >
              {page}
            </span>
          ) : (
            <Link
              href={href(page)}
              className={`${item} border-gray-200 bg-white text-gray-700 hover:border-gray-300`}
            >
              {page}
            </Link>
          )}
        </span>
      ))}
      {currentPage < totalPages ? (
        <Link
          href={href(currentPage + 1)}
          rel="next"
          className={`${item} border-gray-200 bg-white text-gray-700 hover:border-gray-300`}
        >
          Next
          <ChevronRight className="ml-1 h-4 w-4" />
        </Link>
      ) : null}
    </nav>
  );
}

export function DirectoryEmpty({
  title,
  text,
  resetHref,
}: {
  title: string;
  text: string;
  resetHref?: string;
}) {
  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-dashed border-gray-300 bg-white p-10 text-center">
      <span
        className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl"
        style={{
          color: "var(--brand-primary)",
          backgroundColor:
            "color-mix(in srgb, var(--brand-primary) 10%, white)",
        }}
      >
        <SearchX className="h-5 w-5" />
      </span>
      <p className="mt-5 text-lg font-semibold text-gray-900">{title}</p>
      <p className="mt-2 text-sm leading-relaxed text-gray-600">{text}</p>
      {resetHref && (
        <Link
          href={resetHref}
          className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold"
          style={{ color: "var(--brand-primary)" }}
        >
          Clear all filters
          <ArrowRight className="h-4 w-4" />
        </Link>
      )}
    </div>
  );
}

export function ResultsSummary({
  total,
  noun,
  filters,
}: {
  total: number;
  noun: [string, string];
  filters: string[];
}) {
  return (
    <p className="text-sm text-gray-600">
      <span className="font-semibold text-gray-900">
        {total.toLocaleString("en-IN")}
      </span>{" "}
      {total === 1 ? noun[0] : noun[1]}
      {filters.length > 0 && (
        <>
          {" "}
          for{" "}
          <span className="font-medium text-gray-900">
            {filters.join(" · ")}
          </span>
        </>
      )}
    </p>
  );
}
