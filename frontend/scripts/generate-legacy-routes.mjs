import fs from "node:fs";
import path from "node:path";

const frontendRoot = process.cwd();
const routesFile = path.resolve(frontendRoot, "../old-react-app/src/app/routes.tsx");
const outFile = path.resolve(frontendRoot, "src/components/tenant/legacy/generated/legacy-route-registry.tsx");

const source = fs.readFileSync(routesFile, "utf8");

const importMap = new Map();
const importRegex = /import\s*\{\s*([^}]+)\s*\}\s*from\s*"([^"]+)";/g;
let m;
while ((m = importRegex.exec(source)) !== null) {
  const names = m[1].split(",").map((s) => s.trim()).filter(Boolean);
  const mod = m[2];
  for (const name of names) {
    importMap.set(name, mod);
  }
}

function sectionBetween(startNeedle, endNeedle) {
  const start = source.indexOf(startNeedle);
  if (start < 0) {
    throw new Error(`Missing section start: ${startNeedle}`);
  }
  const end = source.indexOf(endNeedle, start);
  if (end < 0) {
    throw new Error(`Missing section end: ${endNeedle}`);
  }
  return source.slice(start, end);
}

function parseRoutes(sectionText) {
  const routes = [];
  const routeRegex = /\{\s*(?:index:\s*true\s*,\s*)?(?:path:\s*"([^"]+)"\s*,\s*)?(?:Component:\s*([A-Za-z0-9_]+)|element:\s*<Navigate\s+to="([^"]+)"\s+replace\s*\/>?)\s*\}/g;
  let match;
  while ((match = routeRegex.exec(sectionText)) !== null) {
    const pathValue = match[1] ?? "";
    const component = match[2] ?? null;
    const redirectTo = match[3] ?? null;
    routes.push({ path: pathValue, component, redirectTo });
  }
  return routes;
}

const tenantSection = sectionBetween('path: "tenant-dashboard"', '// ── Patient Portal ──');
const patientSection = sectionBetween('path: "patient"', '// ── Clinic Public Frontend ──');
const clinicSection = sectionBetween('path: "clinic"', '// ── Global catch-all: redirect to home ──');

const tenantRoutes = parseRoutes(tenantSection);
const patientRoutes = parseRoutes(patientSection);
const clinicRoutes = parseRoutes(clinicSection);

const componentNames = new Set();
for (const route of [...tenantRoutes, ...patientRoutes, ...clinicRoutes]) {
  if (route.component) componentNames.add(route.component);
}

function toImportPath(mod) {
  if (!mod.startsWith("./")) {
    throw new Error(`Unexpected module path: ${mod}`);
  }
  return `@/components/tenant/legacy/app/${mod.slice(2)}`;
}

const importsByPath = new Map();
for (const name of componentNames) {
  const mod = importMap.get(name);
  if (!mod) {
    throw new Error(`Missing import map for component: ${name}`);
  }
  const importPath = toImportPath(mod);
  if (!importsByPath.has(importPath)) importsByPath.set(importPath, []);
  importsByPath.get(importPath).push(name);
}

const sortedImports = [...importsByPath.entries()].sort(([a], [b]) => a.localeCompare(b));

function emitRoutes(varName, routes) {
  const lines = [];
  lines.push(`export const ${varName}: LegacyRouteEntry[] = [`);
  for (const route of routes) {
    if (route.redirectTo) {
      lines.push(`  { path: ${JSON.stringify(route.path)}, redirectTo: ${JSON.stringify(route.redirectTo)} },`);
    } else if (route.component) {
      lines.push(`  { path: ${JSON.stringify(route.path)}, component: ${route.component} },`);
    }
  }
  lines.push("];\n");
  return lines.join("\n");
}

const header = `import type { ComponentType } from "react";\n\nexport type LegacyRouteEntry = {\n  path: string;\n  component?: ComponentType;\n  redirectTo?: string;\n};\n\n`;

const importLines = sortedImports
  .map(([importPath, names]) => {
    const sorted = [...names].sort((a, b) => a.localeCompare(b));
    return `import { ${sorted.join(", ")} } from ${JSON.stringify(importPath)};`;
  })
  .join("\n");

const body = [
  header,
  importLines,
  "",
  emitRoutes("tenantLegacyRoutes", tenantRoutes),
  emitRoutes("patientLegacyRoutes", patientRoutes),
  emitRoutes("clinicLegacyRoutes", clinicRoutes),
].join("\n");

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, body, "utf8");
console.log(`Generated ${path.relative(frontendRoot, outFile)}`);
console.log(`Tenant routes: ${tenantRoutes.length}`);
console.log(`Patient routes: ${patientRoutes.length}`);
console.log(`Clinic routes: ${clinicRoutes.length}`);
