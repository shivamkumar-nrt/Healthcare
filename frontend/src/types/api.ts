export interface ApiResponse<T> {
  statusCode: number;
  message: string;
  data: T;
  error: string | null;
}

export type SortDirection = "ASC" | "DESC";

export type PaginatedSortBy = [string, SortDirection][];

export interface PaginatedMeta {
  itemsPerPage: number;
  totalItems?: number;
  currentPage?: number;
  totalPages?: number;
  sortBy: PaginatedSortBy;
  searchBy?: string[];
  search?: string;
  select?: string[];
  filter?: Record<string, string | string[]>;
  cursor?: string;
}

export interface PaginatedLinks {
  first?: string;
  previous?: string;
  current: string;
  next?: string;
  last?: string;
}

export interface PaginatedData<T> {
  data: T[];
  meta: PaginatedMeta;
  links: PaginatedLinks;
}
