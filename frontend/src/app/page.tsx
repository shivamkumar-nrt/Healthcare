import { buildSeoMetadata } from "@/lib/seo";

export const metadata = buildSeoMetadata({
  title: "Klinivate EMR",
  description: "Klinivate EMR helps clinics manage patients, appointments, billing, pharmacy, lab, and daily healthcare operations.",
});

export default function LandingPage() {
  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN || "your-domain.com";

  return (
    <div className="flex flex-col items-center justify-center min-h-screen">
      <h1 className="text-4xl font-bold">Klinivate Landing Page</h1>
      <p>Visit admin.{rootDomain} for Admin Portal</p>
      <p>Visit your-tenant.{rootDomain} for Tenant Portal</p>
    </div>
  );
}

