/* Run from the NestJS backend/ folder: npx tsx "<path>/scripts/export_feature_categories.ts" */
import { writeFileSync } from 'fs';
import { resolve } from 'path';

const { FEATURE_CATEGORIES, getFeatureCategoryMeta } = require(
  resolve(process.cwd(), 'src/common/constants/FeatureCategories'),
);

writeFileSync(
  resolve(__dirname, '../app/data/feature_categories.json'),
  JSON.stringify(
    { categories: FEATURE_CATEGORIES, fallbackOrder: getFeatureCategoryMeta('?').order },
    null,
    1,
  ) + '\n',
);
