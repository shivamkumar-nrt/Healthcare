import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  createRoleEditorRouteMode,
  editRoleEditorRouteMode,
} from "./role-editor-route-mode.ts";

describe("roleEditorRouteMode", () => {
  test("marks create routes as create mode without a role id", () => {
    assert.deepEqual(createRoleEditorRouteMode(), {
      mode: "create",
    });
  });

  test("marks edit routes as edit mode with the current role id", () => {
    assert.deepEqual(editRoleEditorRouteMode("role-123"), {
      mode: "edit",
      roleId: "role-123",
    });
  });
});
