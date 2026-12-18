"use client";

import { useEffect, useMemo, useState } from "react";
import { clinicHolidaysService } from "@/services/clinic-holidays.service";
import { schedulesService } from "@/services/schedules.service";
import {
  describeLaneClosure,
  findClinicHoliday,
  type CalendarClinicHoliday,
  type CalendarDoctorLeave,
  type CalendarLaneClosure,
} from "@/components/tenant/features/schedule/calendar-closures";

/**
 * What is shut, and why, for whichever calendar is asking.
 *
 * Two things close a column: a clinic holiday, which shuts every column in the
 * branch, and a doctor's approved leave, which shuts only theirs. Both the OPD
 * calendar and the procedure calendar need both — a surgeon on leave has their
 * column shut while the clinic around them is open, and the booking API refuses
 * that date either way, so a grid that did not know the difference offered a
 * slot the server would decline.
 *
 * Both surfaces used to carry their own copy of this load, identical line for
 * line. One copy means the two grids withhold exactly the same slots for
 * exactly the same reasons, and that a fix to either reaches both.
 */

/** A column, in the only terms this hook needs to decide whether it is shut. */
export interface CalendarClosureLane {
  id: string;
  /** Null for a column that is not a person — a room, say — which only a holiday closes. */
  doctorId: string | null;
  /**
   * The date this column stands for, where columns are not all the same day.
   * The OPD calendar's doctor-date view puts a week of dates side by side, so a
   * holiday can close one column and leave the rest open. Omitted, the column
   * takes the date on screen.
   */
  dateKey?: string;
}

export interface CalendarClosures {
  /** Why each column is shut, keyed by lane id. Absent means open. */
  laneClosures: Map<string, CalendarLaneClosure>;
  /**
   * The holiday covering the whole branch on this date, if any.
   *
   * This is what the banner above the grid announces; a single doctor's leave
   * never appears there, because the banner does not speak for one column.
   */
  clinicHoliday: ReturnType<typeof findClinicHoliday>;
  /** The raw reads, for a surface that needs to ask its own questions of them. */
  clinicHolidays: CalendarClinicHoliday[];
  doctorLeaves: CalendarDoctorLeave[];
}

/**
 * Load the branch's closures and resolve them against the lanes on screen.
 *
 * Both reads are best-effort. The endpoints already admit booking staff
 * (`opd.appointment:booking` is in their permission lists), so no extra rights
 * are needed to draw this; failure is swallowed because a role that cannot read
 * closures should still get a working calendar, and is no worse off than it was
 * before any of this existed.
 */
export function useCalendarClosures({
  branchId,
  dateKey,
  lanes,
}: {
  branchId: string | null | undefined;
  /** The date on screen, as `YYYY-MM-DD` in the clinic's own local time. */
  dateKey: string;
  lanes: CalendarClosureLane[];
}): CalendarClosures {
  const [clinicHolidays, setClinicHolidays] = useState<CalendarClinicHoliday[]>(
    [],
  );
  const [doctorLeaves, setDoctorLeaves] = useState<CalendarDoctorLeave[]>([]);

  useEffect(() => {
    let active = true;

    const loadClosures = async () => {
      const [holidayResult, leaveResult] = await Promise.allSettled([
        clinicHolidaysService.listHolidays({}, { page: 1, pageSize: 200 }),
        schedulesService.getScheduleLeaves({}),
      ]);

      if (!active) {
        return;
      }

      setClinicHolidays(
        holidayResult.status === "fulfilled"
          ? holidayResult.value.data.map((holiday) => ({
              name: holiday.name,
              startDate: holiday.startDate,
              endDate: holiday.endDate,
              isActive: holiday.isActive,
              branchId: holiday.branchId ?? null,
              // Carried, not resolved here: the projection lives in
              // `coversDate` so the grid and the booking API answer "is this
              // day closed" with the same rule.
              repeatsAnnually: holiday.repeatsAnnually ?? false,
            }))
          : [],
      );

      setDoctorLeaves(
        leaveResult.status === "fulfilled"
          ? leaveResult.value.map((leave) => ({
              doctorId: leave.doctor.id,
              startDate: leave.startDate,
              endDate: leave.endDate,
              leaveType: leave.leaveType,
              status: leave.status,
            }))
          : [],
      );
    };

    void loadClosures();

    return () => {
      active = false;
    };
  }, [branchId]);

  const laneClosures = useMemo(() => {
    const map = new Map<string, CalendarLaneClosure>();

    if (clinicHolidays.length === 0 && doctorLeaves.length === 0) {
      return map;
    }

    lanes.forEach((lane) => {
      const laneClosure = describeLaneClosure({
        holidays: clinicHolidays,
        leaves: doctorLeaves,
        dateKey: lane.dateKey ?? dateKey,
        branchId: branchId ?? null,
        doctorId: lane.doctorId,
      });

      if (laneClosure) {
        map.set(lane.id, laneClosure);
      }
    });

    return map;
  }, [branchId, clinicHolidays, dateKey, doctorLeaves, lanes]);

  const clinicHoliday = useMemo(
    () => findClinicHoliday(clinicHolidays, dateKey, branchId ?? null),
    [branchId, clinicHolidays, dateKey],
  );

  return { laneClosures, clinicHoliday, clinicHolidays, doctorLeaves };
}

/**
 * The one closure the banner may speak for: a holiday every column shares.
 *
 * A grid where only some columns are shut has nothing to say collectively, so
 * the banner stays away and each column carries its own reason instead.
 */
export function findSharedLaneClosure(
  lanes: CalendarClosureLane[],
  laneClosures: Map<string, CalendarLaneClosure>,
): CalendarLaneClosure | null {
  if (lanes.length === 0) {
    return null;
  }

  const closures = lanes.map((lane) => laneClosures.get(lane.id));
  const first = closures[0];

  if (!first || first.kind !== "holiday") {
    return null;
  }

  const everyLaneSharesIt = closures.every(
    (closure) => closure?.kind === "holiday" && closure.reason === first.reason,
  );

  return everyLaneSharesIt ? first : null;
}
