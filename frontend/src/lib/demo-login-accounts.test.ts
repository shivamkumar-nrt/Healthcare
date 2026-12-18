import assert from "node:assert/strict";
import test from "node:test";

import {
  parseDemoLoginAccounts,
  parseDemoLoginTenants,
  resolveDemoLoginAccounts,
  resolveHostTenantSlug,
} from "./demo-login-accounts.ts";

// Stand-ins, not the real demo logins: those belong in the deployment's env,
// and a credential committed to a test fixture is still a credential in git.
const ACCOUNTS =
  "Admin:admin@example.test:pw-admin," +
  "Doctor:doctor@example.test:pw-doctor," +
  "Pharmacist:pharmacist@example.test:pw-pharmacist," +
  "Reception:reception@example.test:pw-reception";

test("offers every configured account on an allowlisted tenant host", () => {
  const accounts = resolveDemoLoginAccounts(
    "xml.siliconbricks.in",
    "xml",
    ACCOUNTS,
  );

  assert.deepEqual(
    accounts.map((account) => account.label),
    ["Admin", "Doctor", "Pharmacist", "Reception"],
  );
  assert.deepEqual(accounts[0], {
    label: "Admin",
    email: "admin@example.test",
    password: "pw-admin",
  });
});

// The whole point of the gate: one build serves every clinic, so a tenant that
// was never named must never see another clinic's sign-in credentials.
test("offers nothing on a tenant host that is not allowlisted", () => {
  assert.deepEqual(
    resolveDemoLoginAccounts("twacha.siliconbricks.in", "xml", ACCOUNTS),
    [],
  );
});

test("offers nothing when no allowlist is configured", () => {
  assert.deepEqual(
    resolveDemoLoginAccounts("xml.siliconbricks.in", undefined, ACCOUNTS),
    [],
  );
  assert.deepEqual(resolveDemoLoginAccounts("xml.siliconbricks.in", "", ACCOUNTS), []);
  assert.deepEqual(
    resolveDemoLoginAccounts("xml.siliconbricks.in", "  ,  ", ACCOUNTS),
    [],
  );
});

// A build that configures no accounts ships none, which is what keeps the
// credentials out of the JS bundle rather than merely off the screen.
test("offers nothing when no accounts are configured", () => {
  assert.deepEqual(resolveDemoLoginAccounts("xml.siliconbricks.in", "xml", undefined), []);
  assert.deepEqual(resolveDemoLoginAccounts("xml.siliconbricks.in", "xml", ""), []);
});

test("offers nothing on the admin console or the patient portal", () => {
  assert.deepEqual(
    resolveDemoLoginAccounts("admin.siliconbricks.in", "xml,admin", ACCOUNTS),
    [],
  );
  assert.deepEqual(
    resolveDemoLoginAccounts("patient.siliconbricks.in", "xml,patient", ACCOUNTS),
    [],
  );
});

test("reads the tenant from the host, ignoring case and port", () => {
  assert.equal(resolveHostTenantSlug("XML.localtest.me:3443"), "xml");
  assert.equal(resolveHostTenantSlug("xml.siliconbricks.in"), "xml");
});

test("treats a host with no tenant label as no tenant", () => {
  assert.equal(resolveHostTenantSlug("localhost"), undefined);
  assert.equal(resolveHostTenantSlug(""), undefined);
  assert.equal(resolveHostTenantSlug(undefined), undefined);
  assert.equal(resolveHostTenantSlug("www.siliconbricks.in"), undefined);
});

test("accepts a comma-separated allowlist of several tenants", () => {
  assert.deepEqual(parseDemoLoginTenants(" xml , Demo ,, "), ["xml", "demo"]);
  assert.equal(
    resolveDemoLoginAccounts("demo.localtest.me", "xml,demo", ACCOUNTS).length,
    4,
  );
});

// A password may legitimately contain a colon; losing its tail would hand over a
// credential that silently fails to sign in.
test("keeps a password that contains a colon intact", () => {
  assert.deepEqual(parseDemoLoginAccounts("Admin:a@b.in:Pass:word@1"), [
    { label: "Admin", email: "a@b.in", password: "Pass:word@1" },
  ]);
});

test("drops malformed entries rather than offering a broken chip", () => {
  assert.deepEqual(parseDemoLoginAccounts("Admin,Doctor:only-an-email"), []);
  assert.deepEqual(parseDemoLoginAccounts("Admin:a@b.in:"), []);
  assert.deepEqual(parseDemoLoginAccounts(":a@b.in:secret"), []);
});
