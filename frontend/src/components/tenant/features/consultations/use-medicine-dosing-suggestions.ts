"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { appointmentsService } from "@/services/appointments.service";
import {
  applyDosingSuggestion,
  dosingCacheKey,
  formDosingDefaults,
  isUndosedForm,
  type DosingFill,
  type DosingSuggestion,
} from "./medicine-dosing.helpers";

/** A row the dosing suggestion can fill; `dosingFill` is what it filled. */
export interface DosingRow {
  id: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions: string;
  timing?: string;
  dosingFill?: DosingFill;
}

/** What the table shows for a row: who suggested, and the other choices. */
export interface DosingHint {
  source: "form" | "ai";
  pending: boolean;
  suggestion: DosingSuggestion | null;
}

export interface DosingMedicine {
  name: string;
  /** The pharmacy item, so the server reads its stocked form itself. */
  medicineId?: string;
  /** The form as the pharmacy stocks it; empty when not known. */
  type?: string;
  genericName?: string;
  strength?: string;
}

/**
 * Fills a newly added medicine's dose, frequency, timing, duration and
 * instructions: at once from its form, then from the AI for the medicine and
 * patient. Neither fill touches a value the doctor has written; a failed or
 * switched-off AI leaves the form's regimen in place without a message, since
 * the table works the same without it.
 */
export function useMedicineDosingSuggestions<Row extends DosingRow>({
  appointmentId,
  diagnoses,
  setRows,
}: {
  appointmentId: string | null | undefined;
  /** This visit's diagnoses, read when a medicine is added. */
  diagnoses: string[];
  setRows: Dispatch<SetStateAction<Row[]>>;
}) {
  const [hints, setHints] = useState<Record<string, DosingHint>>({});
  const cache = useRef(new Map<string, Promise<DosingSuggestion | null>>());
  // Once the clinic is found to have AI switched off, stop asking this visit.
  const aiOff = useRef(false);
  const diagnosesRef = useRef(diagnoses);
  useEffect(() => {
    diagnosesRef.current = diagnoses;
  }, [diagnoses]);

  const fill = useCallback(
    (rowId: string, suggestion: DosingSuggestion) => {
      setRows((rows) =>
        rows.map((row) => {
          if (row.id !== rowId) return row;
          const result = applyDosingSuggestion(
            {
              dosage: row.dosage,
              frequency: row.frequency,
              timing: row.timing ?? "",
              duration: row.duration,
              instructions: row.instructions,
            },
            suggestion,
            row.dosingFill,
          );
          return { ...row, ...result.row, dosingFill: result.fill };
        }),
      );
    },
    [setRows],
  );

  const setHint = useCallback(
    (rowId: string, hint: DosingHint | null) =>
      setHints((current) => {
        const next = { ...current };
        if (hint) next[rowId] = hint;
        else delete next[rowId];
        return next;
      }),
    [],
  );

  const requestAi = useCallback(
    (medicine: DosingMedicine): Promise<DosingSuggestion | null> => {
      const key = dosingCacheKey({
        medicine: medicine.medicineId ?? medicine.name,
        form: medicine.type,
        genericName: medicine.genericName,
        strength: medicine.strength,
      });
      const cached = cache.current.get(key);
      if (cached) return cached;

      const request = appointmentsService
        .suggestMedicineDosing(appointmentId as string, {
          medicineId: medicine.medicineId,
          medicine: medicine.name.slice(0, 200),
          genericName: medicine.genericName?.slice(0, 200) || undefined,
          strength: medicine.strength?.slice(0, 100) || undefined,
          form: medicine.type?.slice(0, 100) || undefined,
          diagnoses: diagnosesRef.current
            .map((item) => item.trim().slice(0, 200))
            .filter(Boolean)
            .slice(0, 10),
        })
        .then((result): DosingSuggestion => result)
        .catch((error: unknown) => {
          if (error instanceof Error && /switched off/i.test(error.message)) {
            aiOff.current = true;
          }
          // Not cached as a failure: the next add of this medicine may succeed.
          cache.current.delete(key);
          return null;
        });
      cache.current.set(key, request);
      return request;
    },
    [appointmentId],
  );

  const suggestFor = useCallback(
    (rowId: string, medicine: DosingMedicine) => {
      if (!medicine.name.trim() || isUndosedForm(medicine.type)) return;
      // The pharmacy's form comes first and decides; the name is read only
      // when there is none (or it is a plain "Solution").
      const fromForm = formDosingDefaults(medicine.type, medicine.name);
      if (fromForm) fill(rowId, fromForm);

      const askAi = Boolean(appointmentId) && !aiOff.current;
      if (!fromForm && !askAi) return;
      setHint(rowId, {
        source: "form",
        pending: askAi,
        suggestion: fromForm,
      });
      if (!askAi) return;

      void requestAi(medicine).then((fromAi) => {
        if (fromAi) {
          fill(rowId, fromAi);
          setHint(rowId, { source: "ai", pending: false, suggestion: fromAi });
        } else {
          setHint(
            rowId,
            fromForm
              ? { source: "form", pending: false, suggestion: fromForm }
              : null,
          );
        }
      });
    },
    [appointmentId, fill, requestAi, setHint],
  );

  const forget = useCallback(
    (rowId: string) => setHint(rowId, null),
    [setHint],
  );

  return { hints, suggestFor, forget };
}
