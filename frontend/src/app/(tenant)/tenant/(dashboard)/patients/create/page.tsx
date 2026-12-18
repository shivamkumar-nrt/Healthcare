import { redirect } from "next/navigation";

import { buildSeoMetadata } from "@/lib/seo";

export const metadata = buildSeoMetadata({
  title: "Add Patient",
  description: "Register a new patient in the Patients workspace of Klinivate EMR.",
  isProtected: true,
});

// See patients/page.tsx: the canonical route lives under `all-patients`.
export default function RoutePage() {
  redirect("/patients/all-patients/create");
}
