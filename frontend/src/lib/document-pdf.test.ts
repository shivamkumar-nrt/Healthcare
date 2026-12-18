import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import {
  buildPdfUrlWithDisposition,
  downloadPdf,
  openInlinePdf,
} from "./document-pdf.ts";

const originalWindow = globalThis.window;
const originalDocument = globalThis.document;

afterEach(() => {
  globalThis.window = originalWindow;
  globalThis.document = originalDocument;
});

describe("document pdf helpers", () => {
  test("appends inline disposition when opening a pdf", () => {
    const calls: Array<[string, string, string]> = [];
    globalThis.window = {
      open: (url: string, target?: string, features?: string) => {
        calls.push([url, target ?? "", features ?? ""]);
        return null;
      },
    } as unknown as Window & typeof globalThis;

    openInlinePdf("/api/v1/billing/invoices/invoice-1/pdf");

    assert.deepEqual(calls, [
      [
        "/api/v1/billing/invoices/invoice-1/pdf?disposition=inline",
        "_blank",
        "noopener,noreferrer",
      ],
    ]);
  });

  test("creates attachment link when downloading a pdf", () => {
    const clicked: string[] = [];
    const appended: string[] = [];
    const removed: string[] = [];
    globalThis.document = {
      body: {
        appendChild: (node: { href: string }) => {
          appended.push(node.href);
          return node;
        },
        removeChild: (node: { href: string }) => {
          removed.push(node.href);
          return node;
        },
      },
      createElement: () =>
        ({
          href: "",
          target: "",
          rel: "",
          click() {
            clicked.push(this.href);
          },
        }) as HTMLAnchorElement,
    } as unknown as Document;

    downloadPdf("/api/v1/appointments/appointment-1/prescription/pdf");

    assert.deepEqual(appended, [
      "/api/v1/appointments/appointment-1/prescription/pdf?disposition=attachment",
    ]);
    assert.deepEqual(clicked, [
      "/api/v1/appointments/appointment-1/prescription/pdf?disposition=attachment",
    ]);
    assert.deepEqual(removed, [
      "/api/v1/appointments/appointment-1/prescription/pdf?disposition=attachment",
    ]);
  });

  test("preserves existing query params when adding disposition", () => {
    assert.equal(
      buildPdfUrlWithDisposition(
        "/api/v1/billing/invoices/invoice-1/pdf?foo=bar",
        "attachment",
      ),
      "/api/v1/billing/invoices/invoice-1/pdf?foo=bar&disposition=attachment",
    );
  });
});
