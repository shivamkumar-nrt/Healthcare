import fs from "node:fs";
import path from "node:path";

const frontendRoot = process.cwd();
const routesFile = path.resolve(frontendRoot, "../old-react-app/src/app/routes.tsx");
const source = fs.readFileSync(routesFile, "utf8");

function sectionBetween(startNeedle, endNeedle) {
  const start = source.indexOf(startNeedle);
  if (start < 0) throw new Error(`Missing section: ${startNeedle}`);
  const end = source.indexOf(endNeedle, start);
  if (end < 0) throw new Error(`Missing section end: ${endNeedle}`);
  return source.slice(start, end);
}

function parseRoutes(sectionText) {
  const routes = [];
  const routeRegex = /\{\s*(?:index:\s*true\s*,\s*)?(?:path:\s*"([^"]+)"\s*,\s*)?(?:Component:\s*([A-Za-z0-9_]+)|element:\s*<Navigate\s+to="([^"]+)"\s+replace\s*\/>?)\s*\}/g;
  let match;
  while ((match = routeRegex.exec(sectionText)) !== null) {
    routes.push({
      path: match[1] ?? "",
      component: match[2] ?? null,
      redirectTo: match[3] ?? null,
    });
  }
  return routes;
}

function normalizeTenantPath(routePath) {
  if (routePath === "profile") return "account/profile";
  if (routePath === "profile/edit") return "account/edit-profile";
  return routePath;
}

function buildSlugPieces(routePath) {
  return routePath.split("/").filter(Boolean).map((seg) => (seg.startsWith(":") ? { type: "param", name: seg.slice(1) } : { type: "static", value: seg }));
}

function routeToFilePath(baseDir, routePath) {
  const cleaned = routePath.split("/").filter(Boolean).map((seg) => (seg.startsWith(":") ? `[${seg.slice(1)}]` : seg));
  return path.join(baseDir, ...cleaned, "page.tsx");
}

function renderLegacyHostPage(domain, routePath) {
  const pieces = buildSlugPieces(routePath);
  const params = pieces.filter((p) => p.type === "param").map((p) => p.name);
  const layoutProp = domain === "tenant" ? " includeLayout={false}" : "";

  if (params.length === 0) {
    const slugArray = `[${pieces.map((p) => `"${p.value}"`).join(", ")}]`;
    return `import { LegacyRouteHost } from "@/components/tenant/legacy/LegacyRouteHost";\n\nexport default function RoutePage() {\n  return <LegacyRouteHost domain="${domain}" slug={${slugArray}}${layoutProp} />;\n}\n`;
  }

  const paramType = params.map((p) => `${p}: string`).join("; ");
  const slugItems = pieces
    .map((p) => (p.type === "static" ? `"${p.value}"` : `resolved.${p.name}`))
    .join(", ");

  return `import { LegacyRouteHost } from "@/components/tenant/legacy/LegacyRouteHost";\n\nexport default async function RoutePage({\n  params,\n}: {\n  params: Promise<{ ${paramType} }>;\n}) {\n  const resolved = await params;\n  return <LegacyRouteHost domain="${domain}" slug={[${slugItems}]}${layoutProp} />;\n}\n`;
}

function renderRedirectPage(target) {
  return `import { redirect } from "next/navigation";\n\nexport default function RoutePage() {\n  redirect("${target}");\n}\n`;
}

function ensureDirForFile(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

function writeFile(filePath, content) {
  ensureDirForFile(filePath);
  fs.writeFileSync(filePath, content, "utf8");
}

const tenantRoutes = parseRoutes(sectionBetween('path: "tenant-dashboard"', '// ── Patient Portal ──'));
const patientRoutes = parseRoutes(sectionBetween('path: "patient"', '// ── Clinic Public Frontend ──'));
const clinicRoutes = parseRoutes(sectionBetween('path: "clinic"', '// ── Global catch-all: redirect to home ──'));

const tenantBase = path.resolve(frontendRoot, "src/app/(tenant)/tenant/(dashboard)");
const patientBase = path.resolve(frontendRoot, "src/app/(tenant)/tenant/patient");
const clinicBase = path.resolve(frontendRoot, "src/app/(tenant)/tenant/clinic");

let generated = 0;

for (const route of tenantRoutes) {
  if (!route.component || !route.path || route.path === "*") continue;
  const canonicalPath = normalizeTenantPath(route.path);
  const outPath = routeToFilePath(tenantBase, canonicalPath);
  const content = renderLegacyHostPage("tenant", canonicalPath);
  writeFile(outPath, content);
  generated += 1;
}

for (const route of patientRoutes) {
  if (!route.path || route.path === "*") continue;
  if (route.path === "") continue; // keep existing patient/page.tsx

  const outPath = routeToFilePath(patientBase, route.path);
  const content = route.redirectTo
    ? renderRedirectPage(route.redirectTo)
    : renderLegacyHostPage("patient", route.path);
  writeFile(outPath, content);
  generated += 1;
}

for (const route of clinicRoutes) {
  if (!route.path || route.path === "*") continue;
  if (route.path === "") continue; // keep existing clinic/page.tsx

  const outPath = routeToFilePath(clinicBase, route.path);
  const content = route.redirectTo
    ? renderRedirectPage(route.redirectTo)
    : renderLegacyHostPage("clinic", route.path);
  writeFile(outPath, content);
  generated += 1;
}

console.log(`Generated ${generated} folder-based route pages.`);
