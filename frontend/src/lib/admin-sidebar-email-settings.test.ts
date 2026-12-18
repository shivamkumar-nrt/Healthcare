import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Routes } from "@/config/routes";
import { canAccessPath } from "./route-permissions";

type SidebarModule = {
  id: string;
  tabs: { id: string; label: string; path: string }[];
};

const srcDir = fileURLToPath(new URL("../", import.meta.url));
const sidebar = JSON.parse(
  readFileSync(`${srcDir}data/sidebar.json`, "utf8"),
) as SidebarModule[];
const settingsTabs = sidebar.find((module) => module.id === "settings")?.tabs ?? [];

describe("Super Admin sidebar: Settings -> Email (SMTP)", () => {
  test("is listed right after Payment Gateway", () => {
    const ids = settingsTabs.map((tab) => tab.id);
    const emailIndex = ids.indexOf("email");
    assert.notEqual(emailIndex, -1, "settings tab 'email' is missing");
    assert.equal(ids[emailIndex - 1], "payment-gateway");

    const tab = settingsTabs[emailIndex];
    assert.equal(tab.label, "Email (SMTP)");
    assert.equal(tab.path, "settings/email");
    assert.equal(`/${tab.path}`, Routes.EmailSmtpSettings);
  });

  test("has a page in the admin app at that path", () => {
    assert.equal(
      existsSync(`${srcDir}app/(admin)/admin/(dashboard)/settings/email/page.tsx`),
      true,
    );
  });

  test("shows for an admin with setting permissions and hides without them", () => {
    // The shell filters tabs with canAccessPath(`/${tab.path}`, ...).
    assert.equal(canAccessPath("/settings/email", new Set(["admin:setting:read"])), true);
    assert.equal(canAccessPath("/settings/email", new Set(["admin:plan:read"])), false);
  });
});
