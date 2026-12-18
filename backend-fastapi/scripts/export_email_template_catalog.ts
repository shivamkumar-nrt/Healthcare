/* Run from the NestJS backend/ folder: npx tsx "<path>/scripts/export_email_template_catalog.ts" */
import { writeFileSync } from 'fs';
import { resolve } from 'path';

const c = require(resolve(process.cwd(), 'src/modules/auth/email-template.constants'));

const samples: Record<string, unknown> = {};
for (const id of Object.keys(c.EMAIL_TEMPLATE_IDENTIFIER_METADATA)) {
  samples[id] = c.EMAIL_TEMPLATE_CONTEXT_SCHEMAS[id].parse({
    ...c.EMAIL_TEMPLATE_IDENTIFIER_SAMPLE_CONTEXT[id],
    appName: '__APP__',
  });
}

writeFileSync(
  resolve(__dirname, '../app/data/email_template_catalog.json'),
  JSON.stringify({
    identifiers: Object.values(c.EMAIL_TEMPLATE_IDENTIFIERS),
    metadata: c.EMAIL_TEMPLATE_IDENTIFIER_METADATA,
    commonVariables: c.EMAIL_TEMPLATE_COMMON_VARIABLES,
    identifierVariables: c.EMAIL_TEMPLATE_IDENTIFIER_VARIABLES,
    layoutValues: Object.values(c.EMAIL_TEMPLATE_LAYOUT_KEYS),
    layouts: c.EMAIL_TEMPLATE_LAYOUT_PRESETS,
    samples,
    defaultBranding: c.DEFAULT_EMAIL_BRANDING,
  }) + '\n',
);
