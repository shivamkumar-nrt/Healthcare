import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

/**
 * Appointments > Search. Reported as "data not refresh": search, go back, open
 * Search again — the popup still showed the old query and filters over an empty
 * list, and after opening a result it showed the old results unchanged.
 */

const source = fs.readFileSync(path.join(import.meta.dirname, "ScheduleCalendarPage.tsx"), "utf8");
const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const between = (start: string, end: string) => code.slice(code.indexOf(start), code.indexOf(end, code.indexOf(start)));

describe("appointment search popup refresh", () => {
  test("opening the popup searches again with what is still typed", () => {
    const open = between("const openSearchModal = useCallback(", "}, [runAppointmentSearch]);");
    assert.match(open, /setIsSearchModalOpen\(true\);\s*void runAppointmentSearch\(\);/);
    assert.match(code, /<CalendarSearchButton\s+onClick=\{openSearchModal\}/);
  });

  test("every way of closing it drops the results the same way", () => {
    const close = between("const closeSearchModal = useCallback(", "}, []);");
    assert.match(close, /searchSeq\.current \+= 1;/, "an in-flight search must not land after close");
    assert.match(close, /setSearchResults\(\[\]\);/);
    assert.match(close, /setHasSearched\(false\);/);

    const openResult = between("const openSearchResult = useCallback(", "}, [closeSearchModal]);");
    assert.match(openResult, /closeSearchModal\(\);/, "opening a result must not leave stale results behind");
    assert.doesNotMatch(openResult, /setIsSearchModalOpen\(false\)/);

    assert.match(code, /if \(open\) \{\s*openSearchModal\(\);\s*\} else \{\s*closeSearchModal\(\);\s*\}/);
    assert.equal((code.match(/setIsSearchModalOpen\(/g) ?? []).length, 2, "only the two helpers toggle the popup");
  });

  test("only the newest search may write its results", () => {
    const run = between("const runAppointmentSearch = useCallback(", "const closeSearchModal");
    assert.match(run, /const seq = \+\+searchSeq\.current;/);
    assert.match(run, /if \(seq !== searchSeq\.current\) return;\s*setSearchResults\(response\.data/);
  });
});
