import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

/**
 * Procedures > Calendar > a sitting > Record > Costs & Printout > Convert to
 * billing opened its dialog jammed against the top of the Procedure Record and
 * cut off. The card's dialogs were a hand-built `fixed inset-0` overlay placed
 * inside the card, and the card sits inside another modal whose content is
 * centred with a CSS transform — which makes `fixed` relative to that modal,
 * not the screen. They now go through the shared Dialog primitive, which
 * portals to the body and stacks as a child layer of the modal underneath.
 */

const source = fs.readFileSync(
  path.join(import.meta.dirname, "JourneyAdvisedPlans.tsx"),
  "utf8",
);
const code = source
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^\s*\/\/.*$/gm, "");

function modalSource(): string {
  const start = code.indexOf("function Modal(");
  const end = code.indexOf("function Field(");
  assert.ok(start >= 0 && end > start, "the Modal wrapper is present");
  return code.slice(start, end);
}

test("no hand-built fixed overlay is left in the advised plans card", () => {
  assert.ok(!code.includes("fixed inset-0"));
  assert.ok(!code.includes('role="dialog"'));
  assert.ok(!code.includes("createPortal"));
});

test("the edit, withdraw and convert dialogs use the shared, portaled Dialog", () => {
  const modal = modalSource();
  assert.match(code, /from "@\/components\/ui\/dialog"/);
  assert.ok(modal.includes("<Dialog"));
  assert.ok(modal.includes("<DialogContent"));
  // The teal band every modal wears, with the title and subtitle in it.
  assert.ok(modal.includes("<DialogHeader>"));
  assert.ok(modal.includes("<DialogTitle"));
  assert.ok(modal.includes("<DialogDescription"));
  for (const name of ["WithdrawPlanModal", "EditPlanModal", "ConvertPlanModal"]) {
    const body = code.slice(code.indexOf(`function ${name}(`));
    const next = body.indexOf("\nfunction ", 1);
    const own = next > 0 ? body.slice(0, next) : body;
    assert.ok(own.includes("<Modal"), `${name} renders through Modal`);
    assert.ok(own.includes("<DialogFooter"), `${name} ends in the shared footer`);
  }
});

test("closing the dialog closes only it, and a stray click does not", () => {
  const modal = modalSource();
  // Escape / the band's close button report through onOpenChange(false),
  // which closes this dialog and nothing else.
  assert.match(modal, /onOpenChange=\{\(open\) => \{\s*if \(!open\) onClose\(\);/);
  // As before: a click outside a half-filled form is not a close.
  assert.ok(modal.includes("onInteractOutside={(event) => event.preventDefault()}"));
  // Escape is left to Radix, which hands it to the topmost layer only.
  assert.ok(!modal.includes("onEscapeKeyDown"));
});

test("the dialog carries the journey fonts it lost by leaving the card", () => {
  const modal = modalSource();
  assert.ok(code.includes('import { journeyFontClass } from "./journey-fonts";'));
  assert.ok(modal.includes("journey-scope ${journeyFontClass}"));
});

test("Convert to billing still generates the invoice from the same dialog", () => {
  const convert = code.slice(code.indexOf("function ConvertPlanModal("));
  assert.ok(convert.includes('title="Convert to billing"'));
  assert.ok(convert.includes("Generate invoice &amp; collect"));
  assert.ok(convert.includes("onClick={onClose}"), "Cancel closes this dialog only");
});
