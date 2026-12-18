import { buildSeoMetadata } from "@/lib/seo";
import { RefillConfirmPage } from "@/components/tenant/features/pharmacy/RefillConfirmPage";

export const metadata = buildSeoMetadata({
  title: "Confirm your refill",
  description: "Confirm a pharmacy refill from the reminder you received.",
  // Deliberately public: the person opening this is a patient tapping a link
  // in WhatsApp, not somebody with a login.
  isProtected: false,
});

export default async function RoutePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <RefillConfirmPage token={token} />;
}
