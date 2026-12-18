import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  buildStartConsultationPrescriptionPayload,
  extractStartConsultationDraftFromAiState,
  filterMedicationSuggestions,
  hasPersistableAiState,
  mapPrescriptionDetailToStartConsultationState,
  mergeMedicineCatalogues,
  mergeStartConsultationAiState,
  parseStartConsultationAdditionalNotes,
  serializeStartConsultationAdditionalNotes,
} from "./start-consultation-prescription.helpers.ts";

type AppointmentPrescriptionDetail = Parameters<
  typeof mapPrescriptionDetailToStartConsultationState
>[0];

function createDetail(
  overrides: Partial<AppointmentPrescriptionDetail> = {},
): AppointmentPrescriptionDetail {
  return {
    context: {
      appointmentId: "appointment-1",
      prescriptionId: "prescription-1",
      tokenNumber: "T-001",
      appointmentDate: "2026-04-11",
      startTime: "09:00",
      endTime: "09:15",
      visitType: "walk_in",
      status: "in_consultation",
      chiefComplaint: "Fever",
      appointmentNotes: null,
      doctorId: "doctor-1",
      doctorName: "Dr Ravi",
      doctorSpecialization: "General Medicine",
      departmentId: "department-1",
      departmentName: "General Medicine",
      branchId: "branch-1",
      branchName: "Main Branch",
      prescriptionStatus: "drafted",
      prescribedAt: null,
      entryMode: "ai",
    },
    patient: {
      patientId: "patient-1",
      patientNumber: "P-001",
      patientName: "Ravi",
      patientAge: 37,
      patientGender: "Male",
      phone: null,
      email: null,
      bloodGroup: "B+",
      allergies: ["Penicillin"],
      medicalHistory: ["Hypertension"],
      currentMedications: ["Metformin"],
    },
    diagnosis: ["Viral fever (A99)"],
    additionalNotes:
      "Clinical summary\n\n[START_CONSULTATION_FOLLOW_UP_NOTES]\nReview after labs",
    items: [
      {
        id: "item-1",
        medication: "Paracetamol",
        type: "Tablet",
        dosage: "650mg",
        frequency: "1-1-1",
        route: "Oral",
        duration: "3 days",
        instructions: "After food",
        quantity: null,
        refills: null,
        rawText: null,
        medicineId: "med-para-650",
      },
    ],
    dietInclude: ["Hydration"],
    dietAvoid: ["Spicy food"],
    dietNotes: "Warm fluids",
    exercises: [{ activity: "Walking", detail: "10 mins" }],
    followUpDate: "2026-04-18",
    followUpTime: "10:30",
    followUpCount: 3,
    followUpFrequency: "weekly",
    followUpTests: ["CBC"],
    followUpMonitoring: ["Temperature chart"],
    precautions: ["Return if symptoms worsen"],
    redFlags: ["Breathing difficulty"],
    plannedProcedures: ["Chemical peel"],
    procedureInstructions: "Any dermatologist may perform.",
    advice: "Avoid sun for two weeks. Use SPF 50.",
    generalInstructions: "Take everything after food. Complete the full course.",
    aiState: {
      transcript: ["Doctor: Take paracetamol", "Patient: Okay"],
      suggestions: [
        {
          medication: "Paracetamol",
          type: "Tablet",
          dosage: "650mg",
          frequency: "1-1-1",
          route: "Oral",
          duration: "3 days",
          instructions: "After food",
          quantity: "9",
          refills: "0",
          rawText: null,
        },
      ],
      reportReady: true,
      reportProgress: 100,
      reportStep: "Completed",
      aiReportSections: { medications: true },
      reportPayload: { summary: "done" },
      recording: {
        url: "/public/uploads/consultations/ai-prescriptions/appointment-1.webm",
        mimeType: "audio/webm",
        fileName: "appointment-1.webm",
        sizeBytes: 1024,
      },
      requestDebug: {
        generatedAt: "2026-05-26T10:30:00.000Z",
        transcript: "Doctor: Take paracetamol\nPatient: Okay",
        prompts: [
          {
            provider: "claude",
            model: "claude-test",
            purpose: "prescription",
            label: "structured_prescription",
            userPrompt: "Transform transcript into JSON.",
          },
        ],
        ragContext: { diagnosis: [] },
        patientClinicalContext: { age: 42 },
        followUpAvailabilityContext: null,
      },
    },
    ...overrides,
  };
}

describe("start consultation prescription helpers", () => {
  test("round-trips split clinical and follow-up notes through the shared backend field", () => {
    const serialized = serializeStartConsultationAdditionalNotes(
      "Clinical summary",
      ["Dry cough", "Fever with chills"],
      ["Penicillin"],
      "Review after labs",
    );

    assert.equal(
      serialized,
      "Clinical summary\n\n[START_CONSULTATION_SYMPTOMS]\nDry cough\nFever with chills\n\n[START_CONSULTATION_ALLERGIES]\nPenicillin\n\n[START_CONSULTATION_FOLLOW_UP_NOTES]\nReview after labs",
    );
    assert.deepEqual(parseStartConsultationAdditionalNotes(serialized), {
      clinicalNotes: "Clinical summary",
      symptoms: ["Dry cough", "Fever with chills"],
      allergies: ["Penicillin"],
      followUpNotes: "Review after labs",
      examination: "",
    });
  });

  test("the examination tab round-trips through the same field", () => {
    const serialized = serializeStartConsultationAdditionalNotes(
      "Clinical summary",
      [],
      [],
      "",
      "Papules on both cheeks",
    );
    assert.equal(
      serialized,
      "Clinical summary\n\n[START_CONSULTATION_EXAMINATION]\nPapules on both cheeks",
    );
    assert.equal(
      parseStartConsultationAdditionalNotes(serialized).examination,
      "Papules on both cheeks",
    );
    // Examination alone is still worth saving.
    assert.ok(serializeStartConsultationAdditionalNotes("", [], [], "", "Clear"));
  });

  test("hydrates saved prescription detail back into start consultation state", () => {
    const hydrated =
      mapPrescriptionDetailToStartConsultationState(createDetail());

    assert.equal(hydrated.composerMode, "ai");
    assert.equal(hydrated.diagnosis[0]?.description, "Viral fever");
    assert.equal(hydrated.diagnosis[0]?.code, "A99");
    assert.equal(hydrated.prescriptions[0]?.medication, "Paracetamol");
    assert.equal(hydrated.clinicalNotes, "Clinical summary");
    assert.deepEqual(hydrated.symptoms, []);
    assert.deepEqual(hydrated.allergies, []);
    assert.equal(hydrated.followUpCount, "3");
    assert.equal(hydrated.followUpFrequency, "weekly");
    // A record saved before the advised list existed comes back as that list,
    // by name: its one shared instruction cannot be split between procedures.
    assert.deepEqual(hydrated.advisedProcedures, [
      { procedureId: null, name: "Chemical peel", instruction: "", date: "" },
    ]);
    // Read from its own column, not parsed back out of the notes blob.
    assert.equal(hydrated.advice, "Avoid sun for two weeks. Use SPF 50.");
    assert.equal(
      hydrated.generalInstructions,
      "Take everything after food. Complete the full course.",
    );
    assert.equal(hydrated.followUpNotes, "Review after labs");
    assert.equal(hydrated.aiState?.recording?.fileName, "appointment-1.webm");
  });

  test("hydrates saved pre-prescription intake without switching to ai prescription mode", () => {
    const hydrated = mapPrescriptionDetailToStartConsultationState(
      createDetail({
        context: {
          ...createDetail().context,
          entryMode: "smart",
        },
        additionalNotes: "",
        items: [],
        diagnosis: [],
        aiState: {
          transcript: ["Nurse: Fever since yesterday"],
          suggestions: [],
          reportReady: true,
          reportProgress: 100,
          reportStep: "Completed",
          aiReportSections: { prePrescriptionIntake: true },
          reportPayload: {
            prePrescriptionIntake: {
              chiefComplaint: "Fever",
              problemSummary: "Fever with chills since yesterday",
              symptoms: ["Fever", "Chills"],
              allergies: ["Penicillin"],
              currentMedications: ["Metformin"],
              medicalHistory: ["Diabetes"],
              redFlags: ["Breathing difficulty"],
              notes: "Patient reports weakness.",
            },
          },
          recording: {
            url: "/public/uploads/consultations/ai-prescriptions/intake.webm",
            mimeType: "audio/webm",
            fileName: "intake.webm",
            sizeBytes: 1024,
          },
          requestDebug: null,
        },
      }),
    );

    assert.equal(hydrated.composerMode, "quick");
    assert.equal(
      hydrated.clinicalNotes,
      [
        "Problem: Fever with chills since yesterday",
        "Patient reports weakness.",
        "Current medications: Metformin",
        "History: Diabetes",
        "Red flags: Breathing difficulty",
      ].join("\n"),
    );
    assert.deepEqual(hydrated.symptoms, ["Fever", "Chills"]);
    assert.deepEqual(hydrated.allergies, ["Penicillin"]);
    assert.equal(hydrated.prescriptions.length, 0);
    assert.equal(hydrated.aiState?.suggestions.length, 0);
  });

  test("merges live transcript, suggestions, and recording with persisted ai report fields", () => {
    const merged = mergeStartConsultationAiState({
      currentAiState: createDetail().aiState,
      transcriptLines: ["Doctor: Continue hydration"],
      suggestions: [
        {
          id: "ai-1",
          medication: "ORS",
          type: "Powder",
          dosage: "1 sachet",
          frequency: "SOS",
          route: "Oral",
          duration: "2 days",
          instructions: "After loose stools",
          quantity: "2",
          refills: "0",
          rawText: null,
        },
      ],
      recording: {
        url: "/public/uploads/consultations/ai-prescriptions/appointment-1-v2.webm",
        mimeType: "audio/webm",
        fileName: "appointment-1-v2.webm",
        sizeBytes: 2048,
      },
    });

    assert.equal(merged?.transcript[0], "Doctor: Continue hydration");
    assert.equal(merged?.suggestions[0]?.medication, "ORS");
    assert.equal(merged?.reportReady, true);
    assert.deepEqual(merged?.reportPayload, { summary: "done" });
    assert.equal(merged?.recording?.fileName, "appointment-1-v2.webm");
    assert.equal(
      merged?.requestDebug?.prompts[0]?.label,
      "structured_prescription",
    );
  });

  test("builds a prescription payload that preserves existing advisory data and current ai state", () => {
    const detail = createDetail();
    const mergedAiState = mergeStartConsultationAiState({
      currentAiState: detail.aiState,
      transcriptLines: ["Doctor: Continue hydration"],
      suggestions: [],
      recording: detail.aiState?.recording ?? null,
    });

    const payload = buildStartConsultationPrescriptionPayload({
      status: "drafted",
      composerMode: "ai",
      diagnosis: [
        {
          id: "diag-1",
          code: "A99",
          description: "Viral fever",
          type: "Primary",
        },
      ],
      prescriptions: [
        {
          id: "item-1",
          medication: "Paracetamol",
          dosage: "650mg",
          frequency: "1-1-1",
          duration: "3 days",
          instructions: "After food",
          type: "Tablet",
          route: "Oral",
        },
      ],
      clinicalNotes: "Clinical summary",
      symptoms: ["Dry cough"],
      allergies: ["Penicillin"],
      followUpCount: "3",
      followUpFrequency: "weekly",
      followUpNotes: "Review after labs",
      advisedProcedures: [
        {
          procedureId: "proc-1",
          name: "Chemical peel",
          instruction: "Any dermatologist may perform.",
        },
        { procedureId: "proc-2", name: "PRP", instruction: "  " },
      ],
      advice: "Avoid sun for two weeks. Use SPF 50.",
      generalInstructions: "Take everything after food.",
      aiState: mergedAiState,
      existingDetail: detail,
    });

    assert.equal(payload.entryMode, "ai");
    assert.deepEqual(payload.dietInclude, ["Hydration"]);
    assert.equal(payload.followUpCount, 3);
    assert.equal(payload.followUpFrequency, "weekly");
    // The list alone; the server derives the older pair from it.
    assert.deepEqual(payload.advisedProcedures, [
      {
        procedureId: "proc-1",
        name: "Chemical peel",
        instruction: "Any dermatologist may perform.",
      },
      { procedureId: "proc-2", name: "PRP" },
    ]);
    assert.equal(payload.plannedProcedures, undefined);
    assert.equal(payload.procedureInstructions, undefined);
    assert.equal(payload.advice, "Avoid sun for two weeks. Use SPF 50.");
    // Prescription-wide instructions travel on their own field, apart from both
    // advice and the per-medicine instructions on each item.
    assert.equal(payload.generalInstructions, "Take everything after food.");
    assert.equal(payload.items[0]?.instructions, "After food");
    // Advice must never leak into the notes blob — a dedicated column is the
    // entire point, and duplicating it would make the two disagree on edit.
    assert.equal(
      payload.additionalNotes?.includes("Avoid sun for two weeks"),
      false,
    );
    assert.deepEqual(payload.followUpTests, ["CBC"]);
    assert.equal(payload.additionalNotes?.includes("Dry cough"), true);
    assert.equal(payload.additionalNotes?.includes("Penicillin"), true);
    assert.equal(payload.additionalNotes?.includes("Review after labs"), true);
    assert.equal(payload.aiState?.transcript[0], "Doctor: Continue hydration");
    assert.equal(payload.aiState?.reportReady, true);
    assert.equal(
      payload.aiState?.requestDebug?.prompts[0]?.userPrompt,
      "Transform transcript into JSON.",
    );
  });

  test("keeps intake-only ai state in smart mode when quick composer is used", () => {
    const detail = createDetail({
      context: {
        ...createDetail().context,
        entryMode: "smart",
      },
      items: [],
      aiState: {
        transcript: ["Nurse: Fever since yesterday"],
        suggestions: [],
        reportReady: true,
        reportProgress: 100,
        reportStep: "Completed",
        aiReportSections: { prePrescriptionIntake: true },
        reportPayload: {
          prePrescriptionIntake: {
            chiefComplaint: "Fever",
            symptoms: ["Fever"],
          },
        },
        recording: null,
        requestDebug: null,
      },
    });

    const payload = buildStartConsultationPrescriptionPayload({
      status: "drafted",
      composerMode: "quick",
      diagnosis: [],
      prescriptions: [],
      clinicalNotes: "Problem: Fever",
      symptoms: ["Fever"],
      allergies: [],
      followUpCount: "",
      followUpFrequency: "",
      followUpNotes: "",
      advisedProcedures: [],
      advice: "   ",
      generalInstructions: "   ",
      aiState: detail.aiState,
      existingDetail: detail,
    });

    assert.equal(payload.entryMode, "smart");
    // Whitespace-only advice is omitted, so clearing the box stores NULL rather
    // than a blank string the read side would then render as an empty box.
    assert.equal(payload.advice, undefined);
    assert.equal(payload.generalInstructions, undefined);
    // An exercise with no activity is dropped rather than forwarded. Sending it
    // makes the API reject the entire prescription, which is how ~9.5k seeded
    // records became unsavable.
    const withBadExercises = buildStartConsultationPrescriptionPayload({
      status: "drafted",
      composerMode: "quick",
      diagnosis: [],
      prescriptions: [],
      clinicalNotes: "",
      symptoms: [],
      allergies: [],
      followUpCount: "",
      followUpFrequency: "",
      followUpNotes: "",
      advisedProcedures: [],
      advice: "",
      generalInstructions: "",
      aiState: null,
      existingDetail: {
        ...detail,
        exercises: [
          { activity: "Walking", detail: "Daily" },
          { activity: "   ", detail: "orphaned" },
          { activity: "", detail: null },
        ],
      },
    });
    assert.deepEqual(withBadExercises.exercises, [
      { activity: "Walking", detail: "Daily" },
    ]);
    assert.equal(payload.aiState?.suggestions?.length, 0);
    assert.equal(
      payload.aiState?.reportPayload?.prePrescriptionIntake?.chiefComplaint,
      "Fever",
    );
  });

  test("detects whether an ai state should keep the consultation in ai mode", () => {
    assert.equal(hasPersistableAiState(null), false);
    assert.equal(
      hasPersistableAiState({
        transcript: [],
        suggestions: [],
        reportReady: false,
        reportProgress: 0,
        reportStep: null,
        aiReportSections: {},
        reportPayload: null,
        recording: null,
        requestDebug: null,
      }),
      false,
    );
    assert.equal(
      hasPersistableAiState({
        transcript: ["Doctor: Hello"],
        suggestions: [],
        reportReady: false,
        reportProgress: 0,
        reportStep: null,
        aiReportSections: {},
        reportPayload: null,
        recording: null,
        requestDebug: null,
      }),
      true,
    );
  });

  test("extracts the full consultation draft from AI transcription payload", () => {
    const draft = extractStartConsultationDraftFromAiState({
      transcript: ["Doctor: Fever and cough"],
      suggestions: [],
      reportReady: true,
      reportProgress: 100,
      reportStep: "Completed",
      aiReportSections: {
        consultationDraft: true,
      },
      reportPayload: {
        consultationDraft: {
          chiefComplaint: "Fever",
          symptoms: ["Fever", { symptom: "Cough" }],
          allergies: [{ name: "Penicillin" }],
          clinicalNotes: "Patient has fever for two days.",
          diagnosis: [{ code: "J06.9", name: "Upper respiratory infection" }],
          labOrders: ["CBC"],
          procedures: ["Nebulization"],
          followUp: {
            nextVisit: "2026-05-29",
            time: "11:15",
            notes: "Review after CBC",
          },
        },
      },
      recording: null,
      requestDebug: null,
    });

    assert.equal(draft.chiefComplaint, "Fever");
    assert.deepEqual(draft.symptoms, ["Fever", "Cough"]);
    assert.deepEqual(draft.allergies, ["Penicillin"]);
    assert.equal(draft.clinicalNotes, "Patient has fever for two days.");
    assert.deepEqual(draft.diagnosis, [
      {
        code: "J06.9",
        description: "Upper respiratory infection",
        type: "Primary",
      },
    ]);
    assert.deepEqual(draft.labOrders, ["CBC"]);
    assert.deepEqual(draft.procedures, ["Nebulization"]);
    assert.equal(draft.followUpDate, "2026-05-29");
    assert.equal(draft.followUpTime, "11:15");
    assert.equal(draft.followUpNotes, "Review after CBC");
  });
});

describe("filterMedicationSuggestions", () => {
  const catalogue = [
    { name: "Sotret 20mg Capsule", genericName: "Isotretinoin", isActive: true },
    { name: "Sotret 10mg Capsule", genericName: "Isotretinoin", isActive: true },
    { name: "Doxt-SL 100mg Capsule", genericName: "Doxycycline", isActive: true },
    { name: "Isotretinoin Gel 0.05%", genericName: "Isotretinoin", isActive: true },
    { name: "Retired Sotret 5mg", genericName: "Isotretinoin", isActive: false },
  ];

  test("offers nothing until the doctor types", () => {
    assert.deepEqual(filterMedicationSuggestions(catalogue, ""), []);
    assert.deepEqual(filterMedicationSuggestions(catalogue, "   "), []);
  });

  test("matches the brand name case-insensitively, prefixes first", () => {
    // "Isotretinoin" also contains "sotret", so it must rank below the two
    // brands that actually start with it.
    const names = filterMedicationSuggestions(catalogue, "sotret").map(
      (item) => item.name,
    );
    assert.deepEqual(names, [
      "Sotret 20mg Capsule",
      "Sotret 10mg Capsule",
      "Isotretinoin Gel 0.05%",
    ]);
  });

  test("ranks brand-name prefixes above generic-name matches", () => {
    // "Isotretinoin Gel" starts with the query, so it must outrank the two
    // Sotret rows that only match on their generic name.
    const names = filterMedicationSuggestions(catalogue, "isotretinoin").map(
      (item) => item.name,
    );
    assert.equal(names[0], "Isotretinoin Gel 0.05%");
    assert.ok(names.includes("Sotret 20mg Capsule"));
  });

  test("finds a brand by its generic name", () => {
    const names = filterMedicationSuggestions(catalogue, "doxycycline").map(
      (item) => item.name,
    );
    assert.deepEqual(names, ["Doxt-SL 100mg Capsule"]);
  });

  test("never offers a de-activated medicine", () => {
    const names = filterMedicationSuggestions(catalogue, "retired").map(
      (item) => item.name,
    );
    assert.deepEqual(names, []);
  });

  test("returns every match by default, not a top-N slice", () => {
    // Three active rows contain "capsule"; the doctor must be able to reach all
    // of them, so nothing is dropped unless a limit is asked for.
    assert.equal(filterMedicationSuggestions(catalogue, "capsule").length, 3);
  });

  test("caps the list only when a limit is passed", () => {
    assert.equal(filterMedicationSuggestions(catalogue, "capsule", 2).length, 2);
    assert.equal(filterMedicationSuggestions(catalogue, "capsule", 0).length, 0);
  });

  test("finds a medicine by its code or strength", () => {
    const stocked = [
      {
        name: "Sotret 20mg Capsule",
        genericName: "Isotretinoin",
        code: "MED-000001",
        strength: "20mg",
        isActive: true,
      },
      {
        name: "Doxt-SL 100mg Capsule",
        genericName: "Doxycycline",
        code: "MED-000003",
        strength: "100mg",
        isActive: true,
      },
    ];
    assert.deepEqual(
      filterMedicationSuggestions(stocked, "MED-000003").map((i) => i.name),
      ["Doxt-SL 100mg Capsule"],
    );
  });
});

describe("mergeMedicineCatalogues", () => {
  test("keeps the local catalogue when the server found nothing", () => {
    const local = [{ id: "a" }, { id: "b" }];
    assert.deepEqual(mergeMedicineCatalogues(local, []), local);
  });

  test("appends server-only medicines without duplicating shared ids", () => {
    const merged = mergeMedicineCatalogues(
      [{ id: "a" }, { id: "b" }],
      [{ id: "b" }, { id: "c" }],
    );
    assert.deepEqual(
      merged.map((item) => item.id),
      ["a", "b", "c"],
    );
  });

  test("surfaces a medicine that exists only on the server", () => {
    const merged = mergeMedicineCatalogues([], [{ id: "far-page-medicine" }]);
    assert.deepEqual(
      merged.map((item) => item.id),
      ["far-page-medicine"],
    );
  });
});

describe("linking prescription lines to the pharmacy medicine", () => {
  // The same fields every save carries; only the lines differ between tests.
  const baseInput = {
    status: "prescribed" as const,
    composerMode: null,
    diagnosis: [],
    clinicalNotes: "",
    symptoms: [],
    allergies: [],
    followUpCount: "",
    followUpFrequency: "" as const,
    followUpDate: "",
    followUpNotes: "",
    advisedProcedures: [],
    advice: "",
    generalInstructions: "",
    aiState: null,
  };
  const rx = (overrides: Record<string, string | undefined> = {}) => ({
    id: "rx-1",
    medication: "Paracetamol",
    dosage: "650mg",
    frequency: "1-1-1",
    duration: "3 days",
    instructions: "",
    ...overrides,
  });
  const medicines = [
    { id: "med-para-500", name: "Paracetamol", strength: "500mg" },
    { id: "med-para-650", name: "Paracetamol", strength: "650mg" },
  ];

  test("a reopened prescription keeps the medicine each line was saved with", () => {
    const state = mapPrescriptionDetailToStartConsultationState(createDetail());
    assert.equal(state.prescriptions[0]?.medicineId, "med-para-650");
  });

  test("the save sends the medicine the line names, strength included", () => {
    const payload = buildStartConsultationPrescriptionPayload({
      ...baseInput,
      prescriptions: [rx()],
      medicines,
    });
    assert.equal(payload.items[0]?.medicineId, "med-para-650");
  });

  test("a medicine picked from the list is sent even outside the loaded catalogue", () => {
    const payload = buildStartConsultationPrescriptionPayload({
      ...baseInput,
      prescriptions: [rx({ medication: "Rare Drug", medicineId: "med-rare" })],
    });
    assert.equal(payload.items[0]?.medicineId, "med-rare");
  });

  test("a line nothing identifies is sent without an id", () => {
    const payload = buildStartConsultationPrescriptionPayload({
      ...baseInput,
      prescriptions: [rx({ medication: "Paracetamol", dosage: "" })],
      medicines,
    });
    assert.equal(payload.items[0]?.medicineId, undefined);
  });
});

describe("AI Scribe result onto the consultation (16-10-2026)", () => {
  const aiState = {
    transcript: ["Doctor: BP is 130 by 85, pulse 78."],
    suggestions: [],
    reportReady: true,
    reportProgress: 100,
    reportStep: "Completed",
    aiReportSections: {},
    reportPayload: {
      consultationDraft: {
        chiefComplaint: "Fever for 3 days",
        history: "Diabetic for 5 years",
        examination: "Throat congested",
        vitals: { bp: "130/85", pulse: 78, temperature: "101 F", spo2: null },
        advice: "Plenty of fluids",
        generalInstructions: "Complete the course",
        followUp: { nextVisit: "2026-10-23", time: "10:30", count: 2, frequency: "weekly" },
      },
      vitalsAssessment: [{ parameter: "SpO2", value: "97 %" }],
      dietRecommendations: [{ items: ["Soups"], avoid: ["Cold drinks"], notes: "Light meals" }],
      exerciseRecommendations: [{ activity: "Walk", frequency: "daily", duration: "20 min" }],
      precautions: [{ category: "General", items: ["Rest"] }],
      followUp: { redFlags: ["Breathlessness"], monitoring: ["Temperature twice a day"] },
    },
  } as never;

  test("every field the conversation touched is extracted", () => {
    const draft = extractStartConsultationDraftFromAiState(aiState);
    assert.equal(draft.history, "Diabetic for 5 years");
    assert.equal(draft.examination, "Throat congested");
    assert.equal(draft.advice, "Plenty of fluids");
    assert.equal(draft.generalInstructions, "Complete the course");
    assert.equal(draft.followUpDate, "2026-10-23");
    assert.equal(draft.followUpCount, "2");
    assert.equal(draft.followUpFrequency, "weekly");
    assert.deepEqual(draft.vitals, {
      systolic: "130",
      diastolic: "85",
      pulse: "78",
      temp: "101",
      // Not in the draft: the report's assessment is not read, as it may
      // describe another visit's vitals (27-10-2026).
      spo2: "",
      weight: "",
      height: "",
      respiratoryRate: "",
    });
    assert.deepEqual(draft.dietInclude, ["Soups"]);
    assert.deepEqual(draft.dietAvoid, ["Cold drinks"]);
    assert.equal(draft.exercises[0].activity, "Walk");
    assert.deepEqual(draft.precautions, ["Rest"]);
    assert.deepEqual(draft.redFlags, ["Breathlessness"]);
  });

  test("the advice from the conversation is saved when nothing was saved before", () => {
    const payload = buildStartConsultationPrescriptionPayload({
      status: "drafted",
      composerMode: "ai",
      diagnosis: [],
      prescriptions: [],
      clinicalNotes: "",
      symptoms: [],
      allergies: [],
      followUpCount: "",
      followUpFrequency: "",
      followUpDate: "",
      followUpNotes: "",
      advisedProcedures: [],
      advice: "",
      generalInstructions: "",
      aiState,
      existingDetail: null,
    });
    assert.deepEqual(payload.dietInclude, ["Soups"]);
    assert.deepEqual(payload.precautions, ["Rest"]);
    assert.deepEqual(payload.redFlags, ["Breathlessness"]);
    assert.deepEqual(payload.followUpMonitoring, ["Temperature twice a day"]);
    assert.equal(payload.followUpTime, "10:30");
    assert.equal(payload.exercises?.[0]?.activity, "Walk");
  });
});
