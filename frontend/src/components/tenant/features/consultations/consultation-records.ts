"use client";

import { useEffect, useState } from "react";
import { appointmentsService } from "@/services/appointments.service";
import {
  mapAppointmentToConsultation,
  type ConsultationRecord,
  type ConsultationVitalsRecord,
} from "./consultation-records.helpers";

export {
  mapAppointmentToConsultation,
  type ConsultationRecord,
  type ConsultationVitalsRecord,
};

export function useOpdConsultationRecord(consultationId: string) {
  const [consultation, setConsultation] = useState<ConsultationRecord | null>(
    null,
  );
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let isActive = true;

    async function loadConsultation() {
      if (!consultationId) {
        if (isActive) {
          setConsultation(null);
          setIsLoading(false);
        }
        return;
      }

      setIsLoading(true);
      try {
        const appointment = await appointmentsService.getConsultationById(
          consultationId,
        );
        if (isActive) {
          setConsultation(mapAppointmentToConsultation(appointment));
        }
      } catch {
        if (isActive) {
          setConsultation(null);
        }
      } finally {
        if (isActive) {
          setIsLoading(false);
        }
      }
    }

    void loadConsultation();

    return () => {
      isActive = false;
    };
  }, [consultationId]);

  return { consultation, isLoading };
}
