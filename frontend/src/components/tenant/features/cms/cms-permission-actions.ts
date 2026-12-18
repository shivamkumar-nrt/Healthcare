export type CmsPermissionChecker = (
  feature: string,
  action?: string | string[],
) => boolean;

export type CmsLandingActionVisibility = {
  canEditContent: boolean;
  canToggleSection: boolean;
  canPreviewSite: boolean;
};

export type CmsPageActionVisibility = {
  canCreatePage: boolean;
  canEditPage: boolean;
  canDeletePage: boolean;
  canQuickView: boolean;
};

export function getCmsLandingActionVisibility(
  can: CmsPermissionChecker,
): CmsLandingActionVisibility {
  const canUpdateCms = can("cms_page", ["update", "edit"]);

  return {
    canEditContent: canUpdateCms,
    canToggleSection: canUpdateCms,
    canPreviewSite: can("cms_page", "read"),
  };
}

export function getCmsPageActionVisibility(
  can: CmsPermissionChecker,
): CmsPageActionVisibility {
  return {
    canCreatePage: can("cms_page", "create"),
    canEditPage: can("cms_page", ["update", "edit"]),
    canDeletePage: can("cms_page", "delete"),
    canQuickView: can("cms_page", "read"),
  };
}
