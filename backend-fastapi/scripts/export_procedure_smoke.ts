/*
 * Exports the ProcedureSmokeSeeder blueprints (module-private constants) into
 * app/data/seed_catalogs.json under "procedureSmoke". Run from the NestJS backend/ folder:
 *   npx tsx "<path to>/backend-fastapi/scripts/export_procedure_smoke.ts"
 * Reads the seeder source only; nothing under backend/ is written.
 */
import { readFileSync, writeFileSync } from 'fs';
import { resolve } from 'path';

const ts = require(resolve(process.cwd(), 'node_modules/typescript'));
const text = readFileSync(
  resolve(process.cwd(), 'src/database/seeders/ProcedureSmokeSeeder.ts'),
  'utf8',
);
const start = text.indexOf('const PROCEDURE_BLUEPRINTS');
const end = text.indexOf('export const PROCEDURE_SMOKE_TAB_COUNTS');
const js = ts.transpileModule(text.slice(start, end), {
  compilerOptions: { target: 'ES2020' },
}).outputText;
const blueprints = new Function(
  `${js}; return { PROCEDURE_BLUEPRINTS, ROOM_BLUEPRINTS, SUPPLIER_BLUEPRINTS, EQUIPMENT_BLUEPRINTS, CONSUMABLE_BLUEPRINTS, TODAY_CASE_BLUEPRINTS, LOG_CASE_BLUEPRINTS };`,
)();

const out = resolve(process.env.SEED_OUT ?? '.', 'seed_catalogs.json');
const catalogs = JSON.parse(readFileSync(out, 'utf8'));
catalogs.procedureSmoke = {
  procedures: blueprints.PROCEDURE_BLUEPRINTS,
  rooms: blueprints.ROOM_BLUEPRINTS,
  suppliers: blueprints.SUPPLIER_BLUEPRINTS,
  equipment: blueprints.EQUIPMENT_BLUEPRINTS,
  consumables: blueprints.CONSUMABLE_BLUEPRINTS,
  todayCases: blueprints.TODAY_CASE_BLUEPRINTS,
  logCases: blueprints.LOG_CASE_BLUEPRINTS,
};
writeFileSync(out, JSON.stringify(catalogs, null, 1) + '\n');
console.log('procedure smoke blueprints exported');
