import type { ReactNode } from "react";
import { MarketingShell } from "@/components/admin/landing/MarketingShell";

/** Shared header and footer for every page of the platform site. */
export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <MarketingShell>{children}</MarketingShell>
    </>
  );
}
