import fs from "node:fs";
import path from "node:path";
import https from "node:https";
import net from "node:net";
import httpProxy from "http-proxy";
import { fileURLToPath } from "node:url";

import {
  isBackendWebSocketPath,
  resolveDevHttpsConfig,
} from "./dev-https-proxy-config.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDir = path.resolve(__dirname, "..");

const {
  bindHost,
  certFile,
  frontendTarget,
  host,
  keyFile,
  mkcertCommand,
  port,
  urls,
} = resolveDevHttpsConfig(process.env, frontendDir);
const backendTarget =
  process.env.BACKEND_INTERNAL_URL || "http://localhost:3010";

function fail(message) {
  console.error(`[dev-https-proxy] ${message}`);
  process.exit(1);
}

if (!fs.existsSync(certFile) || !fs.existsSync(keyFile)) {
  fail(
    [
      "Missing local HTTPS certificate files.",
      `Expected cert: ${certFile}`,
      `Expected key: ${keyFile}`,
      "Generate them with mkcert, for example:",
      mkcertCommand,
    ].join("\n"),
  );
}

const frontendProxy = httpProxy.createProxyServer({
  target: frontendTarget,
  changeOrigin: false,
  ws: true,
  xfwd: true,
});
const backendProxy = httpProxy.createProxyServer({
  target: backendTarget,
  changeOrigin: false,
  ws: true,
  xfwd: true,
});

function handleProxyError(error, _req, socketOrResponse) {
  const body = "Local HTTPS proxy error";

  if (typeof socketOrResponse.writeHead === "function") {
    socketOrResponse.writeHead(502, { "content-type": "text/plain" });
    socketOrResponse.end(body);
    return;
  }

  socketOrResponse.end(`HTTP/1.1 502 Bad Gateway\r\n\r\n${body}`);
}

frontendProxy.on("error", handleProxyError);
backendProxy.on("error", handleProxyError);

const tlsOptions = {
  cert: fs.readFileSync(certFile),
  key: fs.readFileSync(keyFile),
};

const httpsServer = https.createServer(tlsOptions, (req, res) => {
  if (isBackendWebSocketPath(req.url)) {
    backendProxy.web(req, res);
    return;
  }

  frontendProxy.web(req, res);
});

function swallowSocketReset(error) {
  if (!error || error.code === "ECONNRESET") {
    return;
  }

  console.error("[dev-https-proxy] socket error", error);
}

let hasWarnedAboutHttpOnHttpsPort = false;

function isHttpRequestOnHttpsPort(error) {
  return (
    error?.code === "ERR_SSL_HTTP_REQUEST" ||
    error?.code === "ERR_SSL_PACKET_LENGTH_TOO_LONG" ||
    error?.reason === "http request" ||
    error?.reason === "packet length too long"
  );
}

function isIgnorableClientError(error) {
  return (
    !error ||
    error.code === "ECONNRESET" ||
    error.code === "ERR_HTTP_REQUEST_TIMEOUT"
  );
}

function extractHttpRequestTarget(error) {
  const requestText = error?.rawPacket?.toString("latin1") ?? "";
  const requestLine = requestText.split("\r\n")[0] ?? "";
  const match = requestLine.match(/^[A-Z]+\s+(\S+)\s+HTTP\/\d(?:\.\d)?$/);
  const target = match?.[1] ?? "/";

  if (!target.startsWith("/")) {
    return "/";
  }

  return target;
}

function extractHttpRequestHost(error) {
  const requestText = error?.rawPacket?.toString("latin1") ?? "";
  const hostLine =
    requestText
      .split("\r\n")
      .find((line) => line.toLowerCase().startsWith("host:")) ?? "";
  const requestedHost = hostLine.slice("host:".length).trim();

  return requestedHost || `${host}:${port}`;
}

function redirectHttpToHttps(error, socket) {
  if (socket.destroyed || !socket.writable) {
    return;
  }

  const location = `https://${extractHttpRequestHost(error)}${extractHttpRequestTarget(error)}`;

  socket.end(
    [
      "HTTP/1.1 308 Permanent Redirect",
      `Location: ${location}`,
      "Connection: close",
      "Content-Length: 0",
      "",
      "",
    ].join("\r\n"),
  );
}

function isTlsHandshake(chunk) {
  return chunk[0] === 0x16;
}

let tlsForwardPort;

function forwardToTlsServer(firstChunk, socket) {
  socket.pause();

  const upstream = net.connect(tlsForwardPort, "127.0.0.1", () => {
    upstream.write(firstChunk);
    socket.pipe(upstream);
    upstream.pipe(socket);
    socket.resume();
  });

  upstream.on("error", (error) => {
    swallowSocketReset(error);
    socket.destroy();
  });

  socket.on("close", () => {
    upstream.destroy();
  });
}

const tcpServer = net.createServer((socket) => {
  socket.on("error", swallowSocketReset);

  socket.once("data", (chunk) => {
    if (isTlsHandshake(chunk)) {
      forwardToTlsServer(chunk, socket);
      return;
    }

    if (!hasWarnedAboutHttpOnHttpsPort) {
      hasWarnedAboutHttpOnHttpsPort = true;
      console.warn(
        `[dev-https-proxy] Received plain HTTP on HTTPS port ${port}. Redirecting to ${urls[0]}.`,
      );
    }

    redirectHttpToHttps({ rawPacket: chunk }, socket);
  });
});

function handleTlsClientError(label, error, socket) {
  if (isIgnorableClientError(error)) {
    socket.destroy();
    socket.on("error", swallowSocketReset);
    return;
  }

  if (isHttpRequestOnHttpsPort(error)) {
    if (!hasWarnedAboutHttpOnHttpsPort) {
      hasWarnedAboutHttpOnHttpsPort = true;
      console.warn(
        `[dev-https-proxy] Received non-HTTPS traffic on HTTPS port ${port}. Open ${urls[0]} instead of http://${host}:${port}.`,
      );
    }
    socket.destroy();
    socket.on("error", swallowSocketReset);
    return;
  }

  console.error(`[dev-https-proxy] ${label}`, error);

  socket.on("error", swallowSocketReset);
}

httpsServer.on("tlsClientError", (error, socket) => {
  handleTlsClientError("tls client error", error, socket);
});

httpsServer.on("clientError", (error, socket) => {
  handleTlsClientError("client error", error, socket);
});

httpsServer.on("upgrade", (req, socket, head) => {
  socket.on("error", swallowSocketReset);
  if (isBackendWebSocketPath(req.url)) {
    backendProxy.ws(req, socket, head);
    return;
  }

  frontendProxy.ws(req, socket, head);
});

httpsServer.listen(0, "127.0.0.1", () => {
  tlsForwardPort = httpsServer.address().port;

  tcpServer.listen(port, bindHost, () => {
    console.log(
      `[dev-https-proxy] HTTPS ready for ${urls.join(", ")} (primary host: ${host}, bound to ${bindHost}) -> ${frontendTarget}`,
    );
  });
});
