import assert from "node:assert/strict";
import test from "node:test";

import {
  getStepBlockers,
  getClinicianCredentialErrors,
  getDoctorRequiredFieldErrors,
  resolveStaffErrorStep,
  staffCredentialFields,
  staffCategoryForRoleName,
  getTemporaryPasswordVisibilityState,
  isDoctorRoleName,
} from "./staff-form.ts";

test("getTemporaryPasswordVisibilityState returns password field copy when hidden", () => {
  assert.deepEqual(getTemporaryPasswordVisibilityState(false), {
    inputType: "password",
    toggleLabel: "Show temporary password",
    toggleTitle: "Show temporary password",
  });
});

test("getTemporaryPasswordVisibilityState returns text field copy when revealed", () => {
  assert.deepEqual(getTemporaryPasswordVisibilityState(true), {
    inputType: "text",
    toggleLabel: "Hide temporary password",
    toggleTitle: "Hide temporary password",
  });
});

test("getDoctorRequiredFieldErrors requires at least one branch for any staff", () => {
  assert.deepEqual(
    getDoctorRequiredFieldErrors(
      {
        branchId: "",
        branchIds: [],
        primaryBranchId: "",
        departmentId: "",
        designation: "",
        specialization: "",
      },
      false,
    ),
    { branchId: "Select at least one branch" },
  );
});

/*
 * The rule this replaces pinned every non-doctor to exactly one branch, so a
 * receptionist covering two of them could not be recorded at all and the clinic
 * kept a second account for the same person.
 */
test("getDoctorRequiredFieldErrors lets a non-doctor hold several branches", () => {
  assert.deepEqual(
    getDoctorRequiredFieldErrors(
      {
        branchId: "branch-1",
        branchIds: ["branch-1", "branch-2"],
        primaryBranchId: "branch-2",
        departmentId: "",
        designation: "",
        specialization: "",
      },
      false,
    ),
    {},
  );
});

test("getDoctorRequiredFieldErrors refuses a primary outside the chosen branches", () => {
  assert.deepEqual(
    getDoctorRequiredFieldErrors(
      {
        branchId: "branch-1",
        branchIds: ["branch-1"],
        primaryBranchId: "branch-9",
        departmentId: "",
        designation: "",
        specialization: "",
      },
      false,
    ),
    { primaryBranchId: "Primary branch must be one of the branches above" },
  );
});

test("getDoctorRequiredFieldErrors allows a doctor to hold several branches", () => {
  assert.deepEqual(
    getDoctorRequiredFieldErrors(
      {
        branchId: "branch-1",
        branchIds: ["branch-1", "branch-2"],
        primaryBranchId: "branch-1",
        departmentId: "dept-1",
        designation: "Consultant",
        specialization: "Cardiology",
      },
      true,
    ),
    {},
  );
});

/*
 * The regression this file exists to hold down.
 *
 * The gate used to demand a consultation fee, years of experience, a licence
 * number and a qualification. The onboarding wizard has no input for any of
 * them, so a doctor with every visible field filled was refused, and the
 * refusal opened Role & posting — a step showing none of the four. It was not
 * possible to register a doctor at all.
 */
test("getDoctorRequiredFieldErrors asks only for what Role & posting shows", () => {
  const errors = getDoctorRequiredFieldErrors(
    {
      branchId: "branch-1",
      branchIds: ["branch-1"],
      departmentId: "dept-1",
      designation: "Senior Doctor",
      specialization: "Cardiology",
    },
    true,
  );

  assert.deepEqual(
    errors,
    {},
    "a doctor with every field the step shows must be allowed through",
  );
});

test("the fields the wizard never collects cannot block a doctor", () => {
  const blocked = ["consultationFee", "experience", "licenseNo", "qualification"];
  const errors = getDoctorRequiredFieldErrors(
    {
      branchId: "branch-1",
      branchIds: ["branch-1"],
      departmentId: "dept-1",
      designation: "Senior Doctor",
      specialization: "Cardiology",
    },
    true,
  );

  for (const field of blocked) {
    assert.ok(
      !(field in errors),
      `${field} has no input anywhere in the wizard, so requiring it refuses ` +
        `every doctor with no way to comply`,
    );
  }
});

const completeClinician = {
  undergraduate: { title: "MBBS" },
  highestQualification: { title: "" },
  councilRegistrations: [
    { councilName: "Delhi Medical Council", registrationNumber: "DMC/R/12345" },
  ],
  yearsInPractice: "8",
};

const emptyCredentials = {
  undergraduate: { title: "" },
  highestQualification: { title: "" },
  councilRegistrations: [{ councilName: "", registrationNumber: "" }],
  yearsInPractice: "",
};

/*
 * A refusal may only name a field the member can see.
 *
 * The Credentials step renders a different block per staff category, and the
 * Public profile step is skipped for the categories that never reach the
 * booking site. Asking every doctor for the same three things put "Undergraduate
 * degree is required" on a screen showing Highest qualification and no degree
 * field at all — the same trap this area started with, in a new place. What is
 * asked for now follows what is rendered.
 */
test("a dermatologist is asked for the fields their step renders", () => {
  assert.deepEqual(
    getClinicianCredentialErrors(emptyCredentials, true, "dermatologist"),
    {
      "onboarding.undergraduate.title":
        "Undergraduate degree is required for doctor staff",
      "onboarding.councilRegistrations.0.registrationNumber":
        "A council registration number is required for doctor staff",
      "onboarding.yearsInPractice":
        "Years in practice is required for doctor staff",
    },
  );

  assert.deepEqual(
    getClinicianCredentialErrors(completeClinician, true, "dermatologist"),
    {},
  );
});

test("a category showing Highest qualification is never asked for a degree", () => {
  // This is the reported fault: the step showed Highest qualification and the
  // refusal named an undergraduate degree that was nowhere on it.
  const errors = getClinicianCredentialErrors(emptyCredentials, true, "nurse");

  assert.ok(
    !("onboarding.undergraduate.title" in errors),
    "the nurse block renders no undergraduate field, so it cannot be demanded",
  );
  assert.deepEqual(errors, {
    "onboarding.highestQualification.title":
      "Qualification is required for doctor staff",
  });

  assert.deepEqual(
    getClinicianCredentialErrors(
      { ...emptyCredentials, highestQualification: { title: "MBBS" } },
      true,
      "nurse",
    ),
    {},
  );
});

test("a category with no public profile is never asked for years in practice", () => {
  // Step 5 is skipped for these, so the field does not exist to fill.
  for (const category of ["nurse", "pharmacist", "front_office", "management"]) {
    const errors = getClinicianCredentialErrors(
      { ...emptyCredentials, highestQualification: { title: "MBBS" } },
      true,
      category,
    );
    assert.ok(
      !("onboarding.yearsInPractice" in errors),
      `${category} is never shown step 5, so years in practice cannot be asked for`,
    );
  }
});

test("a therapist is shown no qualification field, so none is demanded", () => {
  const errors = getClinicianCredentialErrors(
    emptyCredentials,
    true,
    "therapist",
  );

  assert.deepEqual(errors, {
    "onboarding.yearsInPractice":
      "Years in practice is required for doctor staff",
  });
});

test("the pharmacist block takes a number with no council beside it", () => {
  assert.deepEqual(
    getClinicianCredentialErrors(
      {
        ...emptyCredentials,
        highestQualification: { title: "B.Pharm" },
        councilRegistrations: [
          { councilName: "", registrationNumber: "PH/1234" },
        ],
      },
      true,
      "pharmacist",
    ),
    {},
    "no council is rendered there, so a number alone must be enough",
  );
});

test("a clinician number typed without its council is caught on the council", () => {
  // The payload drops that row, so the server would otherwise refuse over the
  // very number the person can see.
  assert.deepEqual(
    getClinicianCredentialErrors(
      {
        ...completeClinician,
        councilRegistrations: [
          { councilName: "", registrationNumber: "DMC/R/12345" },
        ],
      },
      true,
      "dermatologist",
    ),
    {
      "onboarding.councilRegistrations.0.councilName":
        "Select the council this registration number belongs to",
    },
  );
});

test("non-clinical staff are asked for none of them", () => {
  assert.deepEqual(
    getClinicianCredentialErrors(emptyCredentials, false, "dermatologist"),
    {},
  );
});

test("staffCredentialFields says what each category renders", () => {
  assert.deepEqual(staffCredentialFields("dermatologist"), {
    qualification: "onboarding.undergraduate.title",
    licence: "onboarding.councilRegistrations.0.registrationNumber",
    licenceNeedsCouncil: true,
    experience: "onboarding.yearsInPractice",
  });

  assert.deepEqual(staffCredentialFields("nurse"), {
    qualification: "onboarding.highestQualification.title",
    licence: null,
    licenceNeedsCouncil: false,
    experience: null,
  });

  assert.deepEqual(staffCredentialFields(undefined), {
    qualification: "onboarding.highestQualification.title",
    licence: null,
    licenceNeedsCouncil: false,
    experience: null,
  });
});

test("each credential error routes to the step that collects it", () => {
  // They do not share a step: the degree and the registration are on
  // Credentials, years in practice is on Public profile.
  assert.deepEqual(resolveStaffErrorStep(["onboarding.undergraduate.title"]), {
    step: "credentials",
    field: "onboarding.undergraduate.title",
  });
  assert.deepEqual(
    resolveStaffErrorStep(["onboarding.councilRegistrations.0.registrationNumber"]),
    {
      step: "credentials",
      field: "onboarding.councilRegistrations.0.registrationNumber",
    },
  );
  assert.deepEqual(resolveStaffErrorStep(["onboarding.yearsInPractice"]), {
    step: "profile",
    field: "onboarding.yearsInPractice",
  });
});

test("getDoctorRequiredFieldErrors requires doctor profile fields", () => {
  assert.deepEqual(
    getDoctorRequiredFieldErrors(
      {
        branchId: "branch-1",
        branchIds: ["branch-1"],
        departmentId: "",
        designation: "",
        specialization: "",
      },
      true,
    ),
    {
      departmentId: "Department is required for doctor staff",
      designation: "Designation is required for doctor staff",
      specialization: "Specialization is required for doctor staff",
    },
  );
});

/*
 * A wizard splits one form across six screens and validates it as one, so a
 * required field can fail on a screen nobody is looking at. `roleId` did: it is
 * required, it lives on Role & posting, and pressing Save as draft from
 * Identity produced no message, no red field and no request — a dead button.
 * The resolver is what lets a refusal open the screen that owns the failure.
 */
test("resolveStaffErrorStep sends a refusal to the step that owns the field", () => {
  assert.deepEqual(resolveStaffErrorStep(["roleId"]), {
    step: "role",
    field: "roleId",
  });

  assert.deepEqual(resolveStaffErrorStep(["fullName"]), {
    step: "identity",
    field: "fullName",
  });
});

test("resolveStaffErrorStep matches a nested onboarding path by its prefix", () => {
  assert.deepEqual(
    resolveStaffErrorStep(["onboarding.undergraduate.title"]),
    { step: "credentials", field: "onboarding.undergraduate.title" },
  );
});

test("resolveStaffErrorStep opens the earliest step when several fail", () => {
  // The member is sent to the first thing they have to fix, not the last.
  assert.deepEqual(
    resolveStaffErrorStep([
      "onboarding.undergraduate.title",
      "roleId",
      "fullName",
    ]),
    { step: "identity", field: "fullName" },
  );
});

test("resolveStaffErrorStep returns null for a field it does not place", () => {
  // The caller then says something generic rather than opening a wrong step.
  assert.equal(resolveStaffErrorStep(["somethingUnmapped"]), null);
  assert.equal(resolveStaffErrorStep([]), null);
});

test("the staff category is read off the system role", () => {
  assert.equal(staffCategoryForRoleName("Doctors"), "dermatologist");
  // A doctor's saved clinician category is kept: the role cannot tell them apart.
  assert.equal(
    staffCategoryForRoleName("Doctors", "aesthetic_physician"),
    "aesthetic_physician",
  );
  assert.equal(staffCategoryForRoleName("Therapist"), "therapist");
  assert.equal(staffCategoryForRoleName("Pharmacist"), "pharmacist");
  assert.equal(staffCategoryForRoleName("Reception"), "front_office");
  assert.equal(staffCategoryForRoleName("CRM/Calling"), "front_office");
  assert.equal(staffCategoryForRoleName("Accounts", "dermatologist"), "management");
  assert.equal(staffCategoryForRoleName("", "nurse"), "nurse");
});

const postedDoctor = {
  branchId: "branch-1",
  branchIds: ["branch-1"],
  primaryBranchId: "branch-1",
  departmentId: "dept-1",
  designation: "Consultant",
  specialization: "Dermatology",
};

test("Continue is refused on Credentials while a doctor's registration is missing", () => {
  const blockers = getStepBlockers(
    {
      ...postedDoctor,
      onboarding: {
        ...emptyCredentials,
        undergraduate: { title: "MBBS" },
        staffCategory: "dermatologist",
      },
    },
    true,
    ["credentials"],
  );

  assert.deepEqual(Object.keys(blockers), [
    "onboarding.councilRegistrations.0.registrationNumber",
  ]);
});

test("a step's blockers name only its own fields", () => {
  const values = {
    ...postedDoctor,
    designation: "",
    onboarding: { ...emptyCredentials, staffCategory: "dermatologist" },
  };

  // Leaving Role & posting is blocked by the designation, not by credentials.
  assert.deepEqual(Object.keys(getStepBlockers(values, true, ["role"])), [
    "designation",
  ]);
  // Years in practice lives on Public profile, so Credentials does not ask.
  assert.equal(
    "onboarding.yearsInPractice" in
      getStepBlockers(values, true, ["credentials"]),
    false,
  );
});

test("a completed step, or a member who is not a doctor, is not blocked", () => {
  assert.deepEqual(
    getStepBlockers(
      {
        ...postedDoctor,
        onboarding: { ...completeClinician, staffCategory: "dermatologist" },
      },
      true,
      ["role", "credentials", "profile"],
    ),
    {},
  );
  assert.deepEqual(
    getStepBlockers(
      {
        ...postedDoctor,
        onboarding: { ...emptyCredentials, staffCategory: "receptionist" },
      },
      false,
      ["credentials"],
    ),
    {},
  );
});

// QA 04-12-2026: the Aesthetic Consultant role (named 'Aesthetic Consultant'
// since 27-10) got no Booking setup step, because only the retired name
// 'Aesthetic Consultant / Counsellor' was recognised as a clinician.
test("an Aesthetic Consultant gets Booking setup without a compulsory registration", () => {
  assert.equal(isDoctorRoleName("Aesthetic Consultant"), true);
  assert.equal(isDoctorRoleName("Aesthetic Consultant / Counsellor"), true);
  assert.equal(
    staffCategoryForRoleName("Aesthetic Consultant", "management"),
    "management",
  );
});
