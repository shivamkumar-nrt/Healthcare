// Regenerates app/data/predefined_roles.json and app/data/medical_masters.json from the
// NestJS source. Run from the NestJS project:
// TS_NODE_TRANSPILE_ONLY=true node -r ts-node/register <this file> <slugs.json> <out dir>
// <slugs.json> is every permission slug with "user" = 'tenant' in a migrated database.
import { readFileSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';

const src = resolve(process.cwd(), 'src');
/* eslint-disable @typescript-eslint/no-require-imports */
const roles = require(`${src}/common/constants/tenant-predefined-roles`);
const pharmacy = require(`${src}/common/constants/pharmacy-roles`);
const masters = require(`${src}/common/constants/tenant-medical-master-catalogs`);
const { SYSTEM_DIAGNOSIS_CATALOG } = require(`${src}/common/constants/system-diagnosis-catalog`);
const { DERMATOLOGY_DIAGNOSIS_CATALOG } = require(
  `${src}/common/constants/dermatology-diagnosis-catalog`,
);

const slugs: string[] = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const configs = roles.buildTenantPredefinedRoleConfigs(slugs);
writeFileSync(
  join(process.argv[3], 'predefined_roles.json'),
  JSON.stringify(
    {
      tenantAdmin: roles.TENANT_ADMIN_ROLE_NAME,
      branchAdmin: roles.BRANCH_ADMIN_ROLE_NAME,
      admin: roles.ADMIN_ROLE_NAME,
      pharmacyAdmin: pharmacy.PHARMACY_ADMIN_ROLE_NAME,
      pharmacySlugs: slugs.filter((slug) => pharmacy.isPharmacyRolePermissionSlug(slug)).sort(),
      roles: configs.map((config: any) => ({
        name: config.name,
        description: config.description,
        scope: config.scope ?? 'emr',
        permissionSlugs: config.name === roles.TENANT_ADMIN_ROLE_NAME ? [] : config.permissionSlugs,
      })),
    },
    null,
    1,
  ),
);
writeFileSync(
  join(process.argv[3], 'medical_masters.json'),
  JSON.stringify(
    {
      diagnoses: [...SYSTEM_DIAGNOSIS_CATALOG, ...DERMATOLOGY_DIAGNOSIS_CATALOG].map(
        (entry: any) => [entry.code, entry.description],
      ),
      system_chief_complaint_master: masters.TENANT_PREDEFINED_CHIEF_COMPLAINTS,
      system_symptom_master: masters.TENANT_PREDEFINED_SYMPTOMS,
      system_allergy_master: masters.TENANT_PREDEFINED_ALLERGIES,
      system_pre_op_checklist_master: masters.TENANT_PREDEFINED_PRE_OP_CHECKLISTS,
      system_post_op_instruction_master: masters.TENANT_PREDEFINED_POST_OP_INSTRUCTIONS,
    },
    null,
    1,
  ),
);
