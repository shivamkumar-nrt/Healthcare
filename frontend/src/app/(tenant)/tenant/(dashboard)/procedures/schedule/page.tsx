import { buildSeoMetadata } from "@/lib/seo";
import { LegacyProcedureRedirect } from "@/components/tenant/features/procedures/LegacyProcedureRedirect";

/**
 * The Schedule tab is retired; its list lives inside the Calendar now.
 *
 * The route is kept rather than deleted because it is the path the booking form
 * returned to for as long as the tab existed, and it is what any bookmark or
 * pasted link still points at. `/procedures/schedule/new` is a separate, deeper
 * route and is matched ahead of this one, so the booking form is unaffected.
 */
export const metadata = buildSeoMetadata({
  title: "Scheduled Procedures",
  description:
    "Review scheduled procedures in the Procedures workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <LegacyProcedureRedirect to="/procedures/scheduled" />;
}
