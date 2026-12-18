import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

const proxyScript = fs.readFileSync(
  fileURLToPath(new URL("./dev-https-proxy.mjs", import.meta.url)),
  "utf8",
);

test("dev HTTPS proxy handles plain HTTP requests on the HTTPS port with one warning", () => {
  assert.match(proxyScript, /ERR_SSL_HTTP_REQUEST/);
  assert.match(proxyScript, /ERR_SSL_PACKET_LENGTH_TOO_LONG/);
  assert.match(proxyScript, /ERR_HTTP_REQUEST_TIMEOUT/);
  assert.match(proxyScript, /reason === "http request"/);
  assert.match(proxyScript, /Received non-HTTPS traffic on HTTPS port/);
  assert.match(proxyScript, /Received plain HTTP on HTTPS port/);
  assert.match(proxyScript, /hasWarnedAboutHttpOnHttpsPort/);
  assert.match(
    proxyScript,
    /Open \$\{urls\[0\]\} instead of http:\/\/\$\{host\}:\$\{port\}/,
  );
  assert.match(proxyScript, /HTTP\/1\.1 308 Permanent Redirect/);
  assert.match(proxyScript, /Location: \$\{location\}/);
  assert.match(proxyScript, /extractHttpRequestTarget/);
  assert.match(proxyScript, /extractHttpRequestHost/);
  assert.match(proxyScript, /startsWith\("host:"\)/);
  assert.match(proxyScript, /https:\/\/\$\{extractHttpRequestHost\(error\)\}/);
  assert.match(proxyScript, /from "node:net"/);
  // The proxy still has to consult the routing helper; which paths that
  // helper claims is asserted against the helper itself in
  // dev-https-proxy-config.test.mjs, where it can be checked by calling it
  // rather than by grepping this file's source.
  assert.match(proxyScript, /isBackendWebSocketPath/);
  assert.match(proxyScript, /net\.createServer/);
  assert.match(proxyScript, /socket\.pause\(\)/);
  assert.match(proxyScript, /forwardToTlsServer/);
  assert.match(proxyScript, /net\.connect\(tlsForwardPort, "127\.0\.0\.1"/);
  assert.match(proxyScript, /socket\.resume\(\)/);
  assert.match(
    proxyScript,
    /redirectHttpToHttps\(\{ rawPacket: chunk \}, socket\)/,
  );
  assert.match(proxyScript, /httpsServer\.listen\(0, "127\.0\.0\.1"/);
});
