"use client";

import Link from "next/link";
import { ArrowLeft, FileText, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useClinicPublic } from "@/components/tenant/features/clinic-frontend/clinic-public-context";
import {
  buildLegalDocument,
  type LegalDocument,
  type LegalDocumentKind,
} from "@/lib/legal-content";

/**
 * Body of the Privacy Policy / Terms pages, styled like the clinic website's
 * own pages (About, Services): a tinted header band, then the text.
 */
export function LegalDocumentView({
  document,
  otherHref,
}: {
  document: LegalDocument;
  /** Where the link to the other legal page points. */
  otherHref: string;
}) {
  const Icon = document.kind === "privacy" ? ShieldCheck : FileText;
  const otherLabel =
    document.kind === "privacy" ? "Terms of Use" : "Privacy Policy";

  return (
    <div>
      <div className="border-b border-gray-200 bg-gradient-to-r from-[var(--brand-primary)]/10 to-[var(--brand-primary)]/5 dark:border-zinc-800 dark:from-[var(--brand-primary)]/5 dark:to-transparent">
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 md:py-14 lg:px-8">
          <Badge className="mb-3 border-[var(--brand-primary)]/20 bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]">
            <Icon className="mr-1 h-3.5 w-3.5" />
            Legal
          </Badge>
          <h1
            className="mb-2 text-3xl text-gray-900 dark:text-white md:text-4xl"
            style={{ fontWeight: 700 }}
          >
            {document.title}
          </h1>
          <p className="max-w-2xl text-gray-600 dark:text-zinc-400">
            {document.summary}
          </p>
          <p className="mt-3 text-xs text-gray-500 dark:text-zinc-500">
            Last updated {document.lastUpdated}
          </p>
        </div>
      </div>

      <section className="bg-white py-10 dark:bg-gray-950 md:py-14">
        <div className="mx-auto max-w-3xl space-y-8 px-4 sm:px-6 lg:px-8">
          {document.sections.map((section, index) => (
            <article key={section.heading}>
              <h2
                className="mb-3 text-lg text-gray-900 dark:text-white md:text-xl"
                style={{ fontWeight: 700 }}
              >
                {index + 1}. {section.heading}
              </h2>
              {section.paragraphs.map((paragraph) => (
                <p
                  key={paragraph}
                  className="mb-3 leading-relaxed text-gray-600 dark:text-zinc-400"
                >
                  {paragraph}
                </p>
              ))}
              {section.bullets && (
                <ul className="list-disc space-y-1.5 pl-5 text-gray-600 marker:text-[var(--brand-primary)] dark:text-zinc-400">
                  {section.bullets.map((bullet) => (
                    <li key={bullet} className="leading-relaxed">
                      {bullet}
                    </li>
                  ))}
                </ul>
              )}
            </article>
          ))}

          <div className="border-t border-gray-200 pt-6 text-sm dark:border-zinc-800">
            <Link
              href={otherHref}
              className="text-[var(--brand-primary)] hover:underline"
              style={{ fontWeight: 600 }}
            >
              Read our {otherLabel}
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}

/** On a clinic's own website: the clinic's name, inside its site layout. */
export function ClinicLegalPage({ kind }: { kind: LegalDocumentKind }) {
  const settings = useClinicPublic();
  return (
    <LegalDocumentView
      document={buildLegalDocument(kind, settings.clinicName)}
      otherHref={kind === "privacy" ? "/terms" : "/privacy"}
    />
  );
}

/**
 * On the patient portal host, reachable signed in or not. The portal is
 * shared by every clinic, so the text speaks of "your clinic".
 */
export function PatientPortalLegalPage({ kind }: { kind: LegalDocumentKind }) {
  return (
    <div className="min-h-screen bg-white dark:bg-gray-950">
      <header className="border-b border-gray-200 bg-white dark:border-zinc-800 dark:bg-[#161b22]">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <span
            className="text-[0.9375rem] text-gray-900 dark:text-white"
            style={{ fontWeight: 700 }}
          >
            Klinivate
          </span>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm text-[var(--brand-primary)] hover:underline"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to patient portal
          </Link>
        </div>
      </header>
      <LegalDocumentView
        document={buildLegalDocument(kind)}
        otherHref={kind === "privacy" ? "/terms" : "/privacy"}
      />
    </div>
  );
}
