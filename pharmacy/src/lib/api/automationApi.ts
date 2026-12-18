/**
 * The reads and the one write behind the Automation tab on `/alerts`.
 *
 * These throw rather than falling back: a settings panel that silently shows
 * the defaults after a refused read would invite somebody to "correct"
 * settings they never saw.
 */

import { apiGet, apiPatch } from '../http';
import { normaliseAlertSettings, type AlertSettings, type AlertSettingsPatch, type JobRun } from '../alertAutomation';

const P = '/pharmacy';

export const automationApi = {
  /** `GET pharmacy/pos/settings` - `alertSettings` with defaults filled in. */
  async alertSettings(): Promise<AlertSettings> {
    const settings = await apiGet<{ alertSettings?: unknown } | null>(`${P}/pos/settings`);
    return normaliseAlertSettings(settings?.alertSettings);
  },

  /** Partial: only the changed fields. Returns the resolved settings. */
  async saveAlertSettings(patch: AlertSettingsPatch): Promise<AlertSettings> {
    const saved = await apiPatch<{ alertSettings?: unknown } | null>(`${P}/pos/settings`, {
      alertSettings: patch,
    });
    return normaliseAlertSettings(saved?.alertSettings);
  },

  /** `GET pharmacy/jobs/runs` - one row per scheduled job, never-run ones included. */
  jobRuns(): Promise<JobRun[]> {
    return apiGet<JobRun[]>(`${P}/jobs/runs`);
  },
};
