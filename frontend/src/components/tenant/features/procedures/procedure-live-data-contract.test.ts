import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

const proceduresRoot = path.join(
  process.cwd(),
  "src",
  "components",
  "tenant",
  "features",
  "procedures",
);

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const fullPath = path.join(dir, entry);
    const stats = statSync(fullPath);

    if (stats.isDirectory()) {
      return listSourceFiles(fullPath);
    }

    return /\.(tsx?|jsx?)$/.test(entry) ? [fullPath] : [];
  });
}

function readProcedureFile(relativePath: string) {
  return readFileSync(path.join(proceduresRoot, relativePath), "utf8");
}

test("procedure feature has no active imports from retired mock data files", () => {
  const source = listSourceFiles(proceduresRoot)
    .filter((file) => !file.endsWith("procedure-live-data-contract.test.ts"))
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");

  assert.doesNotMatch(
    source,
    /from\s+["'][^"']*(?:^|\/)data\/(?:procedures|patients|tenant-staff)["']/,
  );
  assert.doesNotMatch(source, /features\/procedures\/data/);

  for (const retiredFile of [
    "data/procedures.ts",
    "data/patients.ts",
    "data/tenant-staff.ts",
  ]) {
    assert.equal(
      existsSync(path.join(proceduresRoot, retiredFile)),
      false,
      `${retiredFile} should stay retired from the procedures module`,
    );
  }
});

test("visible procedure segments remain wired to live service modules", () => {
  const expectedServices: Record<string, string[]> = {
    "ProcedureCatalogPage.tsx": ["procedureCatalogService"],
    "RoomsListPage.tsx": ["procedureRoomsService"],
    "ProcedureRoomMastersPage.tsx": ["procedureRoomMastersService"],
    "ProcedureEquipmentPage.tsx": ["procedureInventoryService"],
    "ProcedureConsumablesPage.tsx": ["procedureInventoryService"],
    "ProcedureInventorySuppliersPage.tsx": ["procedureInventoryService"],
    "ProcedurePurchaseOrdersPage.tsx": ["procedureInventoryService"],
    "ProcedurePackagesPage.tsx": ["procedurePackagesService"],
    "ScheduledProceduresPage.tsx": ["procedureWorkflowService"],
    "ProcedureLogPage.tsx": ["procedureWorkflowService"],
    "ScheduleProcedurePage.tsx": [
      "procedureBookingsService",
      "procedureCatalogService",
      "procedurePackagesService",
      "procedureRoomsService",
      "schedulesService",
    ],
  };

  for (const [relativePath, serviceNames] of Object.entries(expectedServices)) {
    const file = readProcedureFile(relativePath);

    for (const serviceName of serviceNames) {
      assert.match(
        file,
        new RegExp(`\\b${serviceName}\\b`),
        `${relativePath} should use ${serviceName}`,
      );
    }
  }
});
