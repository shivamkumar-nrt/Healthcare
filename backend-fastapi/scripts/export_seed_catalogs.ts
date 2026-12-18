/*
 * Exports the catalogues the standalone DB seeders need that no other app/data
 * file holds (permission descriptions, the feature catalogue, departments,
 * branches, the Twacha diagnosis master, hospital floorplan). Run from the
 * NestJS backend/ folder:
 *   npx tsx "<path to>/backend-fastapi/scripts/export_seed_catalogs.ts"
 */
import { writeFileSync } from 'fs';
import { resolve } from 'path';

const source = (path: string) => require(resolve(process.cwd(), 'src', path));
const { Permissions } = source('common/constants/Permissions');
const { Features } = source('common/constants/Features');
const { TENANT_PREDEFINED_DEPARTMENTS } = source('common/constants/tenant-predefined-departments');
const { TENANT_PREDEFINED_BRANCHES } = source('common/constants/tenant-predefined-branches');
const { TWACHA_DIAGNOSIS_MASTER } = source('common/constants/twacha-diagnosis-master');
const { BUILDING_BLUEPRINTS } = source('database/seeders/HospitalInfrastructureSeeder');

const permissions = Object.fromEntries(
  Object.entries(Permissions as Record<string, any>).map(([slug, p]) => [
    slug,
    { permission: p.permission, user: p.user, feature: p.feature, description: p.description },
  ]),
);

writeFileSync(
  resolve(process.env.SEED_OUT ?? '.', 'seed_catalogs.json'),
  JSON.stringify(
    {
      permissions,
      features: Features,
      departments: TENANT_PREDEFINED_DEPARTMENTS,
      branches: TENANT_PREDEFINED_BRANCHES,
      twacha: TWACHA_DIAGNOSIS_MASTER,
      buildings: BUILDING_BLUEPRINTS,
    },
    null,
    1,
  ) + '\n',
);
console.log('seed catalogs exported');
