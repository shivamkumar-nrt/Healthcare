import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  readAppointmentSidebarPinPreference,
  readFilterPanelPreference,
  writeFilterPanelPreference,
  readHeaderPinPreference,
  writeAppointmentSidebarPinPreference,
  writeHeaderPinPreference,
} from "./header-pin-preferences.ts";

function createStorageMock(
  initialValue?: string | null,
): Pick<Storage, "getItem" | "setItem"> {
  let value = initialValue ?? null;

  return {
    getItem: () => value,
    setItem: (_key, nextValue) => {
      value = nextValue;
    },
  };
}

describe("header pin preferences", () => {
  test("defaults to pinned when no preference is stored", () => {
    assert.equal(readHeaderPinPreference(createStorageMock(null)), true);
  });

  test("reads true when the pinned preference is stored", () => {
    assert.equal(readHeaderPinPreference(createStorageMock("true")), true);
  });

  test("writes the pinned preference as a string boolean", () => {
    const storage = createStorageMock();

    writeHeaderPinPreference(true, storage);

    assert.equal(readHeaderPinPreference(storage), true);
  });

  test("fails closed when storage throws", () => {
    const storage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };

    assert.equal(readHeaderPinPreference(storage), false);
    assert.doesNotThrow(() => {
      writeHeaderPinPreference(true, storage);
    });
  });
});

describe("appointment sidebar pin preferences", () => {
  test("defaults to pinned when no preference is stored", () => {
    assert.equal(readAppointmentSidebarPinPreference(createStorageMock(null)), true);
  });

  test("respects an explicit unpinned preference", () => {
    assert.equal(readAppointmentSidebarPinPreference(createStorageMock("false")), false);
  });

  test("reads true when the appointment sidebar is pinned", () => {
    assert.equal(readAppointmentSidebarPinPreference(createStorageMock("true")), true);
  });

  test("writes the appointment sidebar preference as a string boolean", () => {
    const storage = createStorageMock();

    writeAppointmentSidebarPinPreference(false, storage);

    assert.equal(readAppointmentSidebarPinPreference(storage), false);
  });

  test("fails closed when storage throws", () => {
    const storage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };

    assert.equal(readAppointmentSidebarPinPreference(storage), false);
    assert.doesNotThrow(() => {
      writeAppointmentSidebarPinPreference(true, storage);
    });
  });
});

describe("filter panel preference", () => {
  test("defaults to open when nothing is stored", () => {
    assert.equal(readFilterPanelPreference(createStorageMock(null)), true);
  });

  test("stays open on the server, where there is no storage", () => {
    // Returning false here would render the panel closed on the server and
    // open after hydration.
    assert.equal(readFilterPanelPreference(null), true);
    assert.equal(readFilterPanelPreference(), true);
  });

  test("honours an explicitly collapsed preference", () => {
    const storage = createStorageMock();

    writeFilterPanelPreference(false, storage);

    assert.equal(readFilterPanelPreference(storage), false);
  });

  test("round-trips the open preference", () => {
    const storage = createStorageMock();

    writeFilterPanelPreference(false, storage);
    writeFilterPanelPreference(true, storage);

    assert.equal(readFilterPanelPreference(storage), true);
  });

  test("falls back to open when storage throws", () => {
    const storage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    } as Pick<Storage, "getItem" | "setItem">;

    assert.equal(readFilterPanelPreference(storage), true);
  });
});
