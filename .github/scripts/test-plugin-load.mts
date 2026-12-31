import { execFileSync, execSync, spawn } from "node:child_process";
import { closeSync, openSync } from "node:fs";
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

type Mode = "normal" | "dev";

const coreUrl = "https://github.com/asphyxia-core/core/releases/latest/download/asphyxia-core-win-x64.zip";
const host = "127.0.0.1";
const port = 18083;

async function installCore(directory: string) {
  const response = await fetch(coreUrl, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) {
    throw new Error(`Could not download the latest CORE: HTTP ${response.status}`);
  }

  const archivePath = join(directory, "core.zip");
  await writeFile(archivePath, Buffer.from(await response.arrayBuffer()));
  execFileSync("tar.exe", ["-xf", archivePath, "-C", directory], { stdio: "inherit" });
}

async function installPluginTypes(plugins: string) {
  // use the release's npm dependency ranges instead of selecting independent versions
  execSync("npm install --ignore-scripts --no-audit --no-fund", { cwd: plugins, stdio: "inherit" });

  // CORE's explicit type list can exclude Node globals such as Buffer
  const configPath = join(plugins, "tsconfig.json");
  const config: { compilerOptions: { types?: string[] } } = JSON.parse(await readFile(configPath, "utf8"));
  const types = config.compilerOptions.types ?? [];
  if (!types.includes("node")) {
    config.compilerOptions.types = [...types, "node"];
    await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`);
  }
}

async function checkPlugins(names: string[], mode: Mode) {
  const failures = [];
  for (const name of names) {
    // check if the plugin is registered by querying CORE's plugin endpoint
    const response = await fetch(`http://${host}:${port}/plugin/${name}`, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(10_000),
    });
    await response.body?.cancel();

    if (response.status === 200) {
      console.log(`Loaded: ${name}`);
    } else {
      const failure = `${name} (HTTP ${response.status})`;
      console.log(`::warning::Plugin failed to load in ${mode} mode: ${failure}`);
      failures.push(failure);
    }
  }

  if (failures.length > 0) {
    throw new Error(`Plugins failed to load: ${failures.join(", ")}`);
  }
}

async function testCore(directory: string, names: string[], mode: Mode) {
  const args = ["--bind", host, "--port", String(port)];
  if (mode === "dev") {
    args.push("--dev");
  }

  // capture both output streams so startup and compiler errors appear together
  const logPath = join(directory, "core.log");
  const log = openSync(logPath, "w");
  const core = spawn(join(directory, "asphyxia-core-x64.exe"), args, {
    cwd: directory,
    stdio: ["ignore", log, log],
  });
  closeSync(log);

  let startupError: Error | undefined;
  core.on("error", (error) => {
    startupError = error;
  });
  const stopped = new Promise<void>((done) => core.once("close", () => done()));

  try {
    // CORE announces startup after registering plugins
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      if (startupError) {
        throw startupError;
      }
      if (core.exitCode !== null || core.signalCode !== null) {
        throw new Error(`CORE exited before startup (${core.exitCode ?? core.signalCode}).`);
      }
      if ((await readFile(logPath, "utf8")).includes("Server Started")) {
        await checkPlugins(names, mode);
        return;
      }
      await sleep(500);
    }
    throw new Error("CORE did not start within 90 seconds.");
  } finally {
    core.kill();
    await stopped;
    console.log(await readFile(logPath, "utf8"));
  }
}

async function main(mode: Mode) {
  const repository = resolve(import.meta.dirname, "../..");
  const entries = await readdir(repository, { withFileTypes: true });
  const names = entries
    .filter((entry) => entry.isDirectory() && entry.name.endsWith("@asphyxia"))
    .map((entry) => entry.name)
    .sort();
  if (names.length === 0) {
    throw new Error("No @asphyxia plugin directories found.");
  }

  // keep generated config and databases out of the checkout and live install
  const directory = await mkdtemp(join(tmpdir(), "asphyxia-ci-"));
  try {
    await installCore(directory);

    const plugins = join(directory, "plugins");
    await installPluginTypes(plugins);

    // test the checkout's plugins, not the example bundled in the release
    for (const name of names) {
      await cp(join(repository, name), join(plugins, name), { recursive: true });
    }

    await testCore(directory, names, mode);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

const mode = process.argv[2];
if (mode !== "normal" && mode !== "dev") {
  throw new Error("Usage: node .github/scripts/test-plugin-load.mts <normal|dev>");
}
await main(mode);
