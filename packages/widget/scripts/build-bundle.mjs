import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";

const packageRoot = process.cwd();
const distDir = path.join(packageRoot, "dist");
const globalOutfile = path.join(distDir, "widget.global.js");
const esmOutfile = path.join(distDir, "widget.esm.js");

const MAX_GZIP_BYTES = 35 * 1024;

await build({
  entryPoints: [path.join(packageRoot, "src/browser.ts")],
  bundle: true,
  minify: true,
  sourcemap: false,
  platform: "browser",
  target: ["es2020"],
  format: "iife",
  globalName: "ResolveAIWidget",
  outfile: globalOutfile,
});

await build({
  entryPoints: [path.join(packageRoot, "src/index.ts")],
  bundle: true,
  minify: true,
  sourcemap: false,
  platform: "browser",
  target: ["es2020"],
  format: "esm",
  outfile: esmOutfile,
});

const globalBytes = readFileSync(globalOutfile);
const esmBytes = readFileSync(esmOutfile);
const globalGzipBytes = gzipSync(globalBytes).byteLength;
const esmGzipBytes = gzipSync(esmBytes).byteLength;

if (globalGzipBytes > MAX_GZIP_BYTES) {
  throw new Error(
    `Widget bundle exceeds ${MAX_GZIP_BYTES} gzipped bytes (${globalGzipBytes} bytes).`,
  );
}

const report = {
  generatedAt: new Date().toISOString(),
  bundles: {
    "widget.global.js": {
      rawBytes: globalBytes.byteLength,
      gzipBytes: globalGzipBytes,
    },
    "widget.esm.js": {
      rawBytes: esmBytes.byteLength,
      gzipBytes: esmGzipBytes,
    },
  },
};

writeFileSync(path.join(distDir, "bundle-report.json"), `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `[widget bundle] widget.global.js: ${globalBytes.byteLength} B raw / ${globalGzipBytes} B gzip`,
);
