import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import {
  ArrowRight,
  Building2,
  CalendarCheck,
  CheckCircle2,
  Clock,
  ExternalLink,
  Globe,
  Languages,
  Mail,
  MapPin,
  Navigation,
  Phone,
  Quote,
  Star,
  Stethoscope,
  Users,
  Video,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  CtaBand,
  PageHero,
  Reveal,
  SectionHeading,
} from "@/components/admin/landing/MarketingPrimitives";
import {
  DoctorCard,
  HospitalLogo,
  formatFee,
} from "@/components/admin/directory/DirectoryCards";
import { jsonLd } from "@/components/admin/directory/directory-seo";
import { buildSeoMetadata } from "@/lib/seo";
import { directoryHref } from "@/lib/directory-paths";
import {
  getDirectoryHospital,
  type DirectoryHospitalDetail,
} from "@/services/public-directory.server";

type Params = Promise<{ slug: string }>;

function plural(count: number, one: string, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`;
}

function mapsHref(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function feeRange(hospital: DirectoryHospitalDetail): string | null {
  const { minFee, maxFee } = hospital.stats;
  const min = formatFee(minFee, hospital.currencySymbol);
  const max = formatFee(maxFee, hospital.currencySymbol);
  if (!min || !max) return null;
  return min === max ? min : `${min} – ${max}`;
}

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const hospital = await getDirectoryHospital((await params).slug);
  if (!hospital) {
    return buildSeoMetadata({ title: "Hospital not found" });
  }
  const place = hospital.cities.length
    ? ` in ${hospital.cities.join(", ")}`
    : "";
  const specialties = hospital.specialties.slice(0, 4).join(", ");
  return buildSeoMetadata({
    title: `${hospital.name}${place}`,
    description:
      hospital.description?.slice(0, 160) ||
      `${hospital.name}${place}: ${hospital.doctorCount} doctors${
        specialties ? ` in ${specialties}` : ""
      }. See timings, branches and book an appointment online.`,
  });
}

export default async function HospitalPage({ params }: { params: Params }) {
  const hospital = await getDirectoryHospital((await params).slug);
  if (!hospital) notFound();

  const { stats, content } = hospital;
  const fees = feeRange(hospital);
  const website = hospital.website ?? hospital.siteUrl;
  const aboutImage = content.aboutImage ?? content.heroImage;
  const aboutText =
    content.aboutText && content.aboutText !== hospital.description
      ? content.aboutText
      : null;
  const departments = hospital.departments.length
    ? hospital.departments
    : hospital.specialties.map((name) => ({
        name,
        description: null,
        doctorCount: hospital.doctors.filter(
          (doctor) => doctor.specialization === name,
        ).length,
      }));

  const glance = [
    { icon: Users, value: String(stats.doctorCount), label: "Doctors" },
    {
      icon: Stethoscope,
      value: String(stats.specialtyCount),
      label: "Specialties",
    },
    { icon: Building2, value: String(stats.branchCount), label: "Branches" },
    ...(fees
      ? [{ icon: Wallet, value: fees, label: "Consultation fees" }]
      : []),
  ];

  const structured = {
    "@context": "https://schema.org",
    "@type": "MedicalOrganization",
    name: hospital.name,
    ...(hospital.description ? { description: hospital.description } : {}),
    ...(hospital.siteUrl ? { url: hospital.siteUrl } : {}),
    ...(hospital.logoUrl ? { logo: hospital.logoUrl } : {}),
    ...(content.heroImage ? { image: content.heroImage } : {}),
    ...(hospital.phone ? { telephone: hospital.phone } : {}),
    ...(hospital.email ? { email: hospital.email } : {}),
    ...(hospital.website ? { sameAs: [hospital.website] } : {}),
    ...(hospital.specialties.length
      ? { medicalSpecialty: hospital.specialties }
      : {}),
    ...(hospital.branches.length
      ? {
          address: hospital.branches
            .filter((branch) => branch.address)
            .map((branch) => ({
              "@type": "PostalAddress",
              streetAddress: branch.address,
              ...(branch.city ? { addressLocality: branch.city } : {}),
            })),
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
        eyebrow={hospital.cities.join(" · ") || "Hospital"}
        crumbs={[
          { href: "/", label: "Home" },
          { href: "/hospitals", label: "Hospitals" },
          { label: hospital.name },
        ]}
        title={
          <span className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <HospitalLogo
              name={hospital.name}
              logoUrl={hospital.logoUrl}
              color={hospital.primaryColor}
              size="lg"
            />
            <span>{hospital.name}</span>
          </span>
        }
        description={hospital.tagline ?? undefined}
      >
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-gray-600">
            {hospital.address && (
              <li className="flex items-center gap-2">
                <MapPin
                  className="h-4 w-4"
                  style={{ color: "var(--brand-primary)" }}
                />
                {hospital.address}
              </li>
            )}
            {hospital.phone && (
              <li className="flex items-center gap-2">
                <Phone
                  className="h-4 w-4"
                  style={{ color: "var(--brand-primary)" }}
                />
                <a
                  href={`tel:${hospital.phone}`}
                  className="hover:text-gray-900"
                >
                  {hospital.phone}
                </a>
              </li>
            )}
            {stats.teleconsultation && (
              <li className="flex items-center gap-2">
                <Video className="h-4 w-4 text-emerald-600" />
                Video consultations
              </li>
            )}
          </ul>
          <div className="flex flex-col gap-3 sm:flex-row">
            {hospital.bookingUrl && (
              <Button size="lg" className="group" asChild>
                <a href={hospital.bookingUrl} rel="noopener">
                  <CalendarCheck className="mr-1.5 h-4 w-4" />
                  Book appointment
                </a>
              </Button>
            )}
            {hospital.siteUrl && (
              <Button
                size="lg"
                variant="outline"
                className="bg-white/80"
                asChild
              >
                <a href={hospital.siteUrl} rel="noopener">
                  Visit website
                  <ExternalLink className="ml-1.5 h-4 w-4" />
                </a>
              </Button>
            )}
          </div>
        </div>
      </PageHero>

      {/* At a glance: directory facts plus the hospital's own highlights */}
      <section className="border-b border-gray-100 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {glance.map((item) => (
              <div
                key={item.label}
                className="flex flex-col rounded-2xl border border-gray-200 bg-gray-50/60 p-4"
              >
                <item.icon
                  className="h-5 w-5"
                  style={{ color: "var(--brand-primary)" }}
                />
                <dt className="order-last text-xs font-medium text-gray-500">
                  {item.label}
                </dt>
                <dd className="mt-3 text-xl font-bold tracking-tight text-gray-900">
                  {item.value}
                </dd>
              </div>
            ))}
            {content.highlights.slice(0, 8 - glance.length).map((item) => (
              <div
                key={`${item.value}-${item.label}`}
                className="flex flex-col rounded-2xl border border-gray-200 bg-gray-50/60 p-4"
              >
                <CheckCircle2
                  className="h-5 w-5"
                  style={{ color: "var(--brand-primary)" }}
                />
                <dt className="order-last text-xs font-medium text-gray-500">
                  {item.label}
                </dt>
                <dd className="mt-3 text-xl font-bold tracking-tight text-gray-900">
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="py-16 sm:py-20">
        <div className="mx-auto grid max-w-7xl gap-12 px-4 sm:px-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:px-8">
          <div className="space-y-12">
            <Reveal className="">
              <h2 className="text-2xl font-bold tracking-tight">
                About {hospital.name}
              </h2>
              {aboutImage && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={aboutImage}
                  alt={hospital.name}
                  loading="lazy"
                  className="mt-5 aspect-[16/7] w-full rounded-2xl border border-gray-200 object-cover"
                />
              )}
              <p className="mt-5 whitespace-pre-line text-base leading-relaxed text-gray-600">
                {hospital.description ||
                  `${hospital.name} is listed in our directory with ${plural(
                    hospital.doctorCount,
                    "doctor",
                  )}${hospital.specialties.length ? `, covering ${hospital.specialties.slice(0, 5).join(", ")}` : ""}. See its doctors and branches below and book an appointment on its website.`}
              </p>
              {aboutText && (
                <div className="mt-6">
                  {content.aboutTitle && (
                    <h3 className="text-lg font-semibold text-gray-900">
                      {content.aboutTitle}
                    </h3>
                  )}
                  <p className="mt-2 whitespace-pre-line text-base leading-relaxed text-gray-600">
                    {aboutText}
                  </p>
                </div>
              )}
            </Reveal>

            {content.features.length > 0 && (
              <Reveal className="">
                <h2 className="text-2xl font-bold tracking-tight">
                  Why patients choose us
                </h2>
                <ul className="mt-5 grid gap-4 sm:grid-cols-2">
                  {content.features.map((feature) => (
                    <li
                      key={feature.title}
                      className="flex items-start gap-3 rounded-xl border border-gray-200 bg-white p-4"
                    >
                      <CheckCircle2
                        className="mt-0.5 h-5 w-5 shrink-0"
                        style={{ color: "var(--brand-primary)" }}
                      />
                      <div>
                        <h3 className="text-sm font-semibold text-gray-900">
                          {feature.title}
                        </h3>
                        {feature.description && (
                          <p className="mt-1 text-sm text-gray-600">
                            {feature.description}
                          </p>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </Reveal>
            )}

            {content.services.length > 0 && (
              <Reveal className="">
                <h2 className="text-2xl font-bold tracking-tight">
                  {content.servicesTitle ?? "Services & facilities"}
                </h2>
                <ul className="mt-5 grid gap-4 sm:grid-cols-2">
                  {content.services.map((service) => (
                    <li
                      key={service.title}
                      className="rounded-xl border border-gray-200 bg-white p-4"
                    >
                      <h3 className="text-sm font-semibold text-gray-900">
                        {service.title}
                      </h3>
                      {service.description && (
                        <p className="mt-1 text-sm text-gray-600">
                          {service.description}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </Reveal>
            )}
          </div>

          <aside className="space-y-6">
            <Reveal className="">
              <div className="rounded-2xl border border-gray-200 bg-white p-6">
                <h2 className="text-lg font-semibold">Contact</h2>
                <ul className="mt-4 space-y-3 text-sm text-gray-600">
                  {hospital.phone && (
                    <li className="flex items-start gap-2">
                      <Phone className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                      <a
                        href={`tel:${hospital.phone}`}
                        className="hover:text-gray-900"
                      >
                        {hospital.phone}
                      </a>
                    </li>
                  )}
                  {hospital.email && (
                    <li className="flex items-start gap-2">
                      <Mail className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                      <a
                        href={`mailto:${hospital.email}`}
                        className="break-all hover:text-gray-900"
                      >
                        {hospital.email}
                      </a>
                    </li>
                  )}
                  {website && (
                    <li className="flex items-start gap-2">
                      <Globe className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                      <a
                        href={website}
                        rel="noopener"
                        className="break-all hover:text-gray-900"
                      >
                        {website.replace(/^https?:\/\//, "")}
                      </a>
                    </li>
                  )}
                  {stats.languages.length > 0 && (
                    <li className="flex items-start gap-2">
                      <Languages className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                      Doctors speak {stats.languages.join(", ")}
                    </li>
                  )}
                </ul>
                {hospital.bookingUrl && (
                  <Button size="lg" className="mt-5 w-full" asChild>
                    <a href={hospital.bookingUrl} rel="noopener">
                      <CalendarCheck className="mr-1.5 h-4 w-4" />
                      Book appointment
                    </a>
                  </Button>
                )}
              </div>
            </Reveal>

            <Reveal className="">
              <div className="rounded-2xl border border-gray-200 bg-white p-6">
                <h2 className="text-lg font-semibold">
                  {hospital.branches.length > 1
                    ? "Branches"
                    : "Location & timings"}
                </h2>
                {hospital.branches.length === 0 ? (
                  <p className="mt-3 text-sm text-gray-600">
                    Contact the hospital for its address and timings.
                  </p>
                ) : (
                  <ul className="mt-4 divide-y divide-gray-100">
                    {hospital.branches.map((branch) => (
                      <li
                        key={branch.name}
                        className="py-4 first:pt-0 last:pb-0"
                      >
                        <p className="flex items-center gap-2 font-medium text-gray-900">
                          {branch.name}
                          {branch.isPrimary && hospital.branches.length > 1 && (
                            <span
                              className="rounded-full px-2 py-0.5 text-[11px] font-semibold text-white"
                              style={{
                                backgroundColor: "var(--brand-primary)",
                              }}
                            >
                              Main
                            </span>
                          )}
                        </p>
                        <div className="mt-2 space-y-1.5 text-sm text-gray-600">
                          {branch.address && (
                            <p className="flex items-start gap-2">
                              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                              {branch.address}
                            </p>
                          )}
                          {branch.operatingHours && (
                            <p className="flex items-start gap-2">
                              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                              {branch.operatingHours}
                            </p>
                          )}
                          {branch.phone && (
                            <p className="flex items-start gap-2">
                              <Phone className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                              <a
                                href={`tel:${branch.phone}`}
                                className="hover:text-gray-900"
                              >
                                {branch.phone}
                              </a>
                            </p>
                          )}
                          {branch.email && (
                            <p className="flex items-start gap-2">
                              <Mail className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                              <a
                                href={`mailto:${branch.email}`}
                                className="break-all hover:text-gray-900"
                              >
                                {branch.email}
                              </a>
                            </p>
                          )}
                          {branch.address && (
                            <a
                              href={mapsHref(
                                `${hospital.name}, ${branch.address}`,
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 pt-1 text-xs font-semibold"
                              style={{ color: "var(--brand-primary)" }}
                            >
                              <Navigation className="h-3.5 w-3.5" />
                              Get directions
                            </a>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Reveal>
          </aside>
        </div>
      </section>

      {departments.length > 0 && (
        <section className="border-t border-gray-100 py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <Reveal>
              <SectionHeading
                eyebrow="Specialties"
                title="Departments & specialties"
                description="Pick a department to see its doctors, timings and fees."
              />
            </Reveal>
            <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {departments.map((dept) => (
                <Link
                  key={dept.name}
                  href={directoryHref("/doctors", {
                    hospital: hospital.slug,
                    specialty: dept.name,
                  })}
                  className="group flex h-full min-w-0 flex-col rounded-2xl border border-gray-200 bg-white p-5 transition-colors hover:border-[color-mix(in_srgb,var(--brand-primary)_40%,transparent)]"
                >
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="flex items-center gap-2 font-semibold text-gray-900">
                      <Stethoscope
                        className="h-4 w-4 shrink-0"
                        style={{ color: "var(--brand-primary)" }}
                      />
                      {dept.name}
                    </h3>
                    {dept.doctorCount > 0 && (
                      <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">
                        {plural(dept.doctorCount, "doctor")}
                      </span>
                    )}
                  </div>
                  {dept.description && (
                    <p className="mt-2 text-sm leading-relaxed text-gray-600">
                      {dept.description}
                    </p>
                  )}
                  <span
                    className="mt-auto inline-flex items-center gap-1 pt-4 text-sm font-semibold"
                    style={{ color: "var(--brand-primary)" }}
                  >
                    See doctors
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="border-t border-gray-100 bg-gray-50/60 py-16 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <Reveal>
            <SectionHeading
              eyebrow="Doctors"
              title={`Doctors at ${hospital.name}`}
              description={
                hospital.doctors.length
                  ? "See each doctor's qualifications, experience and consultation timings."
                  : "This hospital has not listed its doctors yet."
              }
            />
          </Reveal>
          {hospital.doctors.length > 0 && (
            <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {hospital.doctors.map((doctor) => (
                <DoctorCard
                  key={doctor.id}
                  doctor={doctor}
                  showHospital={false}
                  headingLevel="h3"
                />
              ))}
            </div>
          )}
          <div className="mt-12 text-center">
            <Link
              href="/hospitals"
              className="inline-flex items-center gap-1.5 text-sm font-semibold"
              style={{ color: "var(--brand-primary)" }}
            >
              Browse more hospitals
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      {content.testimonials.length > 0 && (
        <section className="py-16 sm:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <Reveal>
              <SectionHeading
                eyebrow="Patient stories"
                title="What patients say"
                description={`Shared by ${hospital.name} on its website.`}
              />
            </Reveal>
            <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {content.testimonials.map((item) => (
                <figure
                  key={`${item.name}-${item.text.slice(0, 20)}`}
                  className="flex h-full flex-col rounded-2xl border border-gray-200 bg-white p-6"
                >
                  <Quote
                    className="h-6 w-6"
                    style={{ color: "var(--brand-primary)" }}
                  />
                  <blockquote className="mt-4 flex-1 text-sm leading-relaxed text-gray-700">
                    {item.text}
                  </blockquote>
                  <figcaption className="mt-5 flex items-center justify-between border-t border-gray-100 pt-4">
                    <span className="text-sm font-semibold text-gray-900">
                      {item.name}
                    </span>
                    {item.rating !== null && (
                      <span
                        className="flex items-center gap-0.5"
                        aria-label={`${item.rating} out of 5`}
                      >
                        {Array.from({ length: 5 }, (_, index) => (
                          <Star
                            key={index}
                            className={`h-3.5 w-3.5 ${
                              index < (item.rating ?? 0)
                                ? "fill-amber-400 text-amber-400"
                                : "text-gray-300"
                            }`}
                          />
                        ))}
                      </span>
                    )}
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>
      )}

      <CtaBand
        eyebrow="For hospitals"
        title="Run your hospital on the same platform"
        description="OPD, IPD, pharmacy, lab, billing and insurance on one patient record, with your own website and online booking included."
      />
    </>
  );
}
