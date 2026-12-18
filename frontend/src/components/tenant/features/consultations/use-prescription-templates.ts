"use client";

import { useCallback, useEffect, useState } from "react";
import {
  prescriptionTemplatesService,
  type PrescriptionTemplate,
} from "@/services/prescription-templates.service";

/**
 * The prescription templates the consultation can select (18-11-2026): the
 * appointment doctor's active templates plus the all-doctors ones. Created and
 * edited in Medical Masters; here they are only read and marked used.
 */
export function usePrescriptionTemplates(appointmentId: string | undefined) {
  const [templates, setTemplates] = useState<PrescriptionTemplate[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!appointmentId) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      setTemplates(
        await prescriptionTemplatesService.forAppointment(appointmentId),
      );
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : "Could not load templates",
      );
    } finally {
      setIsLoading(false);
    }
  }, [appointmentId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  /** Moves the template to the top; the server copy is best effort. */
  const markUsed = useCallback(
    (id: string) => {
      setTemplates((current) => {
        const used = current.find((template) => template.id === id);
        if (!used) return current;
        return [
          { ...used, lastUsedAt: new Date().toISOString() },
          ...current.filter((template) => template.id !== id),
        ];
      });
      if (appointmentId) {
        void prescriptionTemplatesService
          .markUsed(appointmentId, id)
          .catch(() => undefined);
      }
    },
    [appointmentId],
  );

  return { templates, isLoading, loadError, reload, markUsed };
}
