import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

/**
 * A cancelled or no-show booking has to carry a reason.
 *
 * `UpdateAppointmentStatusDto` requires a non-blank `cancellationReason` of at
 * most 500 characters whenever `status` is `cancelled` or `no_show`. Two
 * screens shipped without one — the OPD Queue & Tokens page and the
 * Consultations list — so every cancel and no-show from either came back as a
 * 400. The list page also turned that 400 into a bare "Failed to cancel",
 * which is how it went unnoticed.
 *
 * These read the source because the defect is the *shape of a request*, which
 * no helper test can see.
 */

const SRC = path.join(import.meta.dirname, "..", "..", "..", "..");

const read = (...segments: string[]): string =>
  fs.readFileSync(path.join(SRC, ...segments), "utf8");

const stripComments = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name)
      ? [full]
      : [];
  });

describe("dropping a booking always sends a reason", () => {
  /**
   * Every object literal sent as an appointment status update that names a
   * dropping status must also name `cancellationReason`. Scoped to files that
   * actually update appointment status, so an unrelated `status: "cancelled"` —
   * a subscription, say — is not mistaken for one.
   */
  test("no appointment status update names a drop status without a reason", () => {
    const offenders: string[] = [];

    for (const file of walk(path.join(SRC, "components"))) {
      const source = stripComments(fs.readFileSync(file, "utf8"));
      if (!/updateAppointmentStatus\s*\(/.test(source)) continue;

      const calls = source.matchAll(
        /updateAppointmentStatus\s*\([^,]+,\s*\{([\s\S]*?)\}\s*\)/g,
      );
      for (const [, body] of calls) {
        if (
          /status:\s*"(cancelled|no_show)"/.test(body) &&
          !/cancellationReason/.test(body)
        ) {
          offenders.push(path.relative(SRC, file));
        }
      }
    }

    assert.deepEqual(offenders, [], `sent without a reason from: ${offenders.join(", ")}`);
  });

  test("the queue status call can carry a reason at all", () => {
    const service = stripComments(read("services", "appointments.service.ts"));
    const method = service.match(/updateQueueStatus:\s*async\s*\(([\s\S]*?)\)\s*:/)?.[1] ?? "";
    assert.match(method, /cancellationReason/, "updateQueueStatus takes no reason");
  });

  test("the OPD queue passes a reason for both cancel and no-show", () => {
    const queue = stripComments(
      read("components", "tenant", "features", "consultations", "ConsultationQueuePage.tsx"),
    );
    for (const status of ["no_show", "cancelled"]) {
      const call = queue.match(
        new RegExp(`mutateQueueStatus\\(\\s*\\w+,\\s*"${status}",[\\s\\S]*?\\);`),
      )?.[0];
      assert.ok(call, `no mutateQueueStatus call for ${status}`);
      assert.match(call, /dropReason\s*,?\s*\)/, `${status} is sent without its reason`);
    }
  });

  test("both screens ask for the reason in the dialog", () => {
    for (const file of ["ConsultationQueuePage.tsx", "ConsultationsListPage.tsx"]) {
      const source = read("components", "tenant", "features", "consultations", file);
      assert.match(source, /<AppointmentDropReasonField/, `${file} has no reason field`);
      assert.match(source, /resolveAppointmentDropReason/, `${file} does not resolve the reason`);
    }
  });

  // The API rejects anything over 500, so the box must not let it be typed.
  test("the reason box stops at the API's limit", () => {
    const field = read("components", "tenant", "features", "schedule", "AppointmentDropReasonField.tsx");
    assert.match(field, /APPOINTMENT_DROP_REASON_MAX_LENGTH\s*=\s*500/);
    assert.match(field, /maxLength=\{APPOINTMENT_DROP_REASON_MAX_LENGTH\}/);
  });
});
