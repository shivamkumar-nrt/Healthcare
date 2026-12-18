/* Run from the NestJS backend/ folder: npx tsx "<path>/scripts/export_navigation_manifest.ts" */
import { writeFileSync } from 'fs';
import { resolve } from 'path';

const { TENANT_NAVIGATION_MANIFEST } = require(
  resolve(process.cwd(), 'src/common/constants/navigation/tenant-navigation.manifest'),
);

writeFileSync(
  resolve(__dirname, '../app/data/navigation_manifest.json'),
  JSON.stringify(TENANT_NAVIGATION_MANIFEST) + '\n',
);
