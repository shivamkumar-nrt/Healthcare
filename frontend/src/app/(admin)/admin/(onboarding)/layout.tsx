import type { ReactNode } from "react";
import { RenderAuthShell } from "@/components/shared/RenderAuthShell";

export default function Layout({ children }: { children: ReactNode }) {
  return <RenderAuthShell className="auth-onboarding">{children}</RenderAuthShell>;
}
