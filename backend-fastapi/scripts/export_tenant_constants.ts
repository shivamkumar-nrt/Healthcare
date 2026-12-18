/*
 * Exports the data a new clinic is bootstrapped with (roles, system medical
 * masters, notification defaults). Run from the NestJS backend/ folder:
 *   npx tsx "<path to>/backend-fastapi/scripts/export_tenant_constants.ts"
 */
import { writeFileSync } from 'fs';
import { resolve } from 'path';

const source = (path: string) => require(resolve(process.cwd(), 'src', path));
const { Permissions } = source('common/constants/Permissions');
const roles = source('common/constants/tenant-predefined-roles');
// Keep the raw role lists: the navigation expansion depends on which slugs the
// database holds, so the app applies it itself.
const nav = source('common/constants/permissions/navigation.permissions');
const navigation = nav.TENANT_NAVIGATION_PERMISSIONS.map(
  (e: any) => [e.feature, e.supersedes]);
nav.TENANT_NAVIGATION_PERMISSIONS.length = 0;
const catalogs = source('common/constants/tenant-medical-master-catalogs');
const { SYSTEM_DIAGNOSIS_CATALOG } = source('common/constants/system-diagnosis-catalog');
const { DERMATOLOGY_DIAGNOSIS_CATALOG } = source('common/constants/dermatology-diagnosis-catalog');
const notifications = source('modules/settings/notification-settings.defaults');

const slugs = Object.values(Permissions as Record<string, any>)
  .filter((p) => p.user === 'tenant')
  .map((p) => `tenant:${p.feature}:${p.permission}`);
const named = (list: any[]) => list.map((e) => [e.name, e.description ?? null]);

writeFileSync(
  resolve(__dirname, '../app/modules/tenants/data.json'),
  JSON.stringify({
    roles: roles.buildTenantPredefinedRoleConfigs(slugs),
    navigation,
    diagnoses: [...SYSTEM_DIAGNOSIS_CATALOG, ...DERMATOLOGY_DIAGNOSIS_CATALOG].map(
      (e: any) => [e.code, e.description]),
    masters: {
      system_chief_complaint_master: named(catalogs.TENANT_PREDEFINED_CHIEF_COMPLAINTS),
      system_symptom_master: named(catalogs.TENANT_PREDEFINED_SYMPTOMS),
      system_allergy_master: named(catalogs.TENANT_PREDEFINED_ALLERGIES),
      system_pre_op_checklist_master: named(catalogs.TENANT_PREDEFINED_PRE_OP_CHECKLISTS),
      system_post_op_instruction_master: named(catalogs.TENANT_PREDEFINED_POST_OP_INSTRUCTIONS),
    },
  }) + '\n',
);
writeFileSync(
  resolve(__dirname, '../app/data/notification_matrix.json'),
  JSON.stringify(notifications.buildDefaultNotificationMatrix(), null, 1) + '\n',
);
console.log('exported');
