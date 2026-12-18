"use client";

import {
  Suspense,
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { PatientFormModal } from "./PatientFormModal";
import type { PatientIntakeScan } from "./patient-intake-scan.helpers";

/** The permission the API requires to add, edit, (de)activate or delete a patient. */
export const PATIENT_MANAGE_PERMISSION = "tenant:patient.registration:create";

/**
 * Whether the signed-in user may add or change patient records.
 *
 * A doctor can read a patient but not edit the registration; offering them
 * Edit only led to a form that answered "Permission denied" on save. While
 * permissions are still loading, `loading` is true and `canManage` false.
 */
export function useCanManagePatients(): { canManage: boolean; loading: boolean } {
  const { permissionSlugs, permissionsLoading } = useAuth();
  return {
    loading: permissionsLoading,
    canManage:
      !permissionsLoading &&
      hasPermissionSlug(permissionSlugs, PATIENT_MANAGE_PERMISSION),
  };
}

/**
 * App-wide "add or edit a patient here" service.
 *
 * Every surface that used to route to `/patients/all-patients/create` or
 * `/patients/all-patients/:id/edit` now calls `openPatientForm`, so intake
 * happens over the current screen and closing it leaves the user exactly where
 * they were. Reception adding a walk-in from the middle of a filtered patients
 * list keeps that list, its page and its scroll position.
 *
 * The same bargain as the patient record modal beside it: the routed pages stay
 * for deep links, for the setup guide's call to action, and for anything else
 * still pointing at them.
 */

interface OpenPatientFormOptions {
  /** Set to edit an existing patient; omit to add a new one. */
  patientId?: string;
  /**
   * Run after a successful save, before the dialog closes — this is how a list
   * refreshes itself without knowing the dialog exists.
   *
   * Held in a ref rather than in state: a caller that passes an inline arrow
   * would otherwise change the value on every render of the surface that opened
   * the dialog, and re-render the dialog with it.
   */
  onSaved?: (patientId?: string) => void;
  /**
   * A paper intake form the AI has read: the new patient's form opens filled
   * from it, for staff to check before saving. Ignored when editing.
   */
  intakeScan?: PatientIntakeScan;
}

interface PatientFormModalContextValue {
  openPatientForm: (options?: OpenPatientFormOptions) => void;
  closePatientForm: () => void;
}

const PatientFormModalContext =
  createContext<PatientFormModalContextValue | null>(null);

export function PatientFormModalProvider({ children }: { children: ReactNode }) {
  const [form, setForm] = useState<{
    patientId?: string;
    intakeScan?: PatientIntakeScan;
  } | null>(null);
  const onSavedRef = useRef<((patientId?: string) => void) | undefined>(
    undefined,
  );

  const { canManage, loading: permissionsLoading } = useCanManagePatients();

  const openPatientForm = useCallback(
    (options?: OpenPatientFormOptions) => {
      // Every entry point hides its button without the permission; this
      // catches any that does not, before a form that cannot be saved opens.
      if (!permissionsLoading && !canManage) {
        toast.error("You do not have permission to add or edit patients.");
        return;
      }
      onSavedRef.current = options?.onSaved;
      setForm({
        patientId: options?.patientId,
        intakeScan: options?.patientId ? undefined : options?.intakeScan,
      });
    },
    [canManage, permissionsLoading],
  );

  const closePatientForm = useCallback(() => {
    setForm(null);
    onSavedRef.current = undefined;
  }, []);

  const handleSaved = useCallback(
    (patientId?: string) => {
      // The caller's refresh runs first, so the list behind the dialog is
      // already correct by the time the dialog uncovers it.
      onSavedRef.current?.(patientId);
      closePatientForm();
    },
    [closePatientForm],
  );

  const value = useMemo(
    () => ({ openPatientForm, closePatientForm }),
    [closePatientForm, openPatientForm],
  );

  return (
    <PatientFormModalContext.Provider value={value}>
      {children}
      {/* The form reads the route's params on the page variant — keep it behind
          a boundary so it never forces the surrounding tree into a client
          bailout. */}
      <Suspense fallback={null}>
        <PatientFormModal
          open={Boolean(form)}
          patientId={form?.patientId}
          intakeScan={form?.intakeScan}
          onSaved={handleSaved}
          onClose={closePatientForm}
        />
      </Suspense>
    </PatientFormModalContext.Provider>
  );
}

export function usePatientFormModal(): PatientFormModalContextValue {
  const context = useContext(PatientFormModalContext);
  if (!context) {
    throw new Error(
      "usePatientFormModal must be used within PatientFormModalProvider",
    );
  }
  return context;
}
