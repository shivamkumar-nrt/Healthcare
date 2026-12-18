import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  buildServicePickerOptions,
  calculateServiceGst,
  collectVisibleServiceLegend,
  effectiveServiceGstPercent,
  emptyServiceCatalogueSettings,
  filterEligiblePerformers,
  filterServicePickerOptions,
  formatDuration,
  priceForBranch,
  readServiceCatalogueSettings,
  resolveAppointmentCardColor,
  resolveBranchPrice,
  resolveDefaultPerformer,
  resolveServiceColor,
  resolveServiceLineColor,
  serviceChipStyle,
  servicePickerValue,
  setBranchPrice,
  splitDuration,
  summarizeServiceRow,
  toDurationMinutes,
  toServiceCatalogueSettingsInput,
  type ServiceCatalogueDraft,
  procedureNeedsDepartment,
} from "./service-catalogue.helpers";

const BRANCH_A = "branch-a";
const BRANCH_B = "branch-b";

function createDraft(
  overrides: Partial<ServiceCatalogueDraft> = {},
): ServiceCatalogueDraft {
  return {
    ...emptyServiceCatalogueSettings(),
    kind: "procedure",
    id: "svc-1",
    code: "PROC-001",
    name: "Laser Hair Removal — Full Body",
    subType: "Minor",
    departmentId: "dept-1",
    description: "",
    durationValue: "4",
    durationUnit: "hours",
    price: "45000",
    gstPercent: "5",
    isActive: true,
    ...overrides,
  };
}

describe("service catalogue duration", () => {
  test("shows a clean multiple of an hour in hours, and anything else in minutes", () => {
    assert.deepEqual(splitDuration(240), { value: "4", unit: "hours" });
    assert.deepEqual(splitDuration(60), { value: "1", unit: "hours" });
    // 90 minutes is not shown as 1.5 hours: it would round back to 2 hours on
    // save and silently lengthen every booking of that service.
    assert.deepEqual(splitDuration(90), { value: "90", unit: "minutes" });
    assert.deepEqual(splitDuration(20), { value: "20", unit: "minutes" });
  });

  test("treats a missing or zero duration as unset", () => {
    assert.deepEqual(splitDuration(null), { value: "", unit: "minutes" });
    assert.deepEqual(splitDuration(0), { value: "", unit: "minutes" });
  });

  test("converts back to the minutes the API stores", () => {
    assert.equal(toDurationMinutes("4", "hours"), 240);
    assert.equal(toDurationMinutes("45", "minutes"), 45);
    assert.equal(toDurationMinutes("", "minutes"), null);
    assert.equal(toDurationMinutes("0", "hours"), null);
    assert.equal(toDurationMinutes("-3", "minutes"), null);
  });

  test("round-trips every duration the editor can produce", () => {
    for (const minutes of [15, 20, 30, 45, 60, 90, 120, 240]) {
      const { value, unit } = splitDuration(minutes);
      assert.equal(toDurationMinutes(value, unit), minutes);
    }
  });

  test("formats a duration for the list row", () => {
    assert.equal(formatDuration(240), "4 hr");
    assert.equal(formatDuration(20), "20 min");
    assert.equal(formatDuration(null), "—");
  });
});

describe("service catalogue GST", () => {
  test("a taxable draft with no rate picked is at the rate the field shows", () => {
    // The field showed 5% while the split and the save used 0%, until the
    // rate was changed by hand.
    const rate = effectiveServiceGstPercent({
      gstPercent: "0",
      taxTreatment: "taxable",
    });
    assert.equal(rate, 5);

    const gst = calculateServiceGst({
      price: 5000,
      gstPercent: rate,
      taxTreatment: "taxable",
      priceIncludesGst: false,
    });
    assert.equal(gst.total, 5250);
  });

  test("keeps a picked rate, and an exempt draft is at 0%", () => {
    assert.equal(
      effectiveServiceGstPercent({ gstPercent: "18", taxTreatment: "taxable" }),
      18,
    );
    assert.equal(
      effectiveServiceGstPercent({ gstPercent: "18", taxTreatment: "exempt" }),
      0,
    );
  });

  // GST & Taxes (04-11-2026): a picked tax is the rate, including 0%.
  test("a draft following a tax is at that tax's rate, even 0%", () => {
    assert.equal(
      effectiveServiceGstPercent({
        gstPercent: "0",
        taxTreatment: "taxable",
        taxRateId: "gst-0",
      }),
      0,
    );
  });

  test("works a GST-inclusive price backwards out of the total", () => {
    const gst = calculateServiceGst({
      price: 45000,
      gstPercent: 5,
      taxTreatment: "taxable",
      priceIncludesGst: true,
    });

    assert.equal(gst.taxableValue, 42857.14);
    assert.equal(gst.cgst, 1071.43);
    assert.equal(gst.sgst, 1071.43);
    // The rows on screen must add up to the total the patient is quoted.
    assert.equal(
      Number((gst.taxableValue + gst.cgst + gst.sgst).toFixed(2)),
      gst.total,
    );
  });

  test("adds GST on top when the price is entered without it", () => {
    const gst = calculateServiceGst({
      price: 1000,
      gstPercent: 18,
      taxTreatment: "taxable",
      priceIncludesGst: false,
    });

    assert.equal(gst.taxableValue, 1000);
    assert.equal(gst.cgst, 90);
    assert.equal(gst.sgst, 90);
    assert.equal(gst.total, 1180);
  });

  test("never taxes an exempt service, whatever rate is left in the field", () => {
    const gst = calculateServiceGst({
      price: 800,
      gstPercent: 18,
      taxTreatment: "exempt",
      priceIncludesGst: false,
    });

    assert.equal(gst.rate, 0);
    assert.equal(gst.cgst, 0);
    assert.equal(gst.sgst, 0);
    assert.equal(gst.total, 800);
  });

  test("splits the tax evenly between CGST and SGST", () => {
    const gst = calculateServiceGst({
      price: 2000,
      gstPercent: 12,
      taxTreatment: "taxable",
      priceIncludesGst: false,
    });

    assert.equal(gst.cgst, gst.sgst);
    assert.equal(gst.cgst + gst.sgst, 240);
  });
});

describe("service catalogue branch pricing", () => {
  test("falls back to the headline price where a branch has no override", () => {
    const draft = createDraft({ branchIds: [BRANCH_A, BRANCH_B] });

    assert.equal(priceForBranch(draft, BRANCH_A), 45000);
  });

  test("uses the branch override where one is set", () => {
    const draft = createDraft({
      branchIds: [BRANCH_A, BRANCH_B],
      branchPrices: [{ branchId: BRANCH_B, price: 39000 }],
    });

    assert.equal(priceForBranch(draft, BRANCH_B), 39000);
    assert.equal(priceForBranch(draft, BRANCH_A), 45000);
  });

  test("replaces rather than duplicates a branch price", () => {
    const first = setBranchPrice([], BRANCH_A, 45000);
    const second = setBranchPrice(first, BRANCH_A, 41000);

    assert.equal(second.length, 1);
    assert.deepEqual(second[0], { branchId: BRANCH_A, price: 41000 });
  });
});

describe("service catalogue payload", () => {
  test("drops a price for a branch the service is no longer offered at", () => {
    const draft = createDraft({
      branchIds: [BRANCH_A],
      branchPrices: [
        { branchId: BRANCH_A, price: 45000 },
        { branchId: BRANCH_B, price: 39000 },
      ],
    });

    const payload = toServiceCatalogueSettingsInput(draft);

    assert.deepEqual(payload.branchPrices, [
      { branchId: BRANCH_A, price: 45000 },
    ]);
  });

  test("drops an incentive row left at zero rather than sending a null payout", () => {
    const draft = createDraft({
      incentives: [
        { beneficiary: "Therapist", basis: "Work points / sitting", value: 12 },
        { beneficiary: "Reception", basis: "Fixed amount / sitting", value: 0 },
      ],
    });

    const payload = toServiceCatalogueSettingsInput(draft);

    assert.equal(payload.incentives.length, 1);
    assert.equal(payload.incentives[0]?.beneficiary, "Therapist");
  });

  test("sends the tax the service follows", () => {
    const payload = toServiceCatalogueSettingsInput(
      createDraft({ taxRateId: "gst-18" }),
    );

    assert.equal(payload.taxRateId, "gst-18");
  });

  test("sends the consumables cost as a number", () => {
    const payload = toServiceCatalogueSettingsInput(
      createDraft({ consumablesCost: "1850.00" }),
    );

    assert.equal(payload.consumablesCost, 1850);
  });
});

describe("service catalogue settings read", () => {
  test("opens a row saved before these fields existed on safe defaults", () => {
    const settings = readServiceCatalogueSettings({});

    assert.equal(settings.isOnlineBookable, false);
    assert.equal(settings.priceIncludesGst, false);
    assert.equal(settings.bookingPath, "direct");
    assert.deepEqual(settings.branchIds, []);
    assert.deepEqual(settings.incentives, []);
  });

  test("survives a null row instead of throwing on the editor", () => {
    assert.deepEqual(
      readServiceCatalogueSettings(null),
      emptyServiceCatalogueSettings(),
    );
  });
});

describe("service list summary", () => {
  const branches = [
    { id: BRANCH_A, name: "Plot 53" },
    { id: BRANCH_B, name: "Plot 84" },
  ];

  const base = {
    price: 1000,
    gstPercent: 18,
    branchIds: [] as string[],
    eligibleStaffIds: [] as string[],
    taxTreatment: "taxable" as const,
    priceIncludesGst: false,
  };

  test("shows what the patient is billed, not just the entered price", () => {
    const summary = summarizeServiceRow(base, branches);

    assert.equal(summary.price, 1000);
    assert.equal(summary.patientPays, 1180);
    assert.equal(summary.gstLabel, "18%");
  });

  test("reads a GST-inclusive price as its own total", () => {
    const summary = summarizeServiceRow(
      { ...base, price: 1180, priceIncludesGst: true },
      branches,
    );

    assert.equal(summary.patientPays, 1180);
  });

  test("labels an exempt service without a rate", () => {
    const summary = summarizeServiceRow(
      { ...base, taxTreatment: "exempt" },
      branches,
    );

    assert.equal(summary.gstLabel, "Exempt");
    assert.equal(summary.patientPays, 1000);
  });

  test("says where a service is offered", () => {
    // No branches ticked is no restriction, not "nowhere" — booking filters the
    // same way, so an unnarrowed service really is offered everywhere.
    assert.equal(
      summarizeServiceRow(base, branches).availabilityLabel,
      "All branches",
    );
    assert.equal(
      summarizeServiceRow({ ...base, branchIds: [BRANCH_A] }, branches)
        .availabilityLabel,
      "Plot 53",
    );
    assert.equal(
      summarizeServiceRow(
        { ...base, branchIds: [BRANCH_A, BRANCH_B] },
        branches,
      ).availabilityLabel,
      "All branches",
    );
  });

  test("counts branches when several are named but not all", () => {
    const three = [...branches, { id: "branch-c", name: "Plot 12" }];

    assert.equal(
      summarizeServiceRow({ ...base, branchIds: [BRANCH_A, BRANCH_B] }, three)
        .availabilityLabel,
      "2 branches",
    );
  });

  test("says an unassigned service may be booked with anyone", () => {
    assert.equal(summarizeServiceRow(base, branches).teamLabel, "Any staff");
    assert.equal(
      summarizeServiceRow({ ...base, eligibleStaffIds: ["a", "b"] }, branches)
        .teamLabel,
      "2 assigned",
    );
  });
});

describe("service picker options", () => {
  const options = buildServicePickerOptions({
    consultationServices: [
      { id: "svc-1", name: "Consultation", visitType: "Follow-up", price: 500 },
      { id: "svc-2", name: "Dressing", visitType: null, price: 300 },
    ],
    procedures: [
      {
        id: "proc-1",
        name: "HydraFacial",
        code: "PROC-004",
        category: "Minor",
        baseCost: "4500.00",
      },
    ],
  });

  test("lists consultation services and procedures together", () => {
    assert.equal(options.length, 3);
    assert.deepEqual(
      options.map((option) => option.kind),
      ["service", "service", "procedure"],
    );
  });

  test("keeps the visit type, because it is what tells two same-named rows apart", () => {
    assert.equal(options[0]?.subtitle, "Follow-up");
    // No visit type recorded still has to say what kind of row it is.
    assert.equal(options[1]?.subtitle, "Consultation");
  });

  test("shows a procedure by its category and code", () => {
    assert.equal(options[2]?.subtitle, "Minor · PROC-004");
    assert.equal(options[2]?.price, 4500);
  });

  test("builds the prefixed value the booking handler parses back", () => {
    assert.equal(servicePickerValue(options[0]!), "service:svc-1");
    assert.equal(servicePickerValue(options[2]!), "procedure:proc-1");
  });

  test("searches the subtitle as well as the name", () => {
    assert.deepEqual(
      filterServicePickerOptions(options, "hydra").map((item) => item.id),
      ["proc-1"],
    );
    // Reception types what they mean — "follow-up" is not in any name.
    assert.deepEqual(
      filterServicePickerOptions(options, "follow").map((item) => item.id),
      ["svc-1"],
    );
    assert.deepEqual(
      filterServicePickerOptions(options, "PROC-004").map((item) => item.id),
      ["proc-1"],
    );
  });

  test("returns everything when nothing is typed", () => {
    assert.equal(filterServicePickerOptions(options, "   ").length, 3);
  });

  test("returns nothing rather than everything when there is no match", () => {
    assert.deepEqual(filterServicePickerOptions(options, "botox"), []);
  });
});

describe("service line colour", () => {
  const options = buildServicePickerOptions({
    consultationServices: [
      {
        id: "svc-1",
        name: "Consultation",
        visitType: "Follow-up",
        price: 500,
        calendarColor: "#5B2A56",
      },
    ],
    procedures: [
      {
        id: "proc-1",
        name: "HydraFacial",
        baseCost: 4500,
        calendarColor: "#3E8E7E",
      },
    ],
  });

  test("takes a procedure line's colour from the catalogue it is linked to", () => {
    assert.equal(
      resolveServiceLineColor(
        { procedureCatalogId: "proc-1", name: "Anything at all" },
        options,
      ),
      "#3E8E7E",
    );
  });

  test("matches a consultation line back by name, since it carries no id", () => {
    assert.equal(
      resolveServiceLineColor(
        { procedureCatalogId: null, name: "consultation" },
        options,
      ),
      "#5B2A56",
    );
  });

  test("gives a hand-typed line a stable colour of its own rather than grey", () => {
    const first = resolveServiceLineColor(
      { procedureCatalogId: null, name: "Bandage change" },
      options,
    );
    const again = resolveServiceLineColor(
      { procedureCatalogId: null, name: "Bandage change" },
      options,
    );

    assert.equal(first, again);
    assert.match(first, /^#[0-9A-F]{6}$/i);
  });

  test("falls back by name when the linked procedure is no longer listed", () => {
    assert.equal(
      resolveServiceLineColor(
        { procedureCatalogId: "gone", name: "HydraFacial" },
        options,
      ),
      "#3E8E7E",
    );
  });

  test("washes the chip in the colour it is given", () => {
    const style = serviceChipStyle("#3E8E7E");

    assert.equal(style.color, "#3E8E7E");
    assert.match(style.backgroundColor, /#3E8E7E/);
    assert.match(style.borderColor, /#3E8E7E/);
    // A wash, not a fill: the text on top has to stay readable.
    assert.notEqual(style.backgroundColor, "#3E8E7E");
  });
});

describe("appointment card colour", () => {
  const options = buildServicePickerOptions({
    consultationServices: [
      {
        id: "svc-1",
        name: "Standard Consultation",
        visitType: "New Visit",
        price: 2000,
        calendarColor: "#5B2A56",
      },
    ],
    procedures: [
      {
        id: "proc-1",
        name: "Chemical Peel",
        baseCost: 4500,
        calendarColor: "#B0673F",
      },
    ],
  });

  test("colours a booking by the service it is for", () => {
    assert.equal(
      resolveAppointmentCardColor(
        { primaryService: { name: "Chemical Peel", procedureCatalogId: "proc-1" } },
        options,
      ),
      "#B0673F",
    );
    assert.equal(
      resolveAppointmentCardColor(
        {
          primaryService: {
            name: "Standard Consultation",
            procedureCatalogId: null,
          },
        },
        options,
      ),
      "#5B2A56",
    );
  });

  test("leaves a booking with no service to its existing colour", () => {
    // Every booking made before services could be attached is this case; a
    // colour here would say something the booking does not.
    assert.equal(resolveAppointmentCardColor({}, options), null);
    assert.equal(
      resolveAppointmentCardColor({ primaryService: null }, options),
      null,
    );
    assert.equal(
      resolveAppointmentCardColor(
        { primaryService: { name: "  ", procedureCatalogId: null } },
        options,
      ),
      null,
    );
  });

  test("builds the legend from what is on screen, once per service", () => {
    const legend = collectVisibleServiceLegend(
      [
        { primaryService: { name: "Chemical Peel", procedureCatalogId: "proc-1" } },
        { primaryService: { name: "Chemical Peel", procedureCatalogId: "proc-1" } },
        {
          primaryService: {
            name: "Standard Consultation",
            procedureCatalogId: null,
          },
        },
        { primaryService: null },
      ],
      options,
    );

    assert.deepEqual(legend, [
      { name: "Chemical Peel", color: "#B0673F" },
      { name: "Standard Consultation", color: "#5B2A56" },
    ]);
  });

  test("legend is empty when nothing on screen carries a service", () => {
    assert.deepEqual(collectVisibleServiceLegend([{}, {}], options), []);
  });
});

describe("service colour", () => {
  test("uses the stored colour when the service has one", () => {
    assert.equal(resolveServiceColor("#A23B3B", "svc-1"), "#A23B3B");
  });

  test("gives an uncoloured service a stable colour of its own", () => {
    const first = resolveServiceColor(null, "svc-1");
    const second = resolveServiceColor(null, "svc-1");
    const other = resolveServiceColor("", "svc-2");

    assert.equal(first, second);
    assert.notEqual(first, other);
  });
});

describe("service staff eligibility", () => {
  const staff = [
    { id: "user-1", name: "Dr Rao" },
    { id: "user-2", name: "Dr Menon" },
    { id: "user-3", name: "Therapist Iyer" },
  ];

  test("an unrestricted service may be booked with anyone", () => {
    // `eligibleStaffIds` was added defaulted to '{}', so reading empty as
    // "nobody" would empty the performer picker on every existing service.
    assert.deepEqual(filterEligiblePerformers(staff, []), staff);
    assert.deepEqual(filterEligiblePerformers(staff, null), staff);
    assert.deepEqual(filterEligiblePerformers(staff, undefined), staff);
  });

  test("a restricted service offers only the staff named on it", () => {
    assert.deepEqual(
      filterEligiblePerformers(staff, ["user-2", "user-3"]).map((m) => m.id),
      ["user-2", "user-3"],
    );
  });

  test("falls back to everyone rather than leaving reception unable to book", () => {
    // Every named performer is off-duty or unlisted at this branch.
    assert.deepEqual(filterEligiblePerformers(staff, ["user-9"]), staff);
  });

  test("opens on the default performer when they are actually offered", () => {
    assert.equal(resolveDefaultPerformer(staff, "user-2"), "user-2");
  });

  test("ignores a default performer who is not in the picker", () => {
    assert.equal(resolveDefaultPerformer(staff, "user-9"), null);
    assert.equal(resolveDefaultPerformer(staff, null), null);
  });
});

describe("service branch pricing off a saved row", () => {
  const branchPrices = [
    { branchId: BRANCH_A, price: 1500 },
    { branchId: BRANCH_B, price: 900 },
  ];

  test("bills the branch its own price where one is set", () => {
    assert.equal(resolveBranchPrice(1000, branchPrices, BRANCH_B), 900);
  });

  test("falls back to the headline price with no override or no branch", () => {
    assert.equal(resolveBranchPrice(1000, branchPrices, "branch-z"), 1000);
    assert.equal(resolveBranchPrice(1000, branchPrices, null), 1000);
    assert.equal(resolveBranchPrice("1000.00", [], BRANCH_A), 1000);
  });

  test("prices the picker at the branch being booked into", () => {
    const options = buildServicePickerOptions({
      consultationServices: [
        {
          id: "svc-1",
          name: "Standard Consultation",
          visitType: "New Visit",
          price: 800,
          branchPrices: [{ branchId: BRANCH_B, price: 650 }],
        },
      ],
      procedures: [
        {
          id: "proc-1",
          name: "Chemical Peel",
          baseCost: "4000.00",
          branchPrices: [{ branchId: BRANCH_B, price: 3500 }],
        },
      ],
      branchId: BRANCH_B,
    });

    assert.deepEqual(
      options.map((option) => option.price),
      [650, 3500],
    );
  });

  test("keeps the headline price when the picker has no branch in hand", () => {
    const options = buildServicePickerOptions({
      consultationServices: [
        {
          id: "svc-1",
          name: "Standard Consultation",
          price: 800,
          branchPrices: [{ branchId: BRANCH_B, price: 650 }],
        },
      ],
      procedures: [],
    });

    assert.equal(options[0].price, 800);
  });
});

// The default Aesthetic Consultation (02-11-2026) belongs to no department, so
// renaming or repricing it must not ask for one; every other procedure must.
describe("procedureNeedsDepartment", () => {
  test("an ordinary procedure needs one", () => {
    assert.equal(procedureNeedsDepartment({ systemKey: null }), true);
    assert.equal(procedureNeedsDepartment({}), true);
  });

  test("a default row does not", () => {
    assert.equal(
      procedureNeedsDepartment({ systemKey: "aesthetic-consultation" }),
      false,
    );
  });
});
