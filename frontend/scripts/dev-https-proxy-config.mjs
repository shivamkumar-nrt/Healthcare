import path from "node:path";

const DEFAULT_HOST = "test.localtest.me";
const DEFAULT_BIND_HOST = "0.0.0.0";
const DEFAULT_PORT = 3443;
const DEFAULT_FRONTEND_TARGET = "http://127.0.0.1:3000";
const LOCAL_CERT_HOSTS = ["localhost", "127.0.0.1", "::1"];

/**
 * WebSocket routes that belong to the API, not to Next.
 *
 * Everything else upgrading on this port is a Next dev-server socket (HMR), so
 * the default has to stay "send it to the frontend". A backend socket left off
 * this list does not fail loudly: the upgrade reaches Next, Next does not know
 * the path, and the browser simply reconnects for ever - which is how
 * /ws/pharmacy-queue sat dead while the counter quietly fell back to polling.
 */
const BACKEND_WEBSOCKET_PATHS = [
  "/ws/live-chat",
  "/ws/support-tickets",
  "/ws/pharmacy-queue",
];

export function isBackendWebSocketPath(url) {
  if (typeof url !== "string" || !url) {
    return false;
  }

  // Compare the path alone; a query string or fragment must not decide routing.
  const pathname = url.split(/[?#]/)[0];

  return BACKEND_WEBSOCKET_PATHS.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`),
  );
}

export function parseDevHttpsHosts(hostsValue, fallbackHost = DEFAULT_HOST) {
  const rawHosts =
    typeof hostsValue === "string" && hostsValue.trim().length > 0
      ? hostsValue
      : fallbackHost;

  const hosts = rawHosts
    .split(/[,\s]+/)
    .map((host) => host.trim())
    .filter(Boolean);

  return Array.from(new Set(hosts));
}

export function buildMkcertHosts(hosts) {
  return Array.from(new Set([...hosts, ...LOCAL_CERT_HOSTS]));
}

export function formatHttpsUrls(hosts, port) {
  return hosts.map((host) => `https://${host}:${port}`);
}

export function formatMkcertCommand(certFile, keyFile, hosts) {
  const formattedHosts = buildMkcertHosts(hosts)
    .map((host) => `"${host}"`)
    .join(" ");

  return `mkcert -install\nmkcert -cert-file "${certFile}" -key-file "${keyFile}" ${formattedHosts}`;
}

function joinCertPath(frontendDir, ...parts) {
  return /^[A-Za-z]:[\\/]/.test(frontendDir)
    ? path.win32.join(frontendDir, ...parts)
    : path.join(frontendDir, ...parts);
}

export function resolveDevHttpsConfig(env, frontendDir) {
  const configuredHosts = parseDevHttpsHosts(env.DEV_HTTPS_HOSTS, env.DEV_HTTPS_HOST);
  const preferredHost =
    typeof env.DEV_HTTPS_HOST === "string" && env.DEV_HTTPS_HOST.trim().length > 0
      ? env.DEV_HTTPS_HOST.trim()
      : configuredHosts[0];
  const hosts = Array.from(new Set([preferredHost, ...configuredHosts]));
  const primaryHost = hosts[0];
  const bindHost = env.DEV_HTTPS_BIND_HOST || DEFAULT_BIND_HOST;
  const port = Number(env.DEV_HTTPS_PORT || DEFAULT_PORT);
  const frontendTarget = env.DEV_FRONTEND_TARGET || DEFAULT_FRONTEND_TARGET;
  const certFile =
    env.DEV_HTTPS_CERT_FILE ||
    joinCertPath(frontendDir, "certs", `${primaryHost}.pem`);
  const keyFile =
    env.DEV_HTTPS_KEY_FILE ||
    joinCertPath(frontendDir, "certs", `${primaryHost}-key.pem`);

  return {
    bindHost,
    certFile,
    frontendTarget,
    host: primaryHost,
    hosts,
    keyFile,
    mkcertCommand: formatMkcertCommand(certFile, keyFile, hosts),
    port,
    urls: formatHttpsUrls(hosts, port),
  };
}
