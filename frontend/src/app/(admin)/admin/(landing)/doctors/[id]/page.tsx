import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import Link from "next/link";
import {
  ArrowRight,
  Award,
  BadgeCheck,
  BookOpen,
  Briefcase,
  Building2,
  CalendarCheck,
  Clock,
  ExternalLink,
  GraduationCap,
  Languages,
  Mail,
  MapPin,
  Navigation,
  Phone,
  RotateCcw,
  Stethoscope,
  Trophy,
  User,
  UserCheck,
  Video,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  CtaBand,
  PageHero,
  Reveal,
  SectionHeading,
} from "@/components/admin/landing/MarketingPrimitives";
import {
  Chip,
  DoctorAvatar,
  DoctorCard,
  HospitalLogo,
  formatFee,
} from "@/components/admin/directory/DirectoryCards";
import { jsonLd } from "@/components/admin/directory/directory-seo";
import { buildSeoMetadata } from "@/lib/seo";
import {
  directoryHref,
  doctorIdFromSegment,
  doctorPath,
  hospitalPath,
} from "@/lib/directory-paths";
import {
  getDirectoryDoctor,
  type DirectoryDoctorDetail,
} from "@/services/public-directory.server";

type Params = Promise<{ id: string }>;

async function loadDoctor(segment: string) {
  const id = doctorIdFromSegment(segment);
  return id ? getDirectoryDoctor(id) : null;
}

function displayName(name: string): string {
  return `Dr. ${name.replace(/^dr\.?\s+/i, "")}`;
}

interface Slot {
  label: string;
  video: boolean;
  branch: string | null;
}

/** Groups sessions by day: "Monday" → [09:00 – 13:00, 17:00 – 20:00 (video)]. */
function groupSessions(sessions: DirectoryDoctorDetail["sessions"]) {
  const days = new Map<string, Slot[]>();
  for (const session of sessions) {
    const slots = days.get(session.day) ?? [];
    slots.push({
      label: `${session.startTime} – ${session.endTime}`,
      video: session.type.toLowerCase() === "teleconsultation",
      branch: session.branch,
    });
    days.set(session.day, slots);
  }
  return [...days.entries()];
}

function mapsHref(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function ListBlock({
  icon: Icon,
  title,
  items,
}: {
  icon: typeof Trophy;
  title: string;
  items: string[];
}) {
  return (
    <Reveal className="">
      <h2 className="text-2xl font-bold tracking-tight">{title}</h2>
      <ul className="mt-5 space-y-3">
        {items.map((item) => (
          <li
            key={item}
            className="flex items-start gap-3 rounded-xl border border-gray-200 bg-white p-4 text-sm text-gray-700"
          >
            <Icon
              className="mt-0.5 h-4 w-4 shrink-0"
              style={{ color: "var(--brand-primary)" }}
            />
            {item}
          </li>
        ))}
      </ul>
    </Reveal>
  );
}

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const doctor = await loadDoctor((await params).id);
  if (!doctor) return buildSeoMetadata({ title: "Doctor not found" });
  const role = doctor.specialization ?? doctor.department ?? "Doctor";
  const place = doctor.city ? ` in ${doctor.city}` : "";
  return buildSeoMetadata({
    title: `${displayName(doctor.name)}, ${role}${place}`,
    description: [
      `${displayName(doctor.name)} is a ${role} specialist at ${doctor.hospital.name}${place}.`,
      doctor.qualification ? `${doctor.qualification}.` : "",
      doctor.experience ? `${doctor.experience} of experience.` : "",
      "See consultation timings and fees, and book an appointment online.",
    ]
      .filter(Boolean)
      .join(" "),
  });
}

export default async function DoctorPage({ params }: { params: Params }) {
  const segment = (await params).id;
  const doctor = await loadDoctor(segment);
  if (!doctor) notFound();

  // One canonical URL per doctor, even after a rename or a bare-id link.
  const canonical = doctorPath(doctor);
  if (`/doctors/${segment}` !== canonical) permanentRedirect(canonical);

  const name = displayName(doctor.name);
  const role = doctor.specialization ?? doctor.department ?? doctor.designation;
  const currency = doctor.hospital.currencySymbol;
  const fee = formatFee(doctor.consultationFee, currency);
  const followUpFee = formatFee(doctor.followUpFee, currency);
  const days = groupSessions(doctor.sessions);
  const experience = doctor.yearsInPractice
    ? `${doctor.yearsInPractice} years`
    : doctor.experience;
  const locations = doctor.locations;
  // Name the branch on each timing only when the doctor sits at more than one.
  const multiBranch =
    new Set(doctor.sessions.map((session) => session.branch).filter(Boolean))
      .size > 1;
  const places = locations.length
    ? locations.map((item) => [item.name, item.city].filter(Boolean).join(", "))
    : [[doctor.branch, doctor.city].filter(Boolean).join(", ")].filter(Boolean);
  const facts = [
    {
      icon: GraduationCap,
      label: "Qualification",
      value: doctor.qualification,
    },
    { icon: Stethoscope, label: "Specialty", value: doctor.specialization },
    { icon: Building2, label: "Department", value: doctor.department },
    { icon: Briefcase, label: "Designation", value: doctor.designation },
    { icon: Award, label: "Experience", value: experience },
    {
      icon: BadgeCheck,
      label: "Medical registration",
      value: doctor.registrationNumber,
    },
    {
      icon: Languages,
      label: "Languages",
      value: doctor.languages.join(", ") || null,
    },
    { icon: User, label: "Gender", value: doctor.gender },
  ].filter((row) => row.value);

  const structured = {
    "@context": "https://schema.org",
    "@type": "Physician",
    name,
    ...(role ? { medicalSpecialty: role } : {}),
    ...(doctor.summary ? { description: doctor.summary } : {}),
    ...(doctor.languages.length ? { knowsLanguage: doctor.languages } : {}),
    ...(fee ? { priceRange: fee } : {}),
    ...(doctor.profileUrl ? { sameAs: [doctor.profileUrl] } : {}),
    worksFor: {
      "@type": "MedicalOrganization",
      name: doctor.hospital.name,
    },
    ...(locations.length
      ? {
          address: locations.map((item) => ({
            "@type": "PostalAddress",
            ...(item.address ? { streetAddress: item.address } : {}),
            ...(item.city ? { addressLocality: item.city } : {}),
          })),
        }
      : doctor.city
        ? {
            address: { "@type": "PostalAddress", addressLocality: doctor.city },
          }
        : {}),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLd(structured) }}
      />
      <PageHero
        align="left"
        eyebrow={role ?? "Doctor"}
        crumbs={[
          { href: "/", label: "Home" },
          { href: "/doctors", label: "Doctors" },
          ...(role
            ? [
                {
                  href: directoryHref("/doctors", { specialty: role }),
                  label: role,
                },
              ]
            : []),
          { label: name },
        ]}
        title={
          <span className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <DoctorAvatar initials={doctor.initials} size="lg" />
            <span>
              {name}
              {(doctor.headline || doctor.qualification) && (
                <span className="mt-2 block text-base font-medium text-gray-500 sm:text-lg">
                  {doctor.headline ?? doctor.qualification}
                </span>
              )}
            </span>
          </span>
        }
      >
        <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-gray-600">
          {role && (
            <li className="flex items-center gap-2">
              <Stethoscope
                className="h-4 w-4"
                style={{ color: "var(--brand-primary)" }}
              />
              {role}
            </li>
          )}
          {experience && (
            <li className="flex items-center gap-2">
              <Award
                className="h-4 w-4"
                style={{ color: "var(--brand-primary)" }}
              />
              {experience} experience
            </li>
          )}
          <li className="flex items-center gap-2">
            <Building2
              className="h-4 w-4"
              style={{ color: "var(--brand-primary)" }}
            />
            <Link
              href={hospitalPath(doctor.hospital)}
              className="hover:text-gray-900"
            >
              {doctor.hospital.name}
            </Link>
          </li>
          {places.length > 0 && (
            <li className="flex items-center gap-2">
              <MapPin
                className="h-4 w-4"
                style={{ color: "var(--brand-primary)" }}
              />
              {places.join(" · ")}
            </li>
          )}
        </ul>
        {(doctor.teleconsultation || doctor.acceptingNewPatients) && (
          <div className="mt-4 flex flex-wrap gap-2">
            {doctor.teleconsultation && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                <Video className="h-3.5 w-3.5" />
                Video consultation available
              </span>
            )}
            {doctor.acceptingNewPatients && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-700">
                <UserCheck className="h-3.5 w-3.5" />
                Accepting new patients
              </span>
            )}
          </div>
        )}
      </PageHero>

      <section className="py-16 sm:py-20">
        <div className="mx-auto grid max-w-7xl gap-12 px-4 sm:px-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:px-8">
          <div className="space-y-12">
            <Reveal className="">
              <h2 className="text-2xl font-bold tracking-tight">
                About {name}
              </h2>
              <p className="mt-4 whitespace-pre-line text-base leading-relaxed text-gray-600">
                {doctor.summary ||
                  `${name}${role ? ` is a ${role} specialist practising` : " practises"} at ${doctor.hospital.name}${
                    doctor.city ? ` in ${doctor.city}` : ""
                  }.${doctor.experience ? ` ${doctor.experience} of experience.` : ""}`}
              </p>
            </Reveal>

            {doctor.conditionsTreated.length > 0 && (
              <Reveal className="">
                <h2 className="text-2xl font-bold tracking-tight">
                  Conditions treated
                </h2>
                <div className="mt-5 flex flex-wrap gap-2">
                  {doctor.conditionsTreated.map((condition) => (
                    <Chip
                      key={condition}
                      href={directoryHref("/doctors", { q: condition })}
                    >
                      {condition}
                    </Chip>
                  ))}
                </div>
              </Reveal>
            )}

            <Reveal className="">
              <h2 className="text-2xl font-bold tracking-tight">
                Profile & qualifications
              </h2>
              <dl className="mt-5 grid gap-4 sm:grid-cols-2">
                {facts.map((row) => (
                  <div
                    key={row.label}
                    className="flex items-start gap-3 rounded-xl border border-gray-200 bg-white p-4"
                  >
                    <row.icon
                      className="mt-0.5 h-5 w-5 shrink-0"
                      style={{ color: "var(--brand-primary)" }}
                    />
                    <div>
                      <dt className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                        {row.label}
                      </dt>
                      <dd className="mt-1 text-sm font-medium text-gray-900">
                        {row.value}
                      </dd>
                    </div>
                  </div>
                ))}
              </dl>
            </Reveal>

            {doctor.awards.length > 0 && (
              <ListBlock
                icon={Trophy}
                title="Awards & recognition"
                items={doctor.awards}
              />
            )}
            {doctor.publications.length > 0 && (
              <ListBlock
                icon={BookOpen}
                title="Publications & memberships"
                items={doctor.publications}
              />
            )}

            {locations.length > 0 && (
              <Reveal className="">
                <h2 className="text-2xl font-bold tracking-tight">
                  Where to consult
                </h2>
                {locations.length > 1 && (
                  <p className="mt-2 text-sm text-gray-600">
                    Consults at {locations.length} branches of{" "}
                    {doctor.hospital.name}. Check the timings for each branch.
                  </p>
                )}
                <div className="mt-5 grid gap-4">
                  {locations.map((location, index) => (
                    <div
                      key={location.name}
                      className="rounded-2xl border border-gray-200 bg-white p-6"
                    >
                      <p className="flex flex-wrap items-center gap-2 font-semibold text-gray-900">
                        {location.name}
                        {index === 0 && locations.length > 1 && (
                          <span
                            className="rounded-full px-2 py-0.5 text-[11px] font-semibold text-white"
                            style={{ backgroundColor: "var(--brand-primary)" }}
                          >
                            Main
                          </span>
                        )}
                        <span className="font-normal text-gray-500">
                          · {doctor.hospital.name}
                        </span>
                      </p>
                      <div className="mt-3 grid gap-2 text-sm text-gray-600 sm:grid-cols-2">
                        {location.address && (
                          <p className="flex items-start gap-2 sm:col-span-2">
                            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                            {location.address}
                          </p>
                        )}
                        {location.operatingHours && (
                          <p className="flex items-start gap-2">
                            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                            {location.operatingHours}
                          </p>
                        )}
                        {location.phone && (
                          <p className="flex items-start gap-2">
                            <Phone className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                            <a
                              href={`tel:${location.phone}`}
                              className="hover:text-gray-900"
                            >
                              {location.phone}
                            </a>
                          </p>
                        )}
                        {location.email && (
                          <p className="flex items-start gap-2">
                            <Mail className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                            <a
                              href={`mailto:${location.email}`}
                              className="break-all hover:text-gray-900"
                            >
                              {location.email}
                            </a>
                          </p>
                        )}
                      </div>
                      {location.address && (
                        <a
                          href={mapsHref(
                            `${doctor.hospital.name}, ${location.address}`,
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold"
                          style={{ color: "var(--brand-primary)" }}
                        >
                          <Navigation className="h-4 w-4" />
                          Get directions
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              </Reveal>
            )}

            {doctor.alsoConsultsAt.length > 0 && (
              <Reveal className="">
                <h2 className="text-2xl font-bold tracking-tight">
                  Also consults at
                </h2>
                <p className="mt-2 text-sm text-gray-600">
                  {name} also practises at{" "}
                  {doctor.alsoConsultsAt.length === 1
                    ? "another hospital"
                    : `${doctor.alsoConsultsAt.length} other hospitals`}
                  . Fees, timings and booking are set by each hospital.
                </p>
                <ul className="mt-5 divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white">
                  {doctor.alsoConsultsAt.map((item) => {
                    const otherFee = formatFee(
                      item.consultationFee,
                      item.hospital.currencySymbol,
                    );
                    const cities = (
                      item.cities.length ? item.cities : [item.city]
                    ).filter(Boolean);
                    return (
                      <li key={item.id}>
                        <Link
                          href={doctorPath(item)}
                          className="group flex items-center gap-4 p-4 transition-colors hover:bg-gray-50 sm:p-5"
                        >
                          <HospitalLogo
                            name={item.hospital.name}
                            logoUrl={item.hospital.logoUrl}
                            color={item.hospital.primaryColor}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold text-gray-900">
                              {item.hospital.name}
                            </p>
                            <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-600">
                              {cities.length > 0 && (
                                <span className="inline-flex items-center gap-1">
                                  <MapPin className="h-3.5 w-3.5 text-gray-400" />
                                  {cities.join(" · ")}
                                </span>
                              )}
                              {otherFee && (
                                <span>
                                  <span className="font-medium text-gray-900">
                                    {otherFee}
                                  </span>{" "}
                                  consultation
                                </span>
                              )}
                              {item.teleconsultation && (
                                <span className="inline-flex items-center gap-1 text-emerald-700">
                                  <Video className="h-3.5 w-3.5" />
                                  Video consult
                                </span>
                              )}
                            </p>
                          </div>
                          <span
                            className="hidden shrink-0 items-center gap-1 text-sm font-semibold sm:inline-flex"
                            style={{ color: "var(--brand-primary)" }}
                          >
                            View profile
                            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                          </span>
                          <ArrowRight
                            className="h-4 w-4 shrink-0 sm:hidden"
                            style={{ color: "var(--brand-primary)" }}
                          />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </Reveal>
            )}
          </div>

          <aside className="lg:sticky lg:top-24 lg:self-start">
            <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-xl shadow-gray-200/50">
              <div className="flex items-center gap-3">
                <HospitalLogo
                  name={doctor.hospital.name}
                  logoUrl={doctor.hospital.logoUrl}
                  color={doctor.hospital.primaryColor}
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                    Consults at
                  </p>
                  <Link
                    href={hospitalPath(doctor.hospital)}
                    className="block truncate font-semibold text-gray-900 hover:underline"
                  >
                    {doctor.hospital.name}
                  </Link>
                </div>
              </div>

              {fee && (
                <div className="mt-6 space-y-2 border-t border-gray-100 pt-5">
                  <div className="flex items-baseline justify-between">
                    <span className="text-sm text-gray-600">
                      Consultation fee
                    </span>
                    <span className="text-2xl font-bold tracking-tight">
                      {fee}
                    </span>
                  </div>
                  {followUpFee && (
                    <div className="flex items-baseline justify-between text-sm">
                      <span className="text-gray-600">Follow-up visit</span>
                      <span className="font-semibold text-gray-900">
                        {followUpFee}
                      </span>
                    </div>
                  )}
                  {doctor.freeReviewDays > 0 && (
                    <p className="flex items-center gap-1.5 text-xs text-gray-500">
                      <RotateCcw className="h-3.5 w-3.5" />
                      Free review within {doctor.freeReviewDays} days of the
                      visit
                    </p>
                  )}
                </div>
              )}

              <div className="mt-6 border-t border-gray-100 pt-5">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-gray-900">
                  <Clock
                    className="h-4 w-4"
                    style={{ color: "var(--brand-primary)" }}
                  />
                  Consultation timings
                </h2>
                {days.length === 0 ? (
                  <p className="mt-3 text-sm text-gray-600">
                    Contact the hospital for this doctor&apos;s timings.
                  </p>
                ) : (
                  <ul className="mt-3 space-y-2 text-sm">
                    {days.map(([day, slots]) => (
                      <li key={day} className="flex justify-between gap-4">
                        <span className="text-gray-600">{day}</span>
                        <span className="flex flex-col items-end gap-1 text-right font-medium text-gray-900">
                          {slots.map((slot) => (
                            <span
                              key={`${slot.label}-${slot.branch ?? ""}`}
                              className="inline-flex items-center gap-1.5"
                            >
                              {slot.video && (
                                <Video
                                  className="h-3.5 w-3.5 text-emerald-600"
                                  aria-label="Video consultation"
                                />
                              )}
                              {slot.label}
                              {multiBranch && slot.branch && (
                                <span className="text-xs font-normal text-gray-500">
                                  · {slot.branch}
                                </span>
                              )}
                            </span>
                          ))}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="mt-6 grid gap-2">
                {doctor.bookingUrl && (
                  <Button size="lg" className="w-full" asChild>
                    <a href={doctor.bookingUrl} rel="noopener">
                      <CalendarCheck className="mr-1.5 h-4 w-4" />
                      Book appointment
                    </a>
                  </Button>
                )}
                {doctor.profileUrl && (
                  <Button
                    size="lg"
                    variant="outline"
                    className="w-full"
                    asChild
                  >
                    <a href={doctor.profileUrl} rel="noopener">
                      View on hospital website
                      <ExternalLink className="ml-1.5 h-4 w-4" />
                    </a>
                  </Button>
                )}
              </div>
            </div>
          </aside>
        </div>
      </section>

      {doctor.relatedDoctors.length > 0 && (
        <section className="border-t border-gray-100 bg-gray-50/60 py-16 sm:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <Reveal>
              <SectionHeading
                eyebrow="You may also consider"
                title={`More ${role ? `${role.toLowerCase()} ` : ""}doctors at ${doctor.hospital.name}`}
              />
            </Reveal>
            <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
              {doctor.relatedDoctors.map((item) => (
                <DoctorCard
                  key={item.id}
                  doctor={item}
                  showHospital={false}
                  headingLevel="h3"
                />
              ))}
            </div>
          </div>
        </section>
      )}

      <CtaBand
        eyebrow="For hospitals"
        title="List your doctors and take bookings online"
        description="Every hospital on the platform gets a public website, online booking and a place in this directory."
      />
    </>
  );
}
