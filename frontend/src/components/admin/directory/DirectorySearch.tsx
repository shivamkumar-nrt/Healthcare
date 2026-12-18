"use client";

import { useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm, type UseFormRegisterReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  Languages,
  Loader2,
  MapPin,
  RotateCcw,
  Search,
  Stethoscope,
  UserRound,
  Video,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { directoryHref } from "@/lib/directory-paths";

/*
 * Search bar of the hospital and doctor directory. Filters live in the URL
 * (?q=&specialty=&city=...) so every result page is server-rendered, shareable
 * and indexable; submitting simply navigates to the new URL.
 */

const searchSchema = z.object({
  q: z.string().trim().max(80, "Use 80 characters or fewer"),
  specialty: z.string().max(80),
  city: z.string().max(80),
  sortBy: z.string().max(20),
  limit: z.string().max(3),
  gender: z.string().max(10),
  language: z.string().max(40),
  fee: z.string().max(20),
  teleconsultation: z.boolean(),
  acceptingNewPatients: z.boolean(),
});

type SearchValues = z.infer<typeof searchSchema>;

interface Option {
  value: string;
  label: string;
}

/** Doctor-only filters, shown in a second row when given. */
export interface DoctorFilterOptions {
  genders: readonly Option[];
  languages: readonly Option[];
  fees: readonly Option[];
}

const selectClass =
  "h-11 w-full appearance-none rounded-xl border border-gray-200 bg-white pl-10 pr-8 text-sm text-gray-900 shadow-sm outline-none transition focus:border-[var(--brand-primary)] focus:ring-4 focus:ring-[color-mix(in_srgb,var(--brand-primary)_15%,transparent)]";

export function DirectorySearch({
  base,
  placeholder,
  specialties,
  cities,
  sorts,
  pageSizes,
  values,
  hiddenHospital,
  doctorFilters,
}: {
  base: "/hospitals" | "/doctors";
  placeholder: string;
  specialties: Option[];
  cities: Option[];
  sorts: readonly Option[];
  pageSizes: readonly number[];
  values: Partial<SearchValues>;
  /** Kept when searching doctors from a hospital's page. */
  hiddenHospital?: string;
  doctorFilters?: DoctorFilterOptions;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<SearchValues>({
    resolver: zodResolver(searchSchema),
    defaultValues: {
      q: values.q ?? "",
      specialty: values.specialty ?? "",
      city: values.city ?? "",
      sortBy: values.sortBy ?? sorts[0]?.value ?? "",
      limit: values.limit ?? String(pageSizes[0]),
      gender: values.gender ?? "",
      language: values.language ?? "",
      fee: values.fee ?? "",
      teleconsultation: values.teleconsultation ?? false,
      acceptingNewPatients: values.acceptingNewPatients ?? false,
    },
  });

  const onSubmit = (data: SearchValues) => {
    startTransition(() => {
      router.push(
        directoryHref(base, {
          q: data.q,
          specialty: data.specialty,
          city: data.city,
          hospital: hiddenHospital,
          ...(doctorFilters && {
            gender: data.gender,
            language: data.language,
            fee: data.fee,
            teleconsultation: data.teleconsultation ? "true" : undefined,
            acceptingNewPatients: data.acceptingNewPatients
              ? "true"
              : undefined,
          }),
          sortBy: data.sortBy === sorts[0]?.value ? undefined : data.sortBy,
          limit: data.limit === String(pageSizes[0]) ? undefined : data.limit,
        }),
      );
    });
  };

  const hasFilters = Boolean(
    values.q ||
    values.specialty ||
    values.city ||
    hiddenHospital ||
    values.gender ||
    values.language ||
    values.fee ||
    values.teleconsultation ||
    values.acceptingNewPatients,
  );

  /** Registers a field that searches again as soon as it changes. */
  const instant = (name: keyof SearchValues) => {
    const field = register(name);
    return {
      ...field,
      onChange: async (event: { target: unknown; type?: unknown }) => {
        await field.onChange(event);
        void handleSubmit(onSubmit)();
      },
    };
  };

  return (
    <form
      role="search"
      onSubmit={handleSubmit(onSubmit)}
      className="mx-auto max-w-5xl rounded-2xl border border-gray-200 bg-white/90 p-3 shadow-xl shadow-gray-200/60 backdrop-blur"
    >
      <div className="grid gap-3 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
        <div>
          <label htmlFor="directory-q" className="sr-only">
            Search
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              id="directory-q"
              type="search"
              placeholder={placeholder}
              autoComplete="off"
              aria-invalid={Boolean(errors.q)}
              {...register("q")}
              className={`${selectClass} pl-10`}
            />
          </div>
          {errors.q && (
            <p className="mt-1 text-xs text-red-600">{errors.q.message}</p>
          )}
        </div>

        <FilterSelect
          id="directory-specialty"
          label="Specialty"
          icon={<Stethoscope className="h-4 w-4" />}
          {...register("specialty")}
        >
          <option value="">All specialties</option>
          {specialties.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </FilterSelect>

        <FilterSelect
          id="directory-city"
          label="City"
          icon={<MapPin className="h-4 w-4" />}
          {...register("city")}
        >
          <option value="">All cities</option>
          {cities.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </FilterSelect>

        <Button
          type="submit"
          size="lg"
          disabled={pending}
          className="h-11 rounded-xl px-6 shadow-lg shadow-[color-mix(in_srgb,var(--brand-primary)_30%,transparent)]"
        >
          {pending ? (
            <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
          ) : (
            <Search className="mr-1.5 h-4 w-4" />
          )}
          Search
        </Button>
      </div>

      {doctorFilters && (
        <div className="mt-3 grid gap-3 sm:grid-cols-3 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto_auto] lg:items-center">
          <FilterSelect
            id="directory-gender"
            label="Doctor gender"
            icon={<UserRound className="h-4 w-4" />}
            {...instant("gender")}
          >
            <option value="">Any gender</option>
            {doctorFilters.genders.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect
            id="directory-language"
            label="Language"
            icon={<Languages className="h-4 w-4" />}
            {...instant("language")}
          >
            <option value="">Any language</option>
            {doctorFilters.languages.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect
            id="directory-fee"
            label="Consultation fee"
            icon={<Wallet className="h-4 w-4" />}
            {...instant("fee")}
          >
            <option value="">Any fee</option>
            {doctorFilters.fees.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </FilterSelect>
          <FilterToggle
            id="directory-video"
            icon={<Video className="h-4 w-4" />}
            label="Video consult"
            {...instant("teleconsultation")}
          />
          <FilterToggle
            id="directory-new-patients"
            label="Accepting new patients"
            {...instant("acceptingNewPatients")}
          />
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 px-1 pt-3">
        <div className="flex flex-wrap items-center gap-3 text-sm text-gray-600">
          <label htmlFor="directory-sort">Sort by</label>
          <select
            id="directory-sort"
            {...instant("sortBy")}
            className="h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-sm text-gray-900 outline-none focus:border-[var(--brand-primary)]"
          >
            {sorts.map((sort) => (
              <option key={sort.value} value={sort.value}>
                {sort.label}
              </option>
            ))}
          </select>
          <label htmlFor="directory-limit" className="ml-2">
            Per page
          </label>
          <select
            id="directory-limit"
            {...instant("limit")}
            className="h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-sm text-gray-900 outline-none focus:border-[var(--brand-primary)]"
          >
            {pageSizes.map((size) => (
              <option key={size} value={String(size)}>
                {size}
              </option>
            ))}
          </select>
        </div>
        {hasFilters && (
          <Link
            href={base}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-600 transition-colors hover:text-gray-900"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset filters
          </Link>
        )}
      </div>
    </form>
  );
}

function FilterSelect({
  id,
  label,
  icon,
  children,
  ...field
}: {
  id: string;
  label: string;
  icon: ReactNode;
  children: ReactNode;
} & UseFormRegisterReturn) {
  return (
    <div className="relative">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400">
        {icon}
      </span>
      <select id={id} {...field} className={selectClass}>
        {children}
      </select>
      <svg
        aria-hidden
        viewBox="0 0 20 20"
        className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
        fill="currentColor"
      >
        <path d="M5.3 7.3a1 1 0 0 1 1.4 0L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 0-1.4Z" />
      </svg>
    </div>
  );
}

function FilterToggle({
  id,
  label,
  icon,
  ...field
}: {
  id: string;
  label: string;
  icon?: ReactNode;
} & UseFormRegisterReturn) {
  return (
    <label
      htmlFor={id}
      className="flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-gray-200 bg-white px-3.5 text-sm text-gray-700 shadow-sm transition has-[:checked]:border-[var(--brand-primary)] has-[:checked]:bg-[color-mix(in_srgb,var(--brand-primary)_8%,white)] has-[:checked]:text-gray-900 has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-[color-mix(in_srgb,var(--brand-primary)_15%,transparent)]"
    >
      <input
        id={id}
        type="checkbox"
        {...field}
        className="h-4 w-4 rounded border-gray-300 accent-[var(--brand-primary)]"
      />
      {icon && <span className="text-gray-400">{icon}</span>}
      <span className="whitespace-nowrap">{label}</span>
    </label>
  );
}
