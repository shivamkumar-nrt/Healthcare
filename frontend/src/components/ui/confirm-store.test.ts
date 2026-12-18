import assert from "node:assert/strict";
import { test } from "node:test";
import { createConfirmStore, withConfirmDefaults } from "./confirm-store.ts";

test("a request waits for the answer", async () => {
  const store = createConfirmStore();
  const answer = store.request({ title: "Delete room PR-1?" });
  assert.equal(store.current()?.title, "Delete room PR-1?");
  store.answer(true);
  assert.equal(await answer, true);
  assert.equal(store.current(), null);
});

test("cancelling resolves false", async () => {
  const store = createConfirmStore();
  const answer = store.request({ title: "Cancel appointment?" });
  store.answer(false);
  assert.equal(await answer, false);
});

test("requests queue one after another", async () => {
  const store = createConfirmStore();
  const first = store.request({ title: "First" });
  const second = store.request({ title: "Second" });
  assert.equal(store.current()?.title, "First");
  store.answer(true);
  assert.equal(store.current()?.title, "Second");
  store.answer(false);
  assert.deepEqual(await Promise.all([first, second]), [true, false]);
});

test("listeners hear every change", () => {
  const store = createConfirmStore();
  let calls = 0;
  const stop = store.subscribe(() => {
    calls += 1;
  });
  void store.request({ title: "X" });
  store.answer(true);
  stop();
  void store.request({ title: "Y" });
  assert.equal(calls, 2);
});

test("defaults make a destructive confirmation", () => {
  assert.deepEqual(withConfirmDefaults({ title: "Delete room?" }), {
    title: "Delete room?",
    description: "This cannot be undone.",
    confirmLabel: "Confirm",
    cancelLabel: "Cancel",
    destructive: true,
  });
  assert.equal(
    withConfirmDefaults({ title: "Deactivate?", destructive: false }).description,
    "",
  );
});
