import { clientApi } from "@/lib/client-api";

export interface MenuVisibilitySettings {
  /** Role id to the menu entries hidden from that role. */
  hiddenByRole: Record<string, string[]>;
}

export interface MyMenuVisibility {
  hiddenItems: string[];
}

/** A role in the Menu Visibility picker: id and name, no permissions. */
export interface MenuVisibilityRole {
  id: string;
  name: string;
}

export const menuVisibilityService = {
  getSettings: async (): Promise<MenuVisibilitySettings> => {
    return clientApi<MenuVisibilitySettings>("/settings/menu-visibility", {
      cache: "no-store",
    });
  },

  /** Needs the Menu Visibility read right, not the full Roles read. */
  getRoles: async (): Promise<MenuVisibilityRole[]> => {
    return clientApi<MenuVisibilityRole[]>("/settings/menu-visibility/roles", {
      cache: "no-store",
    });
  },

  getMine: async (): Promise<MyMenuVisibility> => {
    return clientApi<MyMenuVisibility>("/settings/menu-visibility/me", {
      cache: "no-store",
    });
  },

  updateRole: async (
    roleId: string,
    hiddenItems: string[],
  ): Promise<MenuVisibilitySettings> => {
    return clientApi<MenuVisibilitySettings>(
      `/settings/menu-visibility/roles/${encodeURIComponent(roleId)}`,
      {
        method: "PUT",
        body: JSON.stringify({ hiddenItems }),
      },
    );
  },
};
