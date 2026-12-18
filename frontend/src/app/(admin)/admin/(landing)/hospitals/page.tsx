import type { Metadata } from "next";
import { PageHero } from "@/components/admin/landing/MarketingPrimitives";
import { DirectorySearch } from "@/components/admin/directory/DirectorySearch";
import {
  Chip,
  DirectoryEmpty,
  DirectoryPagination,
  HospitalCard,
  ResultsSummary,
} from "@/components/admin/directory/DirectoryCards";
import { directoryListMetadata } from "@/components/admin/directory/directory-seo";
import { directoryHref } from "@/lib/directory-paths";
import {
  HOSPITAL_SORTS,
  PAGE_SIZES,
  getDirectoryFilters,
  getDirectoryHospitals,
  parseDirectoryQuery,
} from "@/services/public-directory.server";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<Metadata> {
  return directoryListMetadata(
    "hospitals",
    parseDirectoryQuery(await searchParams, HOSPITAL_SORTS),
  );
}

export default async function HospitalsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const query = parseDirectoryQuery(await searchParams, HOSPITAL_SORTS);
  const [result, filters] = await Promise.all([
    getDirectoryHospitals({ ...query, hospital: undefined }),
    getDirectoryFilters(),
  ]);

  const linkParams = {
    q: query.search,
    specialty: query.specialty,
    city: query.city,
    sortBy: query.sortBy,
    limit: query.limit === PAGE_SIZES[0] ? undefined : query.limit,
  };
  const active = [
    query.search && `“${query.search}”`,
    query.specialty,
    query.city,
  ].filter((value): value is string => Boolean(value));

  return (
    <>
      <PageHero
        eyebrow={`${filters.hospitalCount.toLocaleString("en-IN")} hospitals and clinics`}
        title={
          <>
            Find the right{" "}
            <span style={{ color: "var(--brand-primary)" }}>hospital</span> near
            you
          </>
        }
        description="Search hospitals and clinics by specialty and city, see their departments and doctors, and book on their own website."
      >
        <DirectorySearch
          base="/hospitals"
          placeholder="Hospital name, specialty or city"
          specialties={filters.specialties.map((f) => ({
            value: f.name,
            label: `${f.name} (${f.count})`,
          }))}
          cities={filters.cities.map((f) => ({
            value: f.name,
            label: `${f.name} (${f.count})`,
          }))}
          sorts={HOSPITAL_SORTS}
          pageSizes={PAGE_SIZES}
          values={{
            q: query.search,
            specialty: query.specialty,
            city: query.city,
            sortBy: query.sortBy,
            limit: String(query.limit),
          }}
        />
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
              title="No hospitals match your search"
              text="Try another specialty or city, or search with fewer words."
              resetHref={active.length ? "/hospitals" : undefined}
            />
          ) : (
            <>
              <ResultsSummary
                total={result.totalItems}
                noun={["hospital", "hospitals"]}
                filters={active}
              />
              <div className="mt-6 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                {result.items.map((hospital) => (
                  <HospitalCard key={hospital.slug} hospital={hospital} />
                ))}
              </div>
              <DirectoryPagination
                base="/hospitals"
                params={linkParams}
                currentPage={result.currentPage}
                totalPages={result.totalPages}
              />
            </>
          )}

          {filters.specialties.length > 0 && (
            <div className="mt-16 border-t border-gray-200 pt-10">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-gray-500">
                Browse by specialty
              </h2>
              <div className="mt-4 flex flex-wrap gap-2">
                {filters.specialties.slice(0, 30).map((facet) => (
                  <Chip
                    key={facet.name}
                    href={directoryHref("/hospitals", {
                      specialty: facet.name,
                    })}
                  >
                    {facet.name}
                  </Chip>
                ))}
              </div>
            </div>
          )}
          {filters.cities.length > 0 && (
            <div className="mt-8">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-gray-500">
                Browse by city
              </h2>
              <div className="mt-4 flex flex-wrap gap-2">
                {filters.cities.slice(0, 30).map((facet) => (
                  <Chip
                    key={facet.name}
                    href={directoryHref("/hospitals", { city: facet.name })}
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
