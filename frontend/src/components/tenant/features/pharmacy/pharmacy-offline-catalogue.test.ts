import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  buildSnapshot,
  CATALOGUE_STALE_AFTER_HOURS,
  CATALOGUE_STORAGE_KEY,
  describeSnapshotAge,
  isSnapshotStale,
  MAX_CACHED_MEDICINES,
  readSnapshot,
  snapshotAgeHours,
  trimCatalogue,
  writeSnapshot,
  type CachedMedicine,
} from "./pharmacy-offline-catalogue";

const medicine = (over: Partial<CachedMedicine> = {}): CachedMedicine => ({
  id: "med-1",
  code: "MED-000001",
  name: "Acnestar Gel 15g",
  strength: "15g",
  genericName: "Adapalene",
  sellingPrice: 245.5,
  gstPercent: 12,
  stockQty: 10,
  prescriptionRequired: false,
  schedule: null,
  salesUnitLabel: "tube",
  ...over,
});

const fakeStorage = () => {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
};

describe("trimCatalogue", () => {
  test("keeps a normal catalogue whole", () => {
    const rows = Array.from({ length: 50 }, (_, i) =>
      medicine({ id: `m${i}` }),
    );
    assert.equal(trimCatalogue(rows).length, 50);
  });

  // A cached row for something the shelf does not have cannot be sold offline
  // anyway, so it is the first to go.
  test("drops out-of-stock items first when over budget", () => {
    const inStock = Array.from({ length: MAX_CACHED_MEDICINES }, (_, i) =>
      medicine({ id: `in${i}`, stockQty: 5 }),
    );
    const outOfStock = Array.from({ length: 100 }, (_, i) =>
      medicine({ id: `out${i}`, stockQty: 0 }),
    );

    const trimmed = trimCatalogue([...outOfStock, ...inStock]);
    assert.equal(trimmed.length, MAX_CACHED_MEDICINES);
    assert.ok(trimmed.every((row) => row.stockQty > 0));
  });
});

describe("snapshotAgeHours", () => {
  const takenAt = "2026-08-24T09:00:00.000Z";

  test("reports whole hours since the snapshot", () => {
    assert.equal(
      snapshotAgeHours(
        buildSnapshot([medicine()], takenAt),
        Date.parse("2026-08-24T12:30:00.000Z"),
      ),
      3,
    );
  });

  // An undated price list is the one a counter should not be quoting from.
  test("treats an unreadable timestamp as no snapshot at all", () => {
    assert.equal(
      snapshotAgeHours({ takenAt: "nonsense", medicines: [] }, Date.now()),
      null,
    );
    assert.equal(snapshotAgeHours(null, Date.now()), null);
  });

  test("never reports a negative age from a clock that ran backwards", () => {
    assert.equal(
      snapshotAgeHours(
        buildSnapshot([], takenAt),
        Date.parse("2026-08-24T08:00:00.000Z"),
      ),
      0,
    );
  });
});

describe("isSnapshotStale", () => {
  const takenAt = "2026-08-24T09:00:00.000Z";

  test("a copy from this morning is fine this afternoon", () => {
    assert.equal(
      isSnapshotStale(
        buildSnapshot([], takenAt),
        Date.parse("2026-08-24T15:00:00.000Z"),
      ),
      false,
    );
  });

  test("goes stale at the stated boundary", () => {
    const boundary = Date.parse(takenAt) + CATALOGUE_STALE_AFTER_HOURS * 3600000;
    assert.equal(isSnapshotStale(buildSnapshot([], takenAt), boundary), true);
  });

  test("no snapshot is stale, not fresh", () => {
    assert.equal(isSnapshotStale(null, Date.now()), true);
  });
});

describe("describeSnapshotAge", () => {
  const takenAt = "2026-08-24T09:00:00.000Z";

  test("says how old the copy is, in words a counter would use", () => {
    assert.equal(
      describeSnapshotAge(
        buildSnapshot([], takenAt),
        Date.parse("2026-08-24T09:30:00.000Z"),
      ),
      "offline copy from the last hour",
    );
    assert.equal(
      describeSnapshotAge(
        buildSnapshot([], takenAt),
        Date.parse("2026-08-26T09:00:00.000Z"),
      ),
      "offline copy taken 2 days ago",
    );
  });

  test("says plainly when there is no copy", () => {
    assert.equal(describeSnapshotAge(null, Date.now()), "no offline copy");
  });
});

describe("readSnapshot and writeSnapshot", () => {
  test("round-trips a snapshot", () => {
    const storage = fakeStorage();
    const snapshot = buildSnapshot([medicine()], "2026-08-24T09:00:00.000Z");

    assert.equal(writeSnapshot(storage, snapshot), true);
    assert.deepEqual(readSnapshot(storage), snapshot);
  });

  test("returns null rather than throwing on rubbish in the store", () => {
    const storage = fakeStorage();
    storage.setItem(CATALOGUE_STORAGE_KEY, "{not json");
    assert.equal(readSnapshot(storage), null);
  });

  test("returns null when the stored value is the wrong shape", () => {
    const storage = fakeStorage();
    storage.setItem(CATALOGUE_STORAGE_KEY, JSON.stringify({ takenAt: "x" }));
    assert.equal(readSnapshot(storage), null);
  });

  test("survives a browser with no storage at all", () => {
    assert.equal(readSnapshot(null), null);
    assert.equal(
      writeSnapshot(null, buildSnapshot([], "2026-08-24T09:00:00.000Z")),
      false,
    );
  });

  // Losing a cached price list is an inconvenience; losing a queued bill is
  // money and a patient's paperwork. So a full store drops the cache quietly.
  test("gives up quietly and clears itself when storage is full", () => {
    const storage = {
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removed: [] as string[],
      removeItem(key: string) {
        this.removed.push(key);
      },
    };

    assert.equal(
      writeSnapshot(storage, buildSnapshot([], "2026-08-24T09:00:00.000Z")),
      false,
    );
    assert.deepEqual(storage.removed, [CATALOGUE_STORAGE_KEY]);
  });
});
