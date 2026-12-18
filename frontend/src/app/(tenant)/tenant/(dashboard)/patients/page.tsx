import { redirect } from "next/navigation";

import { buildSeoMetadata } from "@/lib/seo";

export const metadata = buildSeoMetadata({
  title: "Patients",
  description: "Review and manage patients in the Patients workspace of Klinivate EMR.",
  isProtected: true,
});

// `all-patients` is the only tab the Patients module declares, so it is the only
// path the dashboard shell can match to a module. Rendering the list here as
// well left the header showing whichever module was open before — OPD, with
// "Appointments" still selected — on top of the patients table.
export default function RoutePage() {
  redirect("/patients/all-patients");
}
