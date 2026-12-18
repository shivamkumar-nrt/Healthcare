import { buildSeoMetadata } from "@/lib/seo";
import { MessageTemplatesPage } from "@/components/tenant/features/communication/MessageTemplatesPage";

export const metadata = buildSeoMetadata({
  title: "Message Templates",
  description:
    "Edit the WhatsApp, SMS and email messages your clinic sends in Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <MessageTemplatesPage />;
}
