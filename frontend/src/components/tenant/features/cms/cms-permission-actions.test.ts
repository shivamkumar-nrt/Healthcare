import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  getCmsLandingActionVisibility,
  getCmsPageActionVisibility,
  type CmsPermissionChecker,
} from "./cms-permission-actions.ts";

function checker(granted: string[]): CmsPermissionChecker {
  return (feature, action = "read") => {
    const actions = Array.isArray(action) ? action : [action];
    return actions.some((item) => granted.includes(`${feature}:${item}`));
  };
}

describe("CMS permission action visibility", () => {
  test("hides landing write actions for read-only users", () => {
    assert.deepEqual(getCmsLandingActionVisibility(checker(["cms_page:read"])), {
      canEditContent: false,
      canToggleSection: false,
      canPreviewSite: true,
    });
  });

  test("shows landing write actions for update users", () => {
    assert.deepEqual(
      getCmsLandingActionVisibility(
        checker(["cms_page:read", "cms_page:update"]),
      ),
      {
        canEditContent: true,
        canToggleSection: true,
        canPreviewSite: true,
      },
    );
  });

  test("hides CMS page create/edit/delete for read-only users", () => {
    assert.deepEqual(getCmsPageActionVisibility(checker(["cms_page:read"])), {
      canCreatePage: false,
      canEditPage: false,
      canDeletePage: false,
      canQuickView: true,
    });
  });
});
