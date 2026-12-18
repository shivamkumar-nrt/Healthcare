import type { MetadataRoute } from "next";
import { MODULES, moduleHref } from "@/components/admin/landing/marketing-content";
import { doctorPath, hospitalPath } from "@/lib/directory-paths";
import { requestSite } from "@/lib/site-origin";
import {
  getDirectoryDoctors,
  getDirectoryHospitals,
  type DirectoryPage,
} from "@/services/public-directory.server";

/*
 * /sitemap.xml for whichever site was requested. On the platform domain it
 * lists the marketing pages, every module page and every listed hospital and
 * doctor; on a hospital's own site, that hospital's public pages.
 *
 * Lives at the app root because the proxy passes paths with a file extension
 * straight through without its host rewrite.
 */

export const dynamic = "force-dynamic";

const PAGE_LIMIT = 48;
const MAX_PAGES = 40;

const HOSPITAL_SITE_PATHS = [
  "/",
  "/doctors",
  "/services",
  "/about",
  "/contact",
  "/book-appointment",
];

async function collect<T>(
  load: (page: number) => Promise<DirectoryPage<T> | null>,
): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const result = await load(page);
    if (!result) break;
    items.push(...result.items);
    if (page >= result.totalPages) break;
  }
  return items;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { origin, isPlatform } = await requestSite();
  const now = new Date();
  const url = (path: string) => `${origin}${path === "/" ? "" : path}`;

  if (!isPlatform) {
    return HOSPITAL_SITE_PATHS.map((path) => ({
      url: url(path),
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority: path === "/" ? 1 : 0.7,
    }));
  }

  const staticPaths: Array<[string, number]> = [
    ["/", 1],
    ["/features", 0.9],
    ["/pricing", 0.9],
    ["/hospitals", 0.9],
    ["/doctors", 0.9],
    ["/security", 0.6],
    ["/about", 0.6],
    ["/contact", 0.5],
  ];

  const [hospitals, doctors] = await Promise.all([
    collect((page) => getDirectoryHospitals({ page, limit: PAGE_LIMIT })),
    collect((page) => getDirectoryDoctors({ page, limit: PAGE_LIMIT })),
  ]);

  return [
    ...staticPaths.map(([path, priority]) => ({
      url: url(path),
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority,
    })),
    ...MODULES.map((item) => ({
      url: url(moduleHref(item)),
      lastModified: now,
      changeFrequency: "monthly" as const,
      priority: 0.8,
    })),
    ...hospitals.map((hospital) => ({
      url: url(hospitalPath(hospital)),
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
    ...doctors.map((doctor) => ({
      url: url(doctorPath(doctor)),
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority: 0.6,
    })),
  ];
}
