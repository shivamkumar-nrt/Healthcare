import { buildSeoMetadata } from "@/lib/seo";
import { serverFetch } from "@/lib/server-api";
import type { components } from "@/types/openapi.generated";
import { ContactContent } from "@/components/admin/landing/MarketingPages";

export const metadata = buildSeoMetadata({
  title: "Contact Us",
  description:
    "Talk to us about setting up hospital management software for your clinic or hospital.",
});

type GeneralSettings = components["schemas"]["GeneralSettingResponseDto"];

/** Platform contact details from Settings › General (root-domain branding). */
async function getPlatformContact() {
  try {
    const response = await serverFetch("/settings/general/public", {
      next: { revalidate: 300 },
    });
    if (!response.ok) return { email: null, phone: null };
    const payload = (await response.json()) as { data?: GeneralSettings | null };
    return {
      email: payload.data?.emailAddress?.trim() || null,
      phone: payload.data?.phoneNumber?.trim() || null,
    };
  } catch {
    return { email: null, phone: null };
  }
}

export default async function ContactPage() {
  const { email, phone } = await getPlatformContact();
  return <ContactContent email={email} phone={phone} />;
}
