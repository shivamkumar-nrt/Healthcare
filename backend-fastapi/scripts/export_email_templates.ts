// Regenerates app/data/email_templates.json from the NestJS source. Run from the NestJS
// project: TS_NODE_TRANSPILE_ONLY=true node -r ts-node/register <this file> <output file>
import { writeFileSync } from 'fs';
import { resolve } from 'path';

const root = resolve(process.cwd(), 'src/modules/auth');
/* eslint-disable @typescript-eslint/no-require-imports */
const c = require(`${root}/email-template.constants`);
const { EMAIL_TEMPLATE_LAYOUT_PRESETS } = require(`${root}/email-layouts`);

const out = {
  defaults: c.EMAIL_TEMPLATE_DEFAULTS,
  contextKeys: Object.fromEntries(
    Object.entries(c.EMAIL_TEMPLATE_CONTEXT_SCHEMAS).map(([key, schema]: [string, any]) => [
      key,
      Object.keys(schema.shape),
    ]),
  ),
  branding: c.DEFAULT_EMAIL_BRANDING,
  defaultLayout: c.DEFAULT_EMAIL_TEMPLATE_LAYOUT_KEY,
  layouts: EMAIL_TEMPLATE_LAYOUT_PRESETS,
};
writeFileSync(process.argv[2], `${JSON.stringify(out, null, 1)}\n`);
