import { buildSeoMetadata } from "@/lib/seo";
import { MessageLogPage } from "@/components/tenant/features/communication/MessageLogPage";

export const metadata = buildSeoMetadata({
  title: "Message Log",
  description:
    "Review every WhatsApp, SMS and email your clinic sent in Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <MessageLogPage />;
}
