export interface RoleEditorRouteMode {
  mode: "create" | "edit";
  roleId?: string;
}

export const createRoleEditorRouteMode = (): RoleEditorRouteMode => ({
  mode: "create",
});

export const editRoleEditorRouteMode = (
  roleId: string,
): RoleEditorRouteMode => ({
  mode: "edit",
  roleId,
});
