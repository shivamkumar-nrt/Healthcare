"use client";

import {
  Suspense,
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import type { ReactNode } from "react";
import { PatientDetailModal } from "./PatientDetailModal";

/**
 * App-wide "open the patient record here" service.
 *
 * Every surface that used to route to `/patients/all-patients/:id` just to look
 * at a record now calls `openPatientDetail`, so the record opens over the
 * current screen and closing it leaves the user exactly where they were. The
 * routed page still exists for deep links, breadcrumbs and "open full page".
 */

interface PatientDetailModalContextValue {
  openPatientDetail: (patientId: string, patientName?: string) => void;
  closePatientDetail: () => void;
  /** The record that is open, read by `PatientDetailModalHost`. */
  patient: { id: string; name?: string } | null;
}

const PatientDetailModalContext =
  createContext<PatientDetailModalContextValue | null>(null);

export function PatientDetailModalProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [patient, setPatient] = useState<{
    id: string;
    name?: string;
  } | null>(null);

  const openPatientDetail = useCallback(
    (patientId: string, patientName?: string) => {
      setPatient({ id: patientId, name: patientName });
    },
    [],
  );

  const closePatientDetail = useCallback(() => setPatient(null), []);

  const value = useMemo(
    () => ({ openPatientDetail, closePatientDetail, patient }),
    [closePatientDetail, openPatientDetail, patient],
  );

  return (
    <PatientDetailModalContext.Provider value={value}>
      {children}
    </PatientDetailModalContext.Provider>
  );
}

/**
 * Where the record dialog is drawn. Mounted by the dashboard inside
 * `PatientFormModalProvider`, not by the provider above: the intake form needs
 * this provider (it opens a matched patient's record), and the record's
 * profile needs the form (its Edit button) — so state lives up here and the
 * dialog renders down there.
 */
export function PatientDetailModalHost() {
  const { patient, closePatientDetail } = usePatientDetailModal();
  return (
    // The record reads the URL (search params) — keep it behind a boundary so
    // it never forces the surrounding tree into a client bailout.
    <Suspense fallback={null}>
      <PatientDetailModal
        patientId={patient?.id ?? null}
        patientName={patient?.name}
        onClose={closePatientDetail}
      />
    </Suspense>
  );
}

export function usePatientDetailModal(): PatientDetailModalContextValue {
  const context = useContext(PatientDetailModalContext);
  if (!context) {
    throw new Error(
      "usePatientDetailModal must be used within PatientDetailModalProvider",
    );
  }
  return context;
}
