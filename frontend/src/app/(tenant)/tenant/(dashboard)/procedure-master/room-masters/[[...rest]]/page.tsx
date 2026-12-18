import { notFound } from "next/navigation";
import { buildSeoMetadata } from "@/lib/seo";
import { LegacyProcedureRedirect } from "@/components/tenant/features/procedures/LegacyProcedureRedirect";
import { legacyHospitalInfrastructurePath } from "@/components/tenant/features/procedures/hospital-infrastructure-routes";

/**
 * Catches every old `/procedure-master/room-masters/...` address.
 *
 * Room masters are not kept in two places any more: Hospital Infrastructure is
 * the one master for where a room is and what it may be. The screens moved
 * there, and the floor and building pick lists are gone entirely - a floor is a
 * row under a building now, not free text - so those two addresses land on the
 * real hierarchy screens.
 *
 * An optional catch-all so the bare `/room-masters` address is caught too; it
 * used to show Room Types, and still ends up there.
 */
export const metadata = buildSeoMetadata({
  title: "Redirecting",
  description:
    "Room masters have moved to the Hospital Infrastructure module of Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ rest?: string[] }>;
}) {
  const { rest } = await params;
  const target = legacyHospitalInfrastructurePath(["room-masters", ...(rest ?? [])]);

  if (!target) {
    notFound();
  }

  return <LegacyProcedureRedirect to={target} />;
}
