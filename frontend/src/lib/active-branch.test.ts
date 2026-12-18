import assert from "node:assert/strict";
import test from "node:test";

import { clientApi } from "./client-api.ts";
import { ACTIVE_BRANCH_HEADER, readActiveBranchId } from "./active-branch.ts";

type WindowStub = {
  location: { pathname: string; hostname: string };
  localStorage: {
    getItem: (key: string) => string | null;
    setItem?: (key: string, value: string) => void;
    removeItem?: (key: string) => void;
  };
};

function withWindow(stub: WindowStub, run: () => Promise<void> | void) {
  const globals = globalThis as unknown as { window?: WindowStub };
  const previous = globals.window;
  globals.window = stub;
  try {
    return run();
  } finally {
    globals.window = previous;
  }
}

const buildWindow = (branchId: string | null): WindowStub => ({
  location: { pathname: "/dashboard/overview", hostname: "xml.localtest.me" },
  localStorage: { getItem: () => branchId },
});

test("reads nothing on the server, where there is no selection to read", () => {
  assert.equal(readActiveBranchId(), null);
});

// localStorage throws outright in a few contexts (private windows, blocked site
// data). A request that cannot be built is worse than one sent without a branch.
test("survives a localStorage that throws", async () => {
  await withWindow(
    {
      location: { pathname: "/dashboard/overview", hostname: "x.localtest.me" },
      localStorage: {
        getItem: () => {
          throw new Error("site data blocked");
        },
      },
    },
    () => {
      assert.equal(readActiveBranchId(), null);
    },
  );
});

/*
 * The whole point of the header: it travels on every request from one place.
 * Threading a branch through each service by hand is what left switching
 * branches cosmetic — it changed the header label and little else.
 */
test("sends the selected branch on every request", async () => {
  await withWindow(buildWindow("branch-a"), async () => {
    let seen: string | null = null;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = ((_url: string, init: RequestInit) => {
      seen = new Headers(init.headers).get(ACTIVE_BRANCH_HEADER);
      return Promise.resolve(
        new Response(JSON.stringify({ data: {} }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    }) as typeof fetch;

    try {
      await clientApi("/appointments");
    } finally {
      globalThis.fetch = originalFetch;
    }

    assert.equal(seen, "branch-a");
  });
});

test("sends no branch header when nothing is selected", async () => {
  await withWindow(buildWindow(null), async () => {
    let had = true;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = ((_url: string, init: RequestInit) => {
      had = new Headers(init.headers).has(ACTIVE_BRANCH_HEADER);
      return Promise.resolve(
        new Response(JSON.stringify({ data: {} }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    }) as typeof fetch;

    try {
      await clientApi("/appointments");
    } finally {
      globalThis.fetch = originalFetch;
    }

    assert.equal(had, false);
  });
});
