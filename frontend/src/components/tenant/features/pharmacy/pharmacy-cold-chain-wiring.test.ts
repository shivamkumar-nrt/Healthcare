import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

/**
 * The cold chain shipped as an engine nobody could start.
 *
 * `minCelsius`/`maxCelsius` existed on the storage-location entity, and every
 * reading is judged against them — but no DTO carried them and no form offered
 * them, so the column was NULL for every location in every tenant. That made
 * `cold-chain/gaps` return an empty list for ever and made every attempted
 * reading fail with "has no temperature band set". A complete, tested,
 * scheduled feature that no clinic could reach.
 *
 * These tests hold the whole path open: set a band, keep it through an edit,
 * take a reading, read the register back.
 */

const dir = import.meta.dirname;
const read = (...parts: string[]) =>
  fs.readFileSync(path.join(dir, ...parts), "utf8");

const page = read("StorageLocationsPage.tsx");
const dialog = read("pharmacy-storage-ui.tsx");
const register = read("pharmacy-cold-chain-ui.tsx");
const service = read("..", "..", "..", "..", "services", "pharmacy.service.ts");

test("a temperature band can be set on a location", () => {
  assert.match(dialog, /setMinCelsius/);
  assert.match(dialog, /setMaxCelsius/);
  // The band only makes sense for a cold-chain location, and offering it
  // everywhere would invite somebody to enrol a shelf of tablets.
  assert.match(dialog, /\{isRefrigerated \? \(/);
  assert.match(dialog, /minCelsius:\s*\n?\s*isRefrigerated && minEntered/);
});

test("the band survives an edit rather than being silently dropped", () => {
  // The update call enumerates its fields instead of spreading the payload, so
  // a new form field reaches the server only if it is added here too. It was
  // not, and a band set on an existing fridge would have vanished on save.
  assert.match(page, /minCelsius: payload\.minCelsius \?\? null/);
  assert.match(page, /maxCelsius: payload\.maxCelsius \?\? null/);
});

test("half a band and an inverted band are refused before the save", () => {
  assert.match(dialog, /Set both ends of the band, or neither/);
  assert.match(dialog, /The lower end cannot be above the upper end/);
  assert.match(dialog, /Boolean\(bandFault\)/);
});

test("the register is reachable and can be written to", () => {
  assert.match(page, /\["coldchain", "Cold chain"\]/);
  assert.match(page, /<ColdChainRegister/);
  assert.match(page, /pharmacyService\.findColdChainGaps\(\)/);
  assert.match(page, /pharmacyService\.listTemperatureReadings\(/);
  assert.match(register, /pharmacyService\.recordTemperatureReading\(/);

  for (const method of [
    "findColdChainGaps",
    "listTemperatureReadings",
    "recordTemperatureReading",
  ]) {
    assert.match(
      service,
      new RegExp(`async ${method}\\(`),
      `${method} is called but not defined on the service`,
    );
  }
});

test("only locations that can accept a reading are offered", () => {
  // A location with no band is refused by the server, so listing it here would
  // be offering a button that always fails.
  assert.match(register, /node\.minCelsius !== null && node\.maxCelsius !== null/);
});

test("a breach cannot be recorded without saying what was done", () => {
  // The server refuses it too. Asking here means the question is answered
  // while the person is still standing at the fridge.
  assert.match(register, /Outside the band\. What was done about it\?/);
  assert.match(register, /!wouldBreach \|\| actionTaken\.trim\(\) !== ""/);
});

test("the register shows the band the reading was judged against", () => {
  // Read off the reading, not the location: widening a band next month must
  // not make last month's breach look compliant.
  assert.match(register, /\{row\.minCelsius\}–\{row\.maxCelsius\}°C/);
});

test("the empty state takes the reader to the tab that unblocks them", () => {
  /*
   * The register cannot be started until a band exists, and the band lives one
   * tab away. Naming that tab without going there is how an empty state
   * becomes a dead end — the user has to already know the product to escape
   * the screen telling them they are stuck.
   */
  assert.match(register, /onOpenLayout: \(\) => void;/);
  assert.match(register, /Open the Layout tab/);
  assert.match(page, /onOpenLayout=\{\(\) => setView\("layout"\)\}/);
});
