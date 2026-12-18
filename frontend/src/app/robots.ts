import type { MetadataRoute } from "next";
import { requestSite } from "@/lib/site-origin";

/**
 * /robots.txt for whichever site was requested: public pages are crawlable,
 * sign-in, staff workspaces, the patient portal and the API are not.
 */
export const dynamic = "force-dynamic";

export default async function robots(): Promise<MetadataRoute.Robots> {
  const { origin } = await requestSite();
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/login",
        "/otp-verification",
        "/forgot-password",
        "/reset-password",
        "/onboarding",
        "/dashboard",
        "/tenants",
        "/settings",
        "/patient",
        "/api/",
      ],
    },
    sitemap: `${origin}/sitemap.xml`,
  };
}
