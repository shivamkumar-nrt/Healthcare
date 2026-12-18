import { Suspense } from "react";
import { buildSeoMetadata } from "@/lib/seo";
import { TokenDisplayPage } from "@/components/tenant/features/consultations/TokenDisplayPage";

export const metadata = buildSeoMetadata({
  title: "Token Display",
  description: "Waiting-room token board for the OPD queue.",
  isProtected: true,
});

/**
 * Outside the (dashboard) group on purpose: the board is shown full screen on
 * a TV, so it renders without the sidebar and header. The path stays under
 * `/opd/queue` so the existing route-permission rule and navigation manifest
 * pattern (`tenant:nav.opd.queue:read`) cover it with no new entries.
 */
export default function Page() {
  return (
    <Suspense fallback={null}>
      <TokenDisplayPage />
    </Suspense>
  );
}
