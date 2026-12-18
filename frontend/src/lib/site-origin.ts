import { headers } from "next/headers";
import { isPlatformHost } from "@/lib/platform-public-paths";

/*
 * Origin and host type of the current request, for routes that answer every
 * host the same way (sitemap.xml, robots.txt) but must describe the site that
 * was actually asked for: the platform's root domain or one hospital's site.
 */

export async function requestSite(): Promise<{
  origin: string;
  isPlatform: boolean;
}> {
  const list = await headers();
  const host = list.get("x-forwarded-host") ?? list.get("host") ?? "localhost";
  const local = /^(localhost|[^:]*\.localtest\.me)(:|$)/i.test(host);
  const proto = list.get("x-forwarded-proto") ?? (local ? "http" : "https");
  return {
    origin: `${proto}://${host}`,
    isPlatform: isPlatformHost(
      host,
      process.env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost",
    ),
  };
}
