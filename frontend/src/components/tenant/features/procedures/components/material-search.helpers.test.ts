import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  DEFAULT_MATERIAL_SEARCH_STATE,
  reduceMaterialSearchState,
  shouldAppendSearchRowOnEnter,
  shouldRequestRemoteSuggestions,
} from "./material-search.helpers.ts";

describe("material search interaction helpers", () => {
  test("typing keeps the input focused and opens the dropdown", () => {
    const next = reduceMaterialSearchState(DEFAULT_MATERIAL_SEARCH_STATE, {
      type: "input-change",
      query: "gau",
    });

    assert.deepEqual(next, {
      isFocused: true,
      isOpen: true,
      highlightedIndex: -1,
    });
  });

  test("async suggestion updates keep the dropdown open while focused", () => {
    const typingState = reduceMaterialSearchState(
      DEFAULT_MATERIAL_SEARCH_STATE,
      {
        type: "input-change",
        query: "gau",
      },
    );

    const next = reduceMaterialSearchState(typingState, {
      type: "suggestions-updated",
      query: "gau",
      hasSuggestions: true,
    });

    assert.equal(next.isOpen, true);
    assert.equal(next.isFocused, true);
  });

  test("selection closes the dropdown without dropping focus state", () => {
    const typingState = reduceMaterialSearchState(
      DEFAULT_MATERIAL_SEARCH_STATE,
      {
        type: "input-change",
        query: "gau",
      },
    );

    const next = reduceMaterialSearchState(typingState, {
      type: "select",
    });

    assert.equal(next.isOpen, false);
    assert.equal(next.isFocused, true);
    assert.equal(next.highlightedIndex, -1);
  });

  test("outside click and escape close the dropdown", () => {
    const typingState = reduceMaterialSearchState(
      DEFAULT_MATERIAL_SEARCH_STATE,
      {
        type: "input-change",
        query: "gau",
      },
    );

    assert.equal(
      reduceMaterialSearchState(typingState, {
        type: "escape",
      }).isOpen,
      false,
    );
    assert.equal(
      reduceMaterialSearchState(typingState, {
        type: "outside-click",
      }).isOpen,
      false,
    );
  });

  test("requests remote suggestions only for the active open input", () => {
    const typingState = reduceMaterialSearchState(
      DEFAULT_MATERIAL_SEARCH_STATE,
      {
        type: "input-change",
        query: "smoke",
      },
    );

    assert.equal(shouldRequestRemoteSuggestions(typingState, "smoke"), true);
    assert.equal(
      shouldRequestRemoteSuggestions(DEFAULT_MATERIAL_SEARCH_STATE, "smoke"),
      false,
    );
    assert.equal(
      shouldRequestRemoteSuggestions(
        { ...typingState, isOpen: false },
        "smoke",
      ),
      false,
    );
  });

  test("Enter appends a new row only when no suggestion is highlighted", () => {
    const typingState = reduceMaterialSearchState(
      DEFAULT_MATERIAL_SEARCH_STATE,
      {
        type: "input-change",
        query: "gau",
      },
    );

    assert.equal(shouldAppendSearchRowOnEnter(typingState, "gau", 0), true);
    assert.equal(shouldAppendSearchRowOnEnter(typingState, "   ", 0), false);
    assert.equal(shouldAppendSearchRowOnEnter(typingState, "gau", 3), true);

    const highlightedState = reduceMaterialSearchState(typingState, {
      type: "open-with-highlight",
    });

    assert.equal(
      shouldAppendSearchRowOnEnter(highlightedState, "gau", 3),
      false,
    );
  });
});
