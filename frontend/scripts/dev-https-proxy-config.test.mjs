import assert from "node:assert/strict";
import test from "node:test";

import {
  buildMkcertHosts,
  isBackendWebSocketPath,
  parseDevHttpsHosts,
  resolveDevHttpsConfig,
} from "./dev-https-proxy-config.mjs";

test("parseDevHttpsHosts accepts comma or whitespace separated hosts and removes duplicates", () => {
  const hosts = parseDevHttpsHosts(
    "apollo.localtest.me, gojo.localtest.me apollo.localtest.me",
  );

  assert.deepEqual(hosts, ["apollo.localtest.me", "gojo.localtest.me"]);
});

test("buildMkcertHosts appends local loopback names once", () => {
  const hosts = buildMkcertHosts(["apollo.localtest.me", "localhost"]);

  assert.deepEqual(hosts, [
    "apollo.localtest.me",
    "localhost",
    "127.0.0.1",
    "::1",
  ]);
});

test("resolveDevHttpsConfig uses the first configured host as the primary certificate name", () => {
  const config = resolveDevHttpsConfig(
    {
      DEV_HTTPS_HOSTS: "apollo.localtest.me,gojo.localtest.me",
      DEV_HTTPS_PORT: "4555",
    },
    "D:\\frontend",
  );

  assert.equal(config.host, "apollo.localtest.me");
  assert.deepEqual(config.hosts, [
    "apollo.localtest.me",
    "gojo.localtest.me",
  ]);
  assert.equal(config.certFile, "D:\\frontend\\certs\\apollo.localtest.me.pem");
  assert.equal(
    config.keyFile,
    "D:\\frontend\\certs\\apollo.localtest.me-key.pem",
  );
  assert.deepEqual(config.urls, [
    "https://apollo.localtest.me:4555",
    "https://gojo.localtest.me:4555",
  ]);
  assert.match(
    config.mkcertCommand,
    /"apollo\.localtest\.me" "gojo\.localtest\.me" "localhost" "127\.0\.0\.1" "::1"/,
  );
});

test("resolveDevHttpsConfig keeps DEV_HTTPS_HOST as the primary URL when host list includes wildcards", () => {
  const config = resolveDevHttpsConfig(
    {
      DEV_HTTPS_HOST: "test.localtest.me",
      DEV_HTTPS_HOSTS: "*.localtest.me localtest.me localhost",
      DEV_HTTPS_PORT: "3443",
      DEV_HTTPS_CERT_FILE: "D:\\frontend\\certs\\localtest.me.pem",
      DEV_HTTPS_KEY_FILE: "D:\\frontend\\certs\\localtest.me-key.pem",
    },
    "D:\\frontend",
  );

  assert.equal(config.host, "test.localtest.me");
  assert.deepEqual(config.hosts, [
    "test.localtest.me",
    "*.localtest.me",
    "localtest.me",
    "localhost",
  ]);
  assert.equal(config.urls[0], "https://test.localtest.me:3443");
  assert.equal(config.certFile, "D:\\frontend\\certs\\localtest.me.pem");
  assert.equal(config.keyFile, "D:\\frontend\\certs\\localtest.me-key.pem");
});

/**
 * Which upgrades belong to the API.
 *
 * A path missing here does not fail loudly - the socket reaches Next, gets
 * dropped, and the page reconnects for ever - so the list is worth asserting
 * rather than eyeballing.
 */
test("isBackendWebSocketPath routes every API socket to the backend", () => {
  assert.equal(isBackendWebSocketPath("/ws/live-chat"), true);
  assert.equal(isBackendWebSocketPath("/ws/support-tickets"), true);
  assert.equal(isBackendWebSocketPath("/ws/pharmacy-queue"), true);
});

test("isBackendWebSocketPath ignores a query string when routing", () => {
  assert.equal(isBackendWebSocketPath("/ws/pharmacy-queue?branchId=1"), true);
  assert.equal(isBackendWebSocketPath("/ws/live-chat/room-7"), true);
});

test("isBackendWebSocketPath leaves everything else with the frontend", () => {
  // Next's own HMR socket must keep reaching the dev server.
  assert.equal(isBackendWebSocketPath("/_next/webpack-hmr"), false);
  assert.equal(isBackendWebSocketPath("/ws"), false);
  assert.equal(isBackendWebSocketPath("/ws/pharmacy-queue-other"), false);
  assert.equal(isBackendWebSocketPath(undefined), false);
  assert.equal(isBackendWebSocketPath(""), false);
});
