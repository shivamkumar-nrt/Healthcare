import type { Metadata } from "next";
import Link from "next/link";
import { X } from "lucide-react";
import { PageHero } from "@/components/admin/landing/MarketingPrimitives";
import { DirectorySearch } from "@/components/admin/directory/DirectorySearch";
import {
  Chip,
  DirectoryEmpty,
  DirectoryPagination,
  DoctorCard,
  ResultsSummary,
} from "@/components/admin/directory/DirectoryCards";
import { directoryListMetadata } from "@/components/admin/directory/directory-seo";
import { directoryHref } from "@/lib/directory-paths";
import {
  DOCTOR_GENDERS,
  DOCTOR_SORTS,
  FEE_RANGES,
  PAGE_SIZES,
  doctorFilterParams,
  getDirectoryDoctors,
  getDirectoryFilters,
  parseDirectoryQuery,
} from "@/services/public-directory.server";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<Metadata> {
  return directoryListMetadata(
    "doctors",
    parseDirectoryQuery(await searchParams, DOCTOR_SORTS),
  );
}

export default async function DoctorsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const query = parseDirectoryQuery(await searchParams, DOCTOR_SORTS);
  const [result, filters] = await Promise.all([
    getDirectoryDoctors(query),
    getDirectoryFilters(),
  ]);

  const linkParams = {
    q: query.search,
    specialty: query.specialty,
    city: query.city,
    hospital: query.hospital,
    ...doctorFilterParams(query),
    sortBy: query.sortBy,
    limit: query.limit === PAGE_SIZES[0] ? undefined : query.limit,
  };
  const hospitalName =
    query.hospital && result?.items[0]?.hospital.slug === query.hospital
      ? result.items[0].hospital.name
      : query.hospital;
  const active = [
    query.search && `“${query.search}”`,
    query.specialty,
    query.city,
    hospitalName,
    DOCTOR_GENDERS.find((option) => option.value === query.gender)?.label,
    query.language && `Speaks ${query.language}`,
    FEE_RANGES.find((range) => range.value === query.fee)?.label,
    query.teleconsultation && "Video consult",
    query.acceptingNewPatients && "Accepting new patients",
  ].filter((value): value is string => Boolean(value));

  return (
    <>
      <PageHero
        eyebrow={`${filters.doctorCount.toLocaleString("en-IN")} doctors listed`}
        title={
          <>
            Find a <span style={{ color: "var(--brand-primary)" }}>doctor</span>{" "}
            by specialty and city
          </>
        }
        description="Compare qualifications, experience, consultation fees and timings, then book with the doctor's hospital online."
      >
        <DirectorySearch
          base="/doctors"
          placeholder="Doctor name, specialty or hospital"
          specialties={filters.specialties.map((f) => ({
            value: f.name,
            label: `${f.name} (${f.count})`,
          }))}
          cities={filters.cities.map((f) => ({ value: f.name, label: f.name }))}
          sorts={DOCTOR_SORTS}
          pageSizes={PAGE_SIZES}
          hiddenHospital={query.hospital}
          doctorFilters={{
            genders: DOCTOR_GENDERS,
            fees: FEE_RANGES,
            languages: filters.languages.map((f) => ({
              value: f.name,
              label: `${f.name} (${f.count})`,
            })),
          }}
          values={{
            q: query.search,
            specialty: query.specialty,
            city: query.city,
            gender: query.gender,
            language: query.language,
            fee: query.fee,
            teleconsultation: query.teleconsultation,
            acceptingNewPatients: query.acceptingNewPatients,
            sortBy: query.sortBy,
            limit: String(query.limit),
          }}
        />
        {query.hospital && (
          <div className="mt-4 flex justify-center">
            <Link
              href={directoryHref("/doctors", {
                ...linkParams,
                hospital: undefined,
              })}
              className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 py-1 text-sm text-gray-700 hover:border-gray-300"
            >
              At {hospitalName}
              <X className="h-3.5 w-3.5" aria-label="Remove hospital filter" />
            </Link>
          </div>
        )}
      </PageHero>

      <section className="bg-gray-50/60 py-14 sm:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          {result === null ? (
            <DirectoryEmpty
              title="The directory could not be loaded"
              text="Please try again in a moment."
            />
          ) : result.items.length === 0 ? (
            <DirectoryEmpty
              title="No doctors match your search"
              text="Try another specialty or city, remove a filter, or search with fewer words."
              resetHref={active.length ? "/doctors" : undefined}
            />
          ) : (
            <>
              <ResultsSummary
                total={result.totalItems}
                noun={["doctor", "doctors"]}
                filters={active}
              />
              <div className="mt-6 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                {result.items.map((doctor) => (
                  <DoctorCard key={doctor.id} doctor={doctor} />
                ))}
              </div>
              <DirectoryPagination
                base="/doctors"
                params={linkParams}
                currentPage={result.currentPage}
                totalPages={result.totalPages}
              />
            </>
          )}

          {filters.specialties.length > 0 && (
            <div className="mt-16 border-t border-gray-200 pt-10">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-gray-500">
                Popular specialties
              </h2>
              <div className="mt-4 flex flex-wrap gap-2">
                {filters.specialties.slice(0, 30).map((facet) => (
                  <Chip
                    key={facet.name}
                    href={directoryHref("/doctors", { specialty: facet.name })}
                  >
                    {facet.name}
                  </Chip>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
