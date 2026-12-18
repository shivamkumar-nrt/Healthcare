import type { BmePage } from "@/services/biomedical.service";

type Cell = string | number | null | undefined;

function csvCell(value: Cell): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  // Typed-in text that starts like a formula would run when opened in Excel.
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function downloadCsv(fileName: string, head: string[], rows: Cell[][]) {
  const lines = [head, ...rows].map((row) => row.map(csvCell).join(","));
  // The leading mark tells Excel the file is UTF-8.
  const url = URL.createObjectURL(new Blob([`\uFEFF${lines.join("\r\n")}`], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

/** Every row of a paged list, not only the page on screen. */
export async function allPages<T>(load: (page: number, limit: number) => Promise<BmePage<T>>): Promise<T[]> {
  const limit = 100;
  const rows: T[] = [];
  for (let page = 1; ; page += 1) {
    const result = await load(page, limit);
    rows.push(...result.items);
    if (result.items.length < limit || rows.length >= result.total) return rows;
  }
}
