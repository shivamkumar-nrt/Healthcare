"use client";

import Link from "next/link";
import { AlertCircle, Building2, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Routes } from "@/config/routes";

function buildRegisterTenantUrl(): string {
  if (typeof window === "undefined") {
    return Routes.Register;
  }

  const { protocol, hostname, port } = window.location;
  const configuredRootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN?.trim();

  let rootHost = configuredRootDomain || hostname;
  if (!configuredRootDomain) {
    if (hostname.endsWith(".localhost")) {
      rootHost = "localhost";
    } else {
      const parts = hostname.split(".");
      rootHost = parts.length > 1 ? parts.slice(-2).join(".") : hostname;
    }
  }

  const portSegment = port ? `:${port}` : "";
  return `${protocol}//${rootHost}${portSegment}${Routes.Register}`;
}

export function TenantNotFoundPage() {
  const registerTenantUrl = buildRegisterTenantUrl();

  return (
    <div className="min-h-screen bg-white dark:bg-gray-950 px-4">
      <div className="mx-auto flex min-h-screen max-w-3xl flex-col items-center justify-center text-center">
        <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-lg bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]">
          <AlertCircle className="h-8 w-8" />
        </div>
        <div className="mb-3 text-sm text-[var(--brand-primary)]" style={{ fontWeight: 600 }}>
          404
        </div>
        <h1
          className="mb-4 text-3xl text-gray-900 dark:text-white md:text-4xl"
          style={{ fontWeight: 700 }}
        >
          Tenant Not Found
        </h1>
        <p className="mb-8 max-w-2xl text-base leading-relaxed text-gray-600 dark:text-zinc-400">
          This clinic tenant is not registered on the platform. Please register
          the tenant first, or contact us for help getting the correct clinic URL.
        </p>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button asChild className="bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary)]/90">
            <Link href={registerTenantUrl}>
              <Building2 className="h-4 w-4" />
              Register Tenant
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="mailto:support@klinivate.com">
              <Mail className="h-4 w-4" />
              Contact Us
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
