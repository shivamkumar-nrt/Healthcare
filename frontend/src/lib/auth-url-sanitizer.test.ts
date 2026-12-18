import assert from "node:assert/strict";
import test from "node:test";

import { stripLoginCredentialQueryParams } from "./auth-url-sanitizer.ts";

test("strips credentials from login URL query params", () => {
  const { changed, url } = stripLoginCredentialQueryParams(
    new URL(
      "https://test.localtest.me:3443/login?email=user%40test.local&password=Password%401234&next=%2Fdashboard",
    ),
  );

  assert.equal(changed, true);
  assert.equal(url.searchParams.has("email"), false);
  assert.equal(url.searchParams.has("password"), false);
  assert.equal(url.searchParams.get("next"), "/dashboard");
  assert.equal(url.toString(), "https://test.localtest.me:3443/login?next=%2Fdashboard");
});

test("leaves clean login URLs unchanged", () => {
  const inputUrl = new URL("https://test.localtest.me:3443/login?next=%2Fdashboard");
  const { changed, url } = stripLoginCredentialQueryParams(inputUrl);

  assert.equal(changed, false);
  assert.equal(url.toString(), inputUrl.toString());
});
