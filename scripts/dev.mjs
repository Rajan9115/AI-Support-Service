import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const npmCmd = "npm";
const useShell = process.platform === "win32";
const useColor = Boolean(process.stdout.isTTY);

function ensureWorkspaceBuilds(rootDir) {
  const requiredOutputs = [
    {
      workspace: "@resolveai/shared",
      artifact: path.join(rootDir, "packages", "shared", "dist", "env.js"),
    },
    {
      workspace: "@resolveai/sdk",
      artifact: path.join(rootDir, "packages", "sdk", "dist", "index.js"),
    },
  ];

  for (const entry of requiredOutputs) {
    if (!existsSync(entry.artifact)) {
      console.log(`[dev] Building ${entry.workspace} (missing dist artifact)...`);
      const res = spawnSync(npmCmd, ["run", "build", "--workspace", entry.workspace], {
        cwd: rootDir,
        stdio: "inherit",
        shell: useShell,
      });
      if (res.status !== 0) {
        process.exit(res.status ?? 1);
      }
    }
  }
}

async function loadSharedDotEnvParser(rootDir) {
  const envModuleUrl = pathToFileURL(
    path.join(rootDir, "packages", "shared", "dist", "env.js"),
  ).href;
  const { parseDotEnv } = await import(envModuleUrl);
  return parseDotEnv;
}

function buildDevEnv({ rootDir, baseEnv = process.env, parseDotEnv }) {
  const resolvedEnv = { ...baseEnv };
  const dotEnvPath = path.join(rootDir, ".env");
  const loadedFiles = [];

  if (existsSync(dotEnvPath)) {
    const parsed = parseDotEnv(readFileSync(dotEnvPath, "utf8"));
    for (const [key, value] of Object.entries(parsed)) {
      if (resolvedEnv[key] === undefined) {
        resolvedEnv[key] = value;
      }
    }
    loadedFiles.push(dotEnvPath);
  }

  return { resolvedEnv, loadedFiles };
}

function buildServiceEnv(specName, baseResolvedEnv) {
  const apiPort = baseResolvedEnv.PORT || "4000";
  if (specName !== "web") {
    return { ...baseResolvedEnv };
  }
  const webPort = baseResolvedEnv.DASHBOARD_PORT || (apiPort === "3000" ? "3001" : "3000");
  return {
    ...baseResolvedEnv,
    PORT: webPort,
  };
}

function getServiceSpecs({ includeWorker }) {
  const specs = [
    {
      name: "api",
      color: "\x1b[36m",
      args: ["run", "dev", "--workspace=@resolveai/api"],
    },
  ];

  if (includeWorker) {
    specs.push({
      name: "worker",
      color: "\x1b[33m",
      args: ["run", "worker", "--workspace=@resolveai/api"],
    });
  }

  specs.push({
    name: "web",
    color: "\x1b[32m",
    args: ["run", "dev", "--workspace=@resolveai/dashboard"],
  });

  return specs;
}

function pipePrefixedOutput(stream, label, writeFn) {
  if (!stream) return;
  let remainder = "";
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => {
    const combined = remainder + chunk;
    const lines = combined.split(/\r?\n/);
    remainder = lines.pop() ?? "";
    for (const line of lines) {
      writeFn(`${label} ${line}\n`);
    }
  });
  stream.on("end", () => {
    if (remainder.length > 0) {
      writeFn(`${label} ${remainder}\n`);
    }
  });
}

function terminateChildTree(child, signal) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
      stdio: "ignore",
      shell: false,
    });
    return;
  }
  child.kill(signal);
}

function runSelfTest(parseDotEnv) {
  const tempRoot = mkdtempSync(path.join(tmpdir(), "resolveai-dev-runner-"));
  try {
    writeFileSync(
      path.join(tempRoot, ".env"),
      "MONGODB_URI=mongodb://atlas.example/resolveai\nPORT=4000\nGEMINI_API_KEY=test-key\n",
      "utf8",
    );

    const { resolvedEnv, loadedFiles } = buildDevEnv({
      rootDir: tempRoot,
      baseEnv: { PORT: "4500" },
      parseDotEnv,
    });

    assert.equal(loadedFiles.length, 1);
    assert.equal(resolvedEnv.PORT, "4500", "Existing shell env must override .env");
    assert.equal(resolvedEnv.MONGODB_URI, "mongodb://atlas.example/resolveai");
    assert.equal(resolvedEnv.GEMINI_API_KEY, "test-key");

    const allSpecs = getServiceSpecs({ includeWorker: true });
    assert.deepEqual(
      allSpecs.map((s) => s.name),
      ["api", "worker", "web"],
    );
    const noWorkerSpecs = getServiceSpecs({ includeWorker: false });
    assert.deepEqual(
      noWorkerSpecs.map((s) => s.name),
      ["api", "web"],
    );

    const apiEnv = buildServiceEnv("api", resolvedEnv);
    const webEnv = buildServiceEnv("web", { ...resolvedEnv, PORT: "4000" });
    assert.equal(apiEnv.PORT, "4500");
    assert.equal(webEnv.PORT, "3000", "Web server must not inherit API PORT=4000");

    console.log(
      "[dev-runner] Self-test passed (dotEnv precedence + api/worker/web orchestration).",
    );
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

async function main() {
  ensureWorkspaceBuilds(repoRoot);
  const parseDotEnv = await loadSharedDotEnvParser(repoRoot);

  if (process.argv.includes("--self-test")) {
    runSelfTest(parseDotEnv);
    return;
  }

  const includeWorker = !process.argv.includes("--no-worker");
  const { resolvedEnv, loadedFiles } = buildDevEnv({ rootDir: repoRoot, parseDotEnv });
  const specs = getServiceSpecs({ includeWorker });

  console.log(
    `[dev] Starting ${specs.map((s) => s.name).join(", ")} (${loadedFiles.length > 0 ? "loaded .env" : "no .env found; using shell env"})`,
  );

  let shuttingDown = false;
  let exitCode = 0;
  const children = [];

  const shutdownAll = (signal, code = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    exitCode = code;
    for (const { child } of children) {
      terminateChildTree(child, signal);
    }
    const forceTimer = setTimeout(() => {
      process.exit(exitCode);
    }, 3000);
    forceTimer.unref();
  };

  for (const spec of specs) {
    const label = useColor ? `${spec.color}[${spec.name}]\x1b[0m` : `[${spec.name}]`;
    const child = spawn(npmCmd, spec.args, {
      cwd: repoRoot,
      env: buildServiceEnv(spec.name, resolvedEnv),
      stdio: ["ignore", "pipe", "pipe"],
      shell: useShell,
    });
    children.push({ name: spec.name, child });

    pipePrefixedOutput(child.stdout, label, (text) => process.stdout.write(text));
    pipePrefixedOutput(child.stderr, label, (text) => process.stderr.write(text));

    child.on("exit", (code, signal) => {
      if (!shuttingDown) {
        const failed = code !== 0;
        console.error(
          `[dev] ${spec.name} exited unexpectedly (code=${code ?? "null"}, signal=${signal ?? "none"})`,
        );
        shutdownAll("SIGTERM", failed ? (code ?? 1) : 1);
        return;
      }

      const allExited = children.every(
        (entry) => entry.child.exitCode !== null || entry.child.signalCode !== null,
      );
      if (allExited) {
        process.exit(exitCode);
      }
    });
  }

  process.on("SIGINT", () => shutdownAll("SIGINT", 0));
  process.on("SIGTERM", () => shutdownAll("SIGTERM", 0));
}

main().catch((err) => {
  console.error("[dev] Failed to start development services:", err);
  process.exit(1);
});
