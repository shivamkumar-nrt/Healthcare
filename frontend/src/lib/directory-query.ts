/*
 * Query parsing for the public hospital and doctor directory, kept free of
 * server-only imports so it can be unit tested and shared.
 */

export const HOSPITAL_SORTS = [
  { value: "name", label: "Name (A–Z)" },
  { value: "name_desc", label: "Name (Z–A)" },
  { value: "newest", label: "Newest" },
] as const;

export const DOCTOR_SORTS = [
  { value: "name", label: "Name (A–Z)" },
  { value: "experience", label: "Most experienced" },
  { value: "fee_low", label: "Fee: low to high" },
  { value: "fee_high", label: "Fee: high to low" },
] as const;

export const PAGE_SIZES = [12, 24, 48] as const;

export const DOCTOR_GENDERS = [
  { value: "female", label: "Female doctor" },
  { value: "male", label: "Male doctor" },
] as const;

/** Fee bands of the doctor list, in each hospital's own currency. */
export const FEE_RANGES = [
  { value: "under-300", label: "Fee under 300", maxFee: 300 },
  { value: "300-600", label: "Fee 300 – 600", minFee: 300, maxFee: 600 },
  { value: "600-1000", label: "Fee 600 – 1,000", minFee: 600, maxFee: 1000 },
  { value: "over-1000", label: "Fee over 1,000", minFee: 1000 },
] as const satisfies readonly {
  value: string;
  label: string;
  minFee?: number;
  maxFee?: number;
}[];

export interface DirectoryQuery {
  search?: string;
  specialty?: string;
  city?: string;
  hospital?: string;
  /** Doctors only: video consultations offered. */
  teleconsultation?: boolean;
  /** Doctors only: accepting new patients. */
  acceptingNewPatients?: boolean;
  /** Doctors only: one of DOCTOR_GENDERS. */
  gender?: string;
  /** Doctors only: a consultation language. */
  language?: string;
  /** Doctors only: one of FEE_RANGES. */
  fee?: string;
  sortBy?: string;
  page?: number;
  limit?: number;
}

/** The doctor filters beyond search, specialty and city, as URL params. */
export function doctorFilterParams(query: DirectoryQuery) {
  return {
    teleconsultation: query.teleconsultation ? "true" : undefined,
    acceptingNewPatients: query.acceptingNewPatients ? "true" : undefined,
    gender: query.gender,
    language: query.language,
    fee: query.fee,
  };
}

const TEXT_LIMIT = 80;
const LANGUAGE_LIMIT = 40;

/**
 * Reads the directory filters from a page's search params, keeping only the
 * values the backend accepts so a hand-edited URL renders instead of 400ing.
 */
export function parseDirectoryQuery(
  params: Record<string, string | string[] | undefined>,
  allowedSorts: readonly { value: string }[],
): DirectoryQuery {
  const text = (key: string) => {
    const raw = params[key];
    const value = (Array.isArray(raw) ? raw[0] : raw)?.trim();
    return value ? value.slice(0, TEXT_LIMIT) : undefined;
  };
  const page = Number(text("page"));
  const limit = Number(text("limit"));
  const sortBy = text("sortBy");
  const hospital = text("hospital");
  const gender = text("gender");
  const fee = text("fee");
  const language = text("language");

  return {
    search: text("q"),
    specialty: text("specialty"),
    city: text("city"),
    hospital:
      hospital && /^[a-z0-9-]{1,63}$/i.test(hospital) ? hospital : undefined,
    teleconsultation: text("teleconsultation") === "true" || undefined,
    acceptingNewPatients: text("acceptingNewPatients") === "true" || undefined,
    gender: DOCTOR_GENDERS.some((option) => option.value === gender)
      ? gender
      : undefined,
    language: language ? language.slice(0, LANGUAGE_LIMIT) : undefined,
    fee: FEE_RANGES.some((range) => range.value === fee) ? fee : undefined,
    sortBy: allowedSorts.some((sort) => sort.value === sortBy)
      ? sortBy
      : undefined,
    page: Number.isInteger(page) && page > 1 && page <= 10_000 ? page : 1,
    limit: PAGE_SIZES.includes(limit as (typeof PAGE_SIZES)[number])
      ? limit
      : PAGE_SIZES[0],
  };
}

/** The backend's query for a directory query: a fee band becomes its bounds. */
export function directoryApiQuery(
  query: DirectoryQuery,
): Record<string, string | number | boolean | undefined> {
  const { fee, ...rest } = query;
  const range = FEE_RANGES.find((option) => option.value === fee);
  return {
    ...rest,
    minFee: range && "minFee" in range ? range.minFee : undefined,
    maxFee: range && "maxFee" in range ? range.maxFee : undefined,
  };
}
