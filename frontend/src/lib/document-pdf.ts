"use client";

function withDisposition(url: string, disposition: "inline" | "attachment") {
  const target = new URL(url, "https://klinivate.local");
  target.searchParams.set("disposition", disposition);
  return `${target.pathname}${target.search}${target.hash}`;
}

export function openInlinePdf(url: string) {
  if (typeof window === "undefined") {
    return;
  }

  window.open(withDisposition(url, "inline"), "_blank", "noopener,noreferrer");
}

export function downloadPdf(url: string) {
  if (typeof document === "undefined") {
    return;
  }

  const anchor = document.createElement("a");
  anchor.href = withDisposition(url, "attachment");
  anchor.target = "_blank";
  anchor.rel = "noopener noreferrer";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

export function buildPdfUrlWithDisposition(
  url: string,
  disposition: "inline" | "attachment",
) {
  return withDisposition(url, disposition);
}

function fileNameFromDisposition(header: string | null): string | null {
  if (!header) {
    return null;
  }
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (encoded?.[1]) {
    try {
      return decodeURIComponent(encoded[1].trim());
    } catch {
      // fall through to the plain filename
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain?.[1]?.trim() || null;
}

/**
 * Fetches a file and saves it from this page, without opening a window.
 *
 * For saving several files in a row (Export all): a browser lets one click
 * open one window, so a loop of `downloadPdf` calls - each a `target=_blank`
 * link - had every file after the first blocked as a pop-up.
 */
export async function saveFileFromUrl(
  url: string,
  fallbackName: string,
  options: { pdf?: boolean } = {},
): Promise<void> {
  if (typeof document === "undefined") {
    return;
  }

  const response = await fetch(
    options.pdf ? withDisposition(url, "attachment") : url,
    { credentials: "same-origin" },
  );
  if (!response.ok) {
    throw new Error(`Download failed (${response.status})`);
  }
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download =
    fileNameFromDisposition(response.headers.get("content-disposition")) ??
    fallbackName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
