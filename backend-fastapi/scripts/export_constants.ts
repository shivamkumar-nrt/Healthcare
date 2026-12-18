/*
 * Exports the permission catalogue and plan-feature mapping from the NestJS
 * source so the FastAPI app never holds a hand-copied version of either.
 * Run from the NestJS backend/ folder:
 *   npx tsx "<path to>/backend-fastapi/scripts/export_constants.ts"
 */
import { writeFileSync } from 'fs';
import { resolve } from 'path';

// The NestJS backend is a separate folder, so it is located from the cwd.
const source = (path: string) => require(resolve(process.cwd(), 'src/common', path));
const { Features } = source('constants/Features');
const { Permissions } = source('constants/Permissions');
const { resolveTenantFeatureRequirement } = source('security/tenant-feature-entitlements');

const permissions = Object.fromEntries(
  Object.entries(
    Permissions as Record<string, { user: string; feature: string; permission: string }>,
  ).map(([key, p]) => [
    key,
    {
      user: p.user,
      feature: p.feature,
      permission: p.permission,
      requirement: resolveTenantFeatureRequirement(key),
    },
  ]),
);
const featureTitles = Object.fromEntries(
  Object.entries(Features as Record<string, { title?: string }>).map(
    ([slug, feature]) => [slug, feature.title ?? slug],
  ),
);

writeFileSync(
  resolve(__dirname, '../app/data/permissions.json'),
  JSON.stringify({ permissions, featureTitles }, null, 1) + '\n',
);
console.log(Object.keys(permissions).length, 'permissions exported');
