"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  emptyPatientPortalData,
  getPatientPortalDashboard,
  getPatientPortalHealthRecords,
  type PatientPortalData,
  type PatientPortalHealthRecord,
} from "@/services/patient-portal.service";

type PatientPortalContextValue = {
  portalData: PatientPortalData;
  loading: boolean;
  refresh: () => Promise<void>;
  /**
   * The clinic's own patient record (its Patient Detail), one per clinic.
   * Loaded beside the dashboard and never holding it up: the rail's clinic
   * cards and Home's history fill in when it arrives. Empty on failure.
   */
  healthRecords: PatientPortalHealthRecord[];
};

const PatientPortalContext = createContext<PatientPortalContextValue | null>(null);

export function PatientPortalProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [portalData, setPortalData] = useState<PatientPortalData>(
    emptyPatientPortalData,
  );
  const [loading, setLoading] = useState(true);
  const [healthRecords, setHealthRecords] = useState<
    PatientPortalHealthRecord[]
  >([]);

  const refresh = async () => {
    setLoading(true);
    void getPatientPortalHealthRecords()
      .then(setHealthRecords)
      .catch(() => setHealthRecords([]));
    try {
      const nextData = await getPatientPortalDashboard();
      setPortalData(nextData);
    } catch {
      setPortalData(emptyPatientPortalData);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const value = useMemo(
    () => ({
      portalData,
      loading,
      refresh,
      healthRecords,
    }),
    [portalData, loading, healthRecords],
  );

  return (
    <PatientPortalContext.Provider value={value}>
      {children}
    </PatientPortalContext.Provider>
  );
}

export function usePatientPortalData() {
  const context = useContext(PatientPortalContext);
  if (!context) {
    throw new Error("usePatientPortalData must be used within PatientPortalProvider");
  }

  return context;
}
