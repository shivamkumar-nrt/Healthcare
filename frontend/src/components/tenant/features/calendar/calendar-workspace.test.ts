import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import * as G from "./grid/calendar-grid.styles.ts";

/**
 * The calendar workspace: eight parts grid, four parts sidebar, and no
 * navigation rail beside either of them.
 *
 * Both are layout the browser resolves rather than numbers this code computes,
 * so what is pinned here is the class strings and the wiring — that each screen
 * claims the width, that the shell gives it up, and that it is handed back.
 */

const dir = import.meta.dirname;
const frontendRoot = path.resolve(dir, "../../../..");

const read = (relativePath: string) =>
  fs.readFileSync(path.join(frontendRoot, relativePath), "utf8");

const GRID = read("components/tenant/features/calendar/grid/CalendarGrid.tsx");
const OPD = read("components/tenant/features/schedule/ScheduleCalendarPage.tsx");
const PROCEDURE = read(
  "components/tenant/features/procedures/ProcedureScheduleCalendar.tsx",
);
const CONTEXT = read("components/tenant/dashboard/tenant-dashboard-context.tsx");
const LAYOUT = read(
  "components/tenant/dashboard/shell/TenantDashboardLayout.tsx",
);
const PREFERENCES = read(
  "components/tenant/dashboard/header-pin-preferences.ts",
);
const DATE_PICKER = read(
  "components/tenant/dashboard/components/HeaderDatePicker.tsx",
);
const CARD_COLOR_HELPERS = read(
  "components/tenant/features/schedule/calendar-card-color.helpers.ts",
);
const PROCEDURE_HELPERS = read(
  "components/tenant/features/procedures/procedure-calendar.helpers.ts",
);
const SHELL = read(
  "components/tenant/features/calendar/shell/CalendarShell.tsx",
);
const SHELL_STYLES = read(
  "components/tenant/features/calendar/shell/calendar-shell.styles.ts",
);
const SIDEBAR = read(
  "components/tenant/features/calendar/sidebar/CalendarSidebar.tsx",
);
const SIDEBAR_STYLES = read(
  "components/tenant/features/calendar/sidebar/calendar-sidebar.styles.ts",
);
const APPEARANCE_LIB = read("lib/appearance.ts");

describe("the split is nine parts grid to three parts sidebar", () => {
  test("the sidebar takes three of twelve, and says so once", () => {
    // A quarter, not a fixed 280px: the point is that the sidebar keeps its
    // share as the screen grows rather than shrinking beside a widening grid.
    // Three parts rather than four, so the doctor columns are not paying for a
    // sidebar wider than its own content needs.
    assert.equal(G.WORKSPACE_SIDEBAR_WIDTH, "w-1/4");
  });

  test("the grid takes the rest through its own flex, not a second number", () => {
    // Stating the nine as well as the three is how two numbers drift apart.
    assert.match(G.GRID_FRAME, /\bflex-1\b/);
    assert.doesNotMatch(G.WORKSPACE_SIDEBAR_BASE, /\bw-/);
  });

  test("a pinned sidebar holds its share instead of being squeezed", () => {
    // Without `shrink-0` the grid's columns push it narrower on a busy day,
    // which is the behaviour the fixed width was there to prevent.
    assert.match(G.WORKSPACE_SIDEBAR_PINNED, /\bshrink-0\b/);
    assert.match(G.WORKSPACE_SIDEBAR_PINNED, /\brelative\b/);
  });

  test("an unpinned sidebar floats over a grid that keeps its full width", () => {
    assert.match(G.WORKSPACE_SIDEBAR_FLOATING, /\babsolute right-0\b/);
    assert.match(G.WORKSPACE_SIDEBAR_FLOATING, /\bz-30\b/);
  });

  test("on a phone it takes the screen rather than a third of it", () => {
    // A third of 390px is a column neither the grid nor the sidebar can use.
    assert.match(G.WORKSPACE_SIDEBAR_MOBILE, /\bw-full\b/);
    assert.match(G.WORKSPACE_SIDEBAR_MOBILE, /\babsolute inset-0\b/);
  });

  test("the shared sidebar is the only place the three positions are chosen", () => {
    // A screen passes what it is — mobile, pinned — and gets the layout for it,
    // rather than each rebuilding the same three-way class expression.
    assert.match(GRID, /export function CalendarWorkspaceSidebar/);
    assert.match(GRID, /isMobile\s*\?\s*G\.WORKSPACE_SIDEBAR_MOBILE/);
    assert.match(GRID, /G\.WORKSPACE_SIDEBAR_WIDTH/);
    assert.match(GRID, /isPinned[\s\S]{0,80}G\.WORKSPACE_SIDEBAR_PINNED/);
  });

  test("both calendars render the one sidebar, rather than a width each", () => {
    for (const [name, source] of [
      ["appointments calendar", OPD],
      ["procedure calendar", PROCEDURE],
    ] as const) {
      assert.match(source, /<CalendarWorkspaceSidebar\b/, name);
      assert.doesNotMatch(
        source,
        /w-\[280px\]/,
        `the ${name} kept its own hard-coded sidebar width`,
      );
    }
  });
});

describe("a calendar takes the whole width of the shell", () => {
  test("both claim it, so the rail folds away for either", () => {
    assert.match(OPD, /useFullWidthWorkspace\(\)/);
    assert.match(PROCEDURE, /useFullWidthWorkspace\(\)/);
  });

  test("the claim is released by the effect that made it", () => {
    // `claim()` hands back its own release, which is the effect's cleanup — so
    // leaving the screen cannot leave the rail hidden behind it.
    assert.match(CONTEXT, /export function useFullWidthWorkspace/);
    assert.match(CONTEXT, /return claim\(\);/);
  });

  test("claims are counted, so an overlap cannot strand the rail", () => {
    // Two screens can be mounted at once during a route transition, and React
    // runs an effect's cleanup twice in development Strict Mode.
    assert.match(CONTEXT, /setFullWidthClaimCount\(\(count\) => count \+ 1\)/);
    assert.match(
      CONTEXT,
      /setFullWidthClaimCount\(\(count\) => Math\.max\(0, count - 1\)\)/,
    );
    assert.match(CONTEXT, /if \(released\) \{/);
    assert.match(
      CONTEXT,
      /const isWorkspaceFullWidth = fullWidthClaimCount > 0;/,
    );
  });

  test("the hook does not require the shell, so a route modal still renders", () => {
    // The procedure screens are also hosted inside dialogs, where there is no
    // navigation rail to give up.
    assert.match(
      CONTEXT,
      /useOptionalTenantDashboardContext\(\)\?\.claimFullWidthWorkspace/,
    );
  });

  test("the shell has no rail left to fold, and does not weigh the claim", () => {
    // Since 11-11-2026 the modules sit in the top bar and the desktop rail is
    // gone, so a calendar already has the whole width. The claim stays in the
    // context; the shell must still not re-decide it.
    assert.ok(!LAYOUT.includes("{/* Desktop Sidebar"));
    assert.doesNotMatch(LAYOUT, /isNavRailHidden/);
    assert.doesNotMatch(
      LAYOUT,
      /isWorkspaceFullWidth/,
      "the shell must not weigh the claim itself; the context resolves it",
    );
  });

  test("the mobile drawer is untouched, so modules stay reachable on a phone", () => {
    const drawerStart = LAYOUT.indexOf("{/* Mobile Drawer Sidebar */}");
    assert.ok(drawerStart !== -1);
    const drawer = LAYOUT.slice(drawerStart, LAYOUT.indexOf("</aside>", drawerStart));
    assert.doesNotMatch(drawer, /isWorkspaceFullWidth/);
  });
});

describe("the rail preference still resolves in the context", () => {
  test("it always does the opposite of what is on screen", () => {
    // Reading the resolved state rather than the stored preference is what
    // keeps it from being a dead control on a screen that hid the rail itself.
    assert.match(CONTEXT, /const toggleNavRail = useCallback/);
    assert.match(CONTEXT, /if \(!isHidden\) \{\s*return "hidden";/);
  });

  test("revealing it on a calendar outranks that screen, and only that screen", () => {
    // `shown` beats a screen's claim; `auto` is enough anywhere else, and is
    // what keeps the next calendar's auto-hide working.
    assert.match(CONTEXT, /return fullWidthClaimCount > 0 \? "shown" : "auto";/);
    assert.match(
      CONTEXT,
      /if \(!isWorkspaceFullWidth && navRailPreference === "shown"\)/,
    );
    assert.match(CONTEXT, /setNavRailPreference\("auto"\)/);
  });

  test("hiding it survives a reload; outranking a screen does not", () => {
    // `shown` answers one screen and is meaningless on the next visit, so it is
    // never written — storage holds only the standing choice.
    assert.match(PREFERENCES, /const NAV_RAIL_PREFERENCE_KEY = "kv-tenant-nav-rail"/);
    assert.match(
      PREFERENCES,
      /preference === "hidden" \? "hidden" : "auto"/,
    );
    assert.match(PREFERENCES, /=== "hidden"\s*\?\s*"hidden"\s*:\s*"auto"/);
  });

  test("an unreadable localStorage leaves the rail visible, not missing", () => {
    // Private windows and locked-down browsers throw on access; the rail is
    // navigation, so the safe failure is showing it.
    assert.match(PREFERENCES, /if \(!storage\) return "auto";/);
    assert.match(PREFERENCES, /\} catch \{\s*return "auto";/);
  });
});

describe("the day's counters live at the top of the sidebar", () => {
  test("both calendars render the cards and the summary line there", () => {
    // One block rather than two siblings, so the cards and the line under them
    // cannot be assembled differently on one screen than the other.
    for (const [name, source] of [
      ["appointments calendar", OPD],
      ["procedure calendar", PROCEDURE],
    ] as const) {
      assert.match(source, /<CalendarStatusPanel\b/, name);
    }
    assert.match(SHELL, /<CalendarStatusCards\b/);
    assert.match(SHELL, /<CalendarStatusSummary\b/);
  });

  test("a counter is drawn in its status's colour, not a tenth of it", () => {
    /*
     * They were a 10% wash behind coloured text — five pale boxes that had to
     * be read one at a time, where the point of the row is to be read at a
     * glance. Both calendars now hand the shell the status's own colour and the
     * shell draws the ground from it, so the treatment is one implementation
     * and neither screen can drift to a lighter one on its own.
     */
    assert.match(SHELL, /const isSolid = Boolean\(chip\.color\);/);
    // The clinic's exact colour from Settings › Appearance — not a deepened
    // copy of it — with the text picked to read on whatever that colour is.
    assert.match(
      SHELL,
      /backgroundColor: chip\.color,\s*\n\s*color: calendarChipInk\(chip\.color\)/,
    );
    assert.doesNotMatch(SHELL, /backgroundColor: calendarBadgeBackground\(chip\.color\)/);
    assert.doesNotMatch(SHELL_STYLES, /export const STATUS_CARD_SOLID =[^;]*text-white/);

    // OPD's colour is the `var()` a clinic repaints in Settings › Appearance,
    // so the counters follow that choice rather than pinning a second palette.
    assert.match(OPD, /color: meta\.accent,/);
    // The procedure calendar uses the same accents its sidebar cards wash
    // themselves in, so a status is one colour across that whole screen.
    assert.match(PROCEDURE, /color:\s*\n?\s*PROCEDURE_STATUS_ACCENTS\[/);

    /*
     * The selected counter is an outline in the status's colour, not a ring.
     * `ring-current` is the text's own colour on a solid card, which draws a
     * white or black line that says nothing about the status.
     */
    assert.match(SHELL, /outline: isActive \? `2px solid \$\{chip\.color\}`/);
  });

  test("a counter with no colour of its own keeps its class treatment", () => {
    // The solid treatment is opt-in through `color`; a chip without one keeps
    // its class string.
    assert.match(SHELL, /isSolid \? S\.STATUS_CARD_SOLID : chip\.badgeClassName/);
    // OPD has no "Not Confirmed" box: it was every Scheduled booking under a
    // second name, and its cards said "Scheduled" — Scheduled is that list.
    assert.doesNotMatch(OPD, /"not-confirmed"/);
    assert.doesNotMatch(OPD, /label: "Not Confirmed"/);
  });

  test("the block closes itself, whether or not it has a summary line", () => {
    /*
     * The bottom padding and the rule used to hang off the summary line, which
     * renders nothing when a surface has no exception states and no filter is
     * on — the ordinary case on the procedure calendar. So its counters ended
     * flush against the first booking in the list, with no gap and no border,
     * and the two read as one run-together block.
     */
    assert.match(SHELL_STYLES, /export const STATUS_PANEL =[^;]*pb-2\.5/);
    assert.match(SHELL_STYLES, /export const STATUS_PANEL =[^;]*border-b/);
    // And not a second time on the line inside it, or a sidebar that has one
    // would draw two rules.
    assert.doesNotMatch(SHELL_STYLES, /export const STATUS_SUMMARY_ROW =[^;]*border-b/);
    // An empty block draws no rule across nothing.
    assert.match(SHELL, /if \(!hasCards && !hasSummary\) \{/);
  });

  test("they open the list, and add sits beside the branch switcher", () => {
    // The title row above the counters (name, count, +, pin, close) is gone.
    // The counters are the first thing in the list, and the `+` is in the
    // toolbar, immediately before the branch switcher, on both calendars.
    assert.doesNotMatch(SIDEBAR_STYLES, /export const HEADER =/);
    for (const [name, source] of [
      ["appointments calendar", OPD],
      ["procedure calendar", PROCEDURE],
    ] as const) {
      const sidebar = source.slice(source.indexOf("<CalendarWorkspaceSidebar"));
      assert.doesNotMatch(sidebar, /<CalendarSidebarHeader/, name);
      assert.ok(sidebar.indexOf("<CalendarStatusPanel") >= 0, `${name}: counters not found`);
      const add = source.indexOf("<CalendarAddButton");
      const branch = source.indexOf("<CalendarBranchSwitcher");
      assert.ok(add >= 0 && add < branch, `${name}: add must sit just before the branch switcher`);
      // The list is a full-height column beside toolbar + grid on desktop, so
      // its counters are at the very top; on a phone it covers the grid only,
      // leaving the toolbar toggle reachable to close it.
      assert.match(source, /\{isMobile \? sidebarPanel : null\}\s*\n\s*<\/div>\s*\n\s*<\/div>\s*\n\s*\{isMobile \? null : sidebarPanel\}/, name);
    }
  });

  test("the filters are out of the toolbar, so they are not in two places", () => {
    for (const [name, source] of [
      ["appointments calendar", OPD],
      ["procedure calendar", PROCEDURE],
    ] as const) {
      assert.doesNotMatch(source, /\baside=\{/, `${name} still fills a toolbar filter slot`);
    }
  });

  test("the appointment list narrows with the cards sitting on top of it", () => {
    // A filter that visibly narrows the grid and leaves the list directly
    // beneath it untouched reads as a broken control.
    assert.match(OPD, /return visibleAppointments;/);
    assert.doesNotMatch(
      OPD,
      /const sidebarAppts = useMemo\(\(\) => \{[\s\S]{0,400}return allAppointments;/,
      "the sidebar list went back to reading the unfiltered set",
    );
  });
});

describe("the date control is the panel's main control on a calendar", () => {
  test("the calendars ask for the prominent size; nothing else has to", () => {
    for (const [name, source] of [
      ["appointments calendar", OPD],
      ["procedure calendar", PROCEDURE],
    ] as const) {
      assert.match(source, /size="prominent"/, name);
      assert.match(source, /quickJumpWeeks=\{\[2, 4, 6, 8, 10, 12\]\}/, name);
    }
  });

  test("the default is untouched, so the consultation headers do not move", () => {
    // Three other screens render this in a page header beside a title, where it
    // is one control among many. A size prop rather than a restyle is what keeps
    // this change inside the calendars.
    assert.match(DATE_PICKER, /size = "compact"/);
    assert.match(DATE_PICKER, /const isProminent = size === "prominent";/);
    // The compact branch keeps the heights and text sizes it always had.
    assert.match(DATE_PICKER, /h-6 px-1\.5 md:px-2 text-\[0\.6875rem\]/);
    assert.match(DATE_PICKER, /h-6 min-w-\[120px\] md:min-w-\[140px\]/);
  });

  test("the quick-jump menu is drawn only when a caller offers one", () => {
    // A page header with no weeks to jump gets no extra control.
    assert.match(DATE_PICKER, /quickJumpWeeks && quickJumpWeeks\.length > 0/);
    assert.match(DATE_PICKER, /next\.setDate\(next\.getDate\(\) \+ weeks \* 7\)/);
  });
});

describe("a booking card carries its status, and reads at arm's length", () => {
  test("the status washes the whole card, not just a chip on it", () => {
    // A column of washed cards can be read down at a glance — who is waiting,
    // who is done — where a status chip has to be read one card at a time.
    /*
     * And it is the *same* wash the grid's cards use, not a paler cousin. The
     * list was a 20% tint behind dark text while the grid beside it was the
     * colour itself — the same fact given two treatments, which is what made
     * the list read as a washed-out copy of the grid.
     */
    assert.match(SIDEBAR, /backgroundColor: calendarCardBackground\(accent\)/);
    assert.match(SIDEBAR, /borderLeft: `3px solid \$\{accent\}`/);
    assert.match(OPD, /accent=\{statusMeta\.accent\}/);
    assert.match(PROCEDURE, /accent=\{PROCEDURE_STATUS_ACCENTS\[rowStatus\]\}/);
    // Both grids draw their cards from one helper — the visit type deepened
    // by the same mix as the body, the status as the wide left strip — so the
    // two grids are one treatment.
    assert.match(OPD, /\.\.\.cardStyle,/);
    assert.match(OPD, /resolveAppointmentCardStyle\(/);
    assert.match(PROCEDURE, /\.\.\.resolveProcedureCardStyle\(/);
    assert.match(
      CARD_COLOR_HELPERS,
      /backgroundColor: calendarCardBackground\(visitColor\)/,
      "booking cards must be the colour, not a wash of it",
    );
  });

  test("the wash is strong enough for a muted palette to show through", () => {
    // This clinic's statuses are slate, mauve and terracotta rather than the
    // reference's bright pastels, and a tenth of those is a grey that says
    // nothing. Pinned because it is the difference between a coloured card and
    // an apparently broken one.
    // The card is the colour itself, darkened only when it is too light for
    // white text — `CALENDAR_SURFACE_MAX_LUMINANCE`, swept against WCAG in
    // `color-contrast.test.ts` for anything a clinic can set.
    assert.match(APPEARANCE_LIB, /CALENDAR_SURFACE_MAX_LUMINANCE = 0\.175/);
    assert.doesNotMatch(APPEARANCE_LIB, /CALENDAR_CARD_DEPTH/);
    // Which the procedure statuses can only take part in as real colours: the
    // class-string tints they used to carry could not be mixed with a card's
    // own background, and are gone rather than kept as a second answer.
    assert.doesNotMatch(PROCEDURE_HELPERS, /PROCEDURE_STATUS_TINTS/);
    assert.match(PROCEDURE_HELPERS, /export const PROCEDURE_STATUS_ACCENTS/);
  });

  test("every action on the card shares one shape and one fill", () => {
    /*
     * The WhatsApp button was the one that broke this: it carries its own brand
     * green where the other five carry `text-gray-700`, so a search-and-replace
     * over the shared classes skipped it and it alone sat on the card's tint
     * with no fill behind it. Counted rather than described, so the next such
     * edit cannot leave one behind.
     */
    const cardActions = SIDEBAR_STYLES.match(
      /"flex h-8 items-center justify-center[^"]*"/g,
    );
    assert.ok(cardActions, "the card's action buttons were not found");
    assert.equal(
      cardActions.length,
      2,
      "expected the neutral action and WhatsApp's, and nothing else",
    );
    for (const cls of cardActions) {
      assert.match(cls, /\bbg-white\/15\b/, cls);
    }
  });

  test("the doctor on a row is white, not the lane's own colour", () => {
    /*
     * The bug this pins: the meta row carried `style={{ color: meta.color }}`
     * on *both* the icon and the label, and an inline colour beats the
     * `text-white` in `CARD_META_LABEL`. So the name of the doctor doing the
     * visit was printed in that doctor's lane colour on a card already painted
     * the status's — two colours chosen with no knowledge of each other. On the
     * Waiting card the pairing is amber on burnt orange, and the name was
     * effectively invisible; the worst pairing in the palette is 1.02:1.
     *
     * Written as "the label element carries no `color`" rather than as a
     * screenshot, because the class already says white and the only way to lose
     * it again is for an inline colour to come back.
     */
    const metaLabel = SIDEBAR.match(
      /<span\s+className=\{S\.CARD_META_LABEL\}[^>]*>/,
    );
    assert.ok(metaLabel, "the meta label element was not found");
    assert.doesNotMatch(
      metaLabel[0],
      /\bcolor:/,
      "the doctor's name must take its colour from CARD_META_LABEL, which is white",
    );
    assert.match(SIDEBAR_STYLES, /export const CARD_META_LABEL =[^;]*text-white/);

    // The icon keeps the lane identity, but lifted — raw, it is the same
    // invisible pairing the label just escaped.
    assert.match(SIDEBAR, /style=\{\{ color: calendarLaneInk\(meta\.color\) \}\}/);
    assert.match(APPEARANCE_LIB, /export function calendarLaneInk\(/);
  });

  test("the card's text is a step larger than the app's small print", () => {
    // The name leads, so it grows most; the ids, doctor and time follow it.
    // One size, in the row both calendars render.
    assert.match(SIDEBAR_STYLES, /text-\[0\.875rem\] text-white hover:underline/);
    for (const key of ["CARD_IDENTITY", "CARD_META_LABEL", "CARD_META_TRAILING"]) {
      assert.match(
        SIDEBAR_STYLES,
        new RegExp(`export const ${key} =[^;]*text-\\[0\\.8125rem\\]`),
        `${key} kept its 11px row`,
      );
    }
  });
});

describe("the calendar can look at another branch without moving the app", () => {
  test("every branch-scoped read on the calendar goes through its own branch", () => {
    // The header's branch is the default, not the source. Anything still
    // reading `activeBranch.id` would keep showing the header's site while the
    // rest of the screen showed another — the worst of both.
    // The header's branch is read in exactly two places, and neither is data:
    // the effect that clears the override when the header moves, and the value
    // the switcher compares itself against. Counted, so a third one cannot
    // appear quietly.
    const headerReads = OPD.match(/activeBranch\?\.id/g) ?? [];
    assert.equal(
      headerReads.length,
      2,
      `expected 2 reads of the header branch, found ${headerReads.length}`,
    );
    assert.match(OPD, /\}, \[activeBranch\?\.id\]\);/);
    assert.match(OPD, /headerBranchId=\{activeBranch\?\.id \?\? null\}/);
    assert.doesNotMatch(
      OPD,
      /branchId: activeBranch/,
      "a branch-scoped read still uses the header's branch",
    );
    assert.match(OPD, /calendarBranch\?\.id/);
    // Including a booking started from this day, which has to land on the
    // branch whose day is on screen.
    assert.match(OPD, /branchId: calendarBranch\?\.id/);
  });

  test("it never changes the header's branch", () => {
    // The whole point: global scope stays with the header's own control.
    assert.doesNotMatch(
      OPD,
      /setActiveBranchId/,
      "the calendar must not move the branch the rest of the app is on",
    );
  });

  test("following the header is the state, not a coincidence of two ids", () => {
    // Holding an override rather than a copy of the resolved branch is what
    // stops a late-arriving branch list overwriting a choice already made.
    assert.match(OPD, /const \[branchOverrideId, setBranchOverrideId\]/);
    assert.match(OPD, /branchOverrideId\s*\n?\s*\?/);
  });

  test("the header moving wins, because it is the primary control", () => {
    const effect = OPD.slice(
      OPD.indexOf("const [branchOverrideId"),
      OPD.indexOf("const calendarBranch = useMemo"),
    );
    assert.match(effect, /setBranchOverrideId\(null\)/);
    assert.match(effect, /\}, \[activeBranch\?\.id\]\)/);
  });

  test("one branch still names itself, flat, rather than vanishing", () => {
    // It used to return null below two branches, on the reasoning that an inert
    // control is worse than none. On a single-branch clinic that reads as the
    // feature being broken — someone looks for the switcher and finds nothing
    // where it should be. So the chip stays and says which branch the calendar
    // is on; it just is not a menu, because there is nowhere to go.
    assert.match(SHELL, /if \(branches\.length === 1\) \{/);
    assert.match(SHELL, /BRANCH_SWITCHER_STATIC/);
    assert.match(SHELL, /It is the only branch on this account/);
    // A span, not a button: nothing to press.
    const single = SHELL.slice(
      SHELL.indexOf("if (branches.length === 1) {"),
      SHELL.indexOf("<DropdownMenu>"),
    );
    assert.doesNotMatch(single, /<button/);
    assert.match(single, /cursor-default/);

    // Nothing loaded is a different case from one branch, and says nothing.
    assert.match(SHELL, /if \(branches\.length === 0\) \{\s*\n[^}]*return null;/);
  });

  test("the switcher's trigger says what it is, not just a branch code", () => {
    // Its visible label is a code like "TWC", which tells a screen reader
    // nothing about what pressing it does or what it is currently showing.
    assert.match(SHELL, /aria-label=\{`Calendar branch: \$\{/);
    assert.match(SHELL, /Change the branch shown on this calendar only/);
  });

  test("it says what it does, rather than leaving it to be discovered", () => {
    assert.match(SHELL, /Changes this calendar only/);
    assert.match(SHELL, /Selected in the header/);
    // And looks different the moment the two disagree.
    assert.match(SHELL, /BRANCH_SWITCHER_OVERRIDDEN/);
  });
});
