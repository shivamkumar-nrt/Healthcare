/**
 * Which column a table is sorted by, and what a click on a header does.
 *
 * Kept free of React so the rule is tested once and every table behaves the
 * same way: clicking the column already sorted flips it, and clicking a new
 * column starts at *that* column's natural direction rather than always at
 * ascending. Sorting "Orders" ascending puts the distributors nobody buys
 * from at the top, which is never what the click meant.
 */

export type SortDirection = 'ASC' | 'DESC';

export interface TableSort<Column extends string> {
  column: Column;
  direction: SortDirection;
}

/**
 * The direction a column opens at. Text reads A→Z; counts and dates read
 * largest and latest first, because that is the question being asked of them.
 */
export type SortDirections<Column extends string> = Readonly<
  Record<Column, SortDirection>
>;

/** The sort after clicking `column`, given where the table is now. */
export function toggleSort<Column extends string>(
  current: TableSort<Column>,
  column: Column,
  directions: SortDirections<Column>,
): TableSort<Column> {
  if (current.column === column) {
    return { column, direction: current.direction === 'ASC' ? 'DESC' : 'ASC' };
  }
  return { column, direction: directions[column] };
}

/** `nestjs-paginate`'s wire format: `sortBy=name:ASC`. */
export function sortParam<Column extends string>(sort: TableSort<Column>): string {
  return `${sort.column}:${sort.direction}`;
}

/**
 * What a header should announce to a screen reader, and to `aria-sort`.
 * A column that is not the sorted one is `none`, not "ascending by default" -
 * that would claim an order the table is not in.
 */
export function ariaSort<Column extends string>(
  sort: TableSort<Column>,
  column: Column,
): 'ascending' | 'descending' | 'none' {
  if (sort.column !== column) return 'none';
  return sort.direction === 'ASC' ? 'ascending' : 'descending';
}
