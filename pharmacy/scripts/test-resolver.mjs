// Module resolution for `node --test`.
//
// Lifted from `frontend/scripts/test-resolver.mjs` rather than reinvented, so
// a test written in one app runs unchanged in the other: it maps the `@/`
// alias to `src/` and retries extensionless specifiers with the extensions the
// bundler already accepts. It changes nothing about how Next builds the app.

import { registerHooks } from "node:module";
import { statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const SRC_DIR = fileURLToPath(new URL("../src/", import.meta.url));

// Mirrors the resolution order a bundler uses for these files.
const EXTENSIONS = [".ts", ".tsx", ".mts", ".js", ".mjs", ".jsx"];
const INDEXES = EXTENSIONS.map((ext) => `/index${ext}`);

function isFile(filePath) {
  try {
    return statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/** The first candidate that exists on disk, as a file URL, or null. */
function findOnDisk(baseUrl) {
  const basePath = fileURLToPath(baseUrl);

  if (isFile(basePath)) {
    return baseUrl.href;
  }

  for (const suffix of [...EXTENSIONS, ...INDEXES]) {
    const candidate = `${basePath}${suffix}`;
    if (isFile(candidate)) {
      return pathToFileURL(candidate).href;
    }
  }

  return null;
}

function isPathLike(specifier) {
  return (
    specifier.startsWith("file:") ||
    specifier.startsWith("./") ||
    specifier.startsWith("../") ||
    specifier.startsWith("/")
  );
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    let target = specifier;

    // `@/x` is the tsconfig path alias for `src/x`.
    if (target.startsWith("@/")) {
      target = pathToFileURL(path.join(SRC_DIR, target.slice(2))).href;
    }

    // Default resolution first, always. These hooks also see CommonJS requires,
    // and rewriting one that already works breaks it — `react` requiring
    // `./cjs/react.development.js` resolves fine on its own but cannot be
    // handed back as a file: URL. So only specifiers that genuinely fail are
    // retried below.
    try {
      return nextResolve(target, context);
    } catch (error) {
      if (!isPathLike(target) || !context.parentURL) {
        throw error;
      }

      const found = findOnDisk(new URL(target, context.parentURL));
      if (!found) {
        throw error;
      }

      // Hand the concrete file back through the chain so Node still decides
      // the module format (it strips types from .ts natively).
      return nextResolve(found, context);
    }
  },
});
