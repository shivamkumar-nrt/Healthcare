import { DEFAULT_CONSULT_TYPE } from "./reception-booking.helpers";
import type {
  PanelState,
  ProcedureSource,
  ReceptionBookingState,
  TimingMode,
} from "./reception-booking.helpers";

export type ReceptionBookingAction =
  | { type: "TOGGLE_CONSULT" }
  | { type: "TOGGLE_PROCEDURE" }
  | { type: "PATCH_CONSULT"; patch: Partial<PanelState> }
  | { type: "PATCH_PROCEDURE"; patch: Partial<PanelState> }
  | { type: "CLEAR_PACKAGE" }
  | { type: "SET_TIMING_MODE"; mode: TimingMode }
  | { type: "SET_GAP_OVERRIDE"; value: boolean }
  | { type: "GOTO_STEP"; step: 1 | 2 | 3 | 4 }
  | { type: "RESET"; branchId: string; today: string };

const CONSULT_DEFAULT_DURATION = 15;
const PROCEDURE_DEFAULT_DURATION = 45;

export function initialPanel(
  branchId: string,
  date: string,
  kind: "consult" | "procedure",
): PanelState {
  return {
    branchId,
    date,
    duration:
      kind === "consult"
        ? CONSULT_DEFAULT_DURATION
        : PROCEDURE_DEFAULT_DURATION,
    selectedTime: "",
    doctorId: "",
    departmentId: "",
    /*
     * A real value, not an empty string the picker papers over.
     *
     * The field started empty and the picker displayed `CONSULT_TYPES[0]` in
     * its place, while the payload sent `consultType || undefined` — so a
     * booking nobody touched showed one thing on screen and sent nothing at
     * all. Holding the default in state makes the screen and the request agree.
     */
    consultType: DEFAULT_CONSULT_TYPE,
    source: "package" as ProcedureSource,
    packageId: "",
    consultantId: "",
    therapistId: "",
    therapistFeeType: "",
    services: [],
  };
}

export function createInitialState(
  branchId: string,
  today: string,
): ReceptionBookingState {
  return {
    step: 1,
    furthestStep: 1,
    includeConsult: true,
    includeProcedure: false,
    consult: initialPanel(branchId, today, "consult"),
    procedure: initialPanel(branchId, today, "procedure"),
    timingMode: "sequential",
    gapOverride: false,
  };
}

// Changing any of these invalidates the panel's chosen slot (mirrors the
// existing booking form clearing the time on date/resource change). The
// procedure itself is not one of them: it now arrives as a service line, and a
// service line changes nothing about availability except through the duration
// it sets — which is on this list — so adding a billable extra must not throw
// away the time reception already picked.
const SLOT_INVALIDATING_KEYS: Array<keyof PanelState> = [
  "branchId",
  "date",
  "duration",
  "doctorId",
  "consultantId",
  "therapistId",
  "source",
  "packageId",
];

function patchPanel(panel: PanelState, patch: Partial<PanelState>): PanelState {
  const next = { ...panel, ...patch };
  const invalidates = SLOT_INVALIDATING_KEYS.some(
    (key) => key in patch && patch[key] !== panel[key],
  );
  if (invalidates && !("selectedTime" in patch)) {
    next.selectedTime = "";
  }
  return next;
}

export function receptionBookingReducer(
  state: ReceptionBookingState,
  action: ReceptionBookingAction,
): ReceptionBookingState {
  switch (action.type) {
    case "TOGGLE_CONSULT": {
      const includeConsult = !state.includeConsult;
      // Always keep at least one appointment type selected.
      if (!includeConsult && !state.includeProcedure) return state;
      return {
        ...state,
        includeConsult,
        consult: includeConsult
          ? state.consult
          : { ...state.consult, selectedTime: "" },
      };
    }
    case "TOGGLE_PROCEDURE": {
      const includeProcedure = !state.includeProcedure;
      if (!includeProcedure && !state.includeConsult) return state;
      return {
        ...state,
        includeProcedure,
        procedure: includeProcedure
          ? state.procedure
          : { ...state.procedure, selectedTime: "" },
      };
    }
    case "PATCH_CONSULT":
      return { ...state, consult: patchPanel(state.consult, action.patch) };
    case "PATCH_PROCEDURE":
      return {
        ...state,
        procedure: patchPanel(state.procedure, action.patch),
      };
    // A package belongs to the patient who bought it, so changing patient drops
    // both the chosen package and the pre-paid lines it put on the session —
    // otherwise the desk books one patient's sitting against another's name.
    case "CLEAR_PACKAGE":
      return {
        ...state,
        procedure: patchPanel(state.procedure, {
          packageId: "",
          services: state.procedure.services.filter(
            (service) => !service.prepaid,
          ),
        }),
      };
    case "SET_TIMING_MODE":
      return { ...state, timingMode: action.mode };
    case "SET_GAP_OVERRIDE":
      return { ...state, gapOverride: action.value };
    case "GOTO_STEP":
      return {
        ...state,
        step: action.step,
        furthestStep: Math.max(state.furthestStep, action.step),
      };
    case "RESET":
      return createInitialState(action.branchId, action.today);
    default:
      return state;
  }
}
