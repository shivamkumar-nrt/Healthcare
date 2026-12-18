import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

/**
 * Patient Journey > Advised procedures & packages > Withdraw asked for its
 * reason in a browser `window.prompt` ("xml.siliconbricks.in says …"). It now
 * asks in the journey's own modal, with the API's length rules applied before
 * anything is sent.
 */

const source = fs.readFileSync(
  path.join(import.meta.dirname, "JourneyAdvisedPlans.tsx"),
  "utf8",
);
const backendDto = fs.readFileSync(
  path.join(
    import.meta.dirname,
    "../../../../../../../backend/src/modules-tenant/patients/journey/dto/patient-advised-plan.dto.ts",
  ),
  "utf8",
);

test("no browser prompt is used for the withdrawal reason", () => {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.ok(!/window\.(prompt|confirm|alert)\(/.test(code));
  assert.ok(source.includes("onClick={() => setIsWithdrawOpen(true)}"));
  assert.ok(source.includes("<WithdrawPlanModal"));
});

test("the modal enforces the same limits as the API", () => {
  const dto = backendDto.slice(backendDto.indexOf("class WithdrawAdvisedPlanDto"));
  const min = Number(dto.match(/@MinLength\((\d+)\)/)?.[1]);
  const max = Number(dto.match(/@MaxLength\((\d+)\)/)?.[1]);
  assert.equal(source.match(/const WITHDRAW_REASON_MIN = (\d+);/)?.[1], String(min));
  assert.equal(source.match(/const WITHDRAW_REASON_MAX = (\d+);/)?.[1], String(max));
  assert.ok(source.includes("maxLength={WITHDRAW_REASON_MAX}"));
  assert.ok(source.includes("disabled={tooShort || saving}"), "withdraw stays disabled until the reason is long enough");
});

test("it is a real dialog, sized for one question", () => {
  // The shared Radix dialog supplies role="dialog" and aria-modal itself.
  assert.ok(source.includes('from "@/components/ui/dialog"'));
  assert.ok(source.includes("<DialogContent"));
  assert.ok(source.includes('size="small"'));
  assert.ok(source.includes("className={dangerButtonClass}"));
});
