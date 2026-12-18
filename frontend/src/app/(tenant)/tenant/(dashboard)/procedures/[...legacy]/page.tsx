import { notFound } from "next/navigation";
import { buildSeoMetadata } from "@/lib/seo";
import { LegacyProcedureRedirect } from "@/components/tenant/features/procedures/LegacyProcedureRedirect";
import { legacyHospitalInfrastructurePath } from "@/components/tenant/features/procedures/hospital-infrastructure-routes";

/**
 * Catches `/procedures/...` paths whose screens moved into Procedure Master.
 *
 * One catch-all rather than a redirect stub beside each of the thirty-four
 * pages that moved. Next resolves static and dynamic segments ahead of a
 * catch-all, so every route that still exists under `/procedures` — the
 * calendar, the record, the log, the catalogue, the booking form — is matched
 * by its own page and never reaches this file.
 *
 * Anything else is a genuine 404 and is answered as one. Redirecting an
 * unrecognised path to a landing page would turn every typo into a silent
 * bounce, which is harder to diagnose than the missing page it really is.
 */
export const metadata = buildSeoMetadata({
  title: "Redirecting",
  description: "This procedures screen has moved to the Procedure Master workspace of Klinivate EMR.",
  isProtected: true,
});

/** The tabs that moved. Anything not named here never lived under Procedures. */
const MOVED_SEGMENTS = new Set([
  "rooms",
  "room-masters",
  "room-schedule",
  "equipment",
  "consumables",
  "suppliers",
  "purchase-orders",
  "packages",
]);

export default async function Page({
  params,
}: {
  params: Promise<{ legacy: string[] }>;
}) {
  const { legacy } = await params;
  const [first] = legacy;

  if (!first || !MOVED_SEGMENTS.has(first)) {
    notFound();
  }

  // Room masters left Procedure Master for Hospital Infrastructure, so an
  // address from the `/procedures` era is sent to its final home in one hop.
  if (first === "room-masters") {
    const target = legacyHospitalInfrastructurePath(legacy);
    if (target) {
      return <LegacyProcedureRedirect to={target} />;
    }
  }

  return <LegacyProcedureRedirect to={`/procedure-master/${legacy.join("/")}`} />;
}
