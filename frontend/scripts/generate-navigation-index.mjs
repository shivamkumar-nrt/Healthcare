import { promises as fs } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const ADMIN_ROOT = path.join(ROOT, "src", "app", "(admin)", "admin", "(dashboard)");
const TENANT_ROOT = path.join(ROOT, "src", "app", "(tenant)", "tenant", "(dashboard)");
const OUTPUT_FILE = path.join(ROOT, "src", "data", "navigation-index.generated.json");

const humanizeSegment = (segment) =>
  segment
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());

const titleFromUrl = (url) => {
  const segments = url.split("/").filter(Boolean);
  const leaf = segments[segments.length - 1] ?? "dashboard";
  return humanizeSegment(leaf);
};

/**
 * Where the module's name differs from its URL segment.
 *
 * The category is normally the first path segment title-cased, which is right
 * until a module is renamed without moving its routes. `/communications` is
 * called Help & Support everywhere the user reads it, and search results
 * grouped under the old word would be the one place still saying it.
 */
const CATEGORY_LABEL_OVERRIDES = {
  communications: "Help & Support",
  // The Communication module lives under `/messaging` because `communications`
  // was already Help & Support's id.
  messaging: "Communication",
};

const categoryFromUrl = (url) => {
  const segments = url.split("/").filter(Boolean);
  const first = segments[0] ?? "dashboard";
  return CATEGORY_LABEL_OVERRIDES[first] ?? humanizeSegment(first);
};

const isSkippableSegment = (segment) => {
  if (!segment) return true;
  if (segment.startsWith("(") && segment.endsWith(")")) return true;
  if (segment.includes("[") || segment.includes("]")) return true;
  return false;
};

async function collectPageRoutes(rootDir, scope) {
  /** @type {Array<{id:string;url:string;title:string;category:string;scope:'admin'|'tenant'}>} */
  const routes = [];

  async function walk(currentDir) {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const absolutePath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        await walk(absolutePath);
        continue;
      }
      if (!entry.isFile() || entry.name !== "page.tsx") continue;

      const relativeDir = path.relative(rootDir, path.dirname(absolutePath));
      const rawSegments = relativeDir.split(path.sep).filter(Boolean);
      if (rawSegments.some(isSkippableSegment)) {
        continue;
      }

      const url = `/${rawSegments.join("/") || "dashboard"}`;
      routes.push({
        id: `${scope}:${url}`,
        url,
        title: titleFromUrl(url),
        category: categoryFromUrl(url),
        scope,
      });
    }
  }

  await walk(rootDir);
  return routes;
}

async function main() {
  const adminRoutes = await collectPageRoutes(ADMIN_ROOT, "admin");
  const tenantRoutes = await collectPageRoutes(TENANT_ROOT, "tenant");

  const deduped = [...adminRoutes, ...tenantRoutes]
    .sort((a, b) => {
      if (a.scope !== b.scope) return a.scope.localeCompare(b.scope);
      if (a.url !== b.url) return a.url.localeCompare(b.url);
      return a.id.localeCompare(b.id);
    })
    .filter((item, index, arr) => {
      if (index === 0) return true;
      const previous = arr[index - 1];
      return !(item.scope === previous.scope && item.url === previous.url);
    });

  await fs.writeFile(OUTPUT_FILE, `${JSON.stringify(deduped, null, 2)}\n`, "utf8");
  console.log(`Generated ${deduped.length} navigation entries at ${OUTPUT_FILE}`);
}

main().catch((error) => {
  console.error("Failed to generate navigation index:", error);
  process.exit(1);
});
