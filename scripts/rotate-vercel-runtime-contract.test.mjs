import assert from "node:assert/strict";
import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { assertVercelCliRuntimeContract } from "./vercel-cli-runtime-contract.mjs";
import {
  pinnedPnpmVersion,
  regenerateRuntimeLockfile,
  rotateVercelCliRuntimeContract,
} from "./rotate-vercel-runtime-contract.mjs";

const REPOSITORY_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const RUNTIME = join("scripts", "vercel-cli-runtime");
const COPIED_FILES = Object.freeze([
  "package.json",
  join("patches", "jayson@4.3.0.patch"),
  join(RUNTIME, "contract.json"),
  join(RUNTIME, "package.json"),
  join(RUNTIME, "pnpm-lock.yaml"),
]);

function withRepositoryCopy(callback) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "rotate-runtime-")));
  try {
    for (const file of COPIED_FILES) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      copyFileSync(join(REPOSITORY_ROOT, file), join(root, file));
    }
    callback(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function readJson(root, file) {
  return JSON.parse(readFileSync(join(root, file), "utf8"));
}

function assertContract(root) {
  return assertVercelCliRuntimeContract({
    rootPackageJsonPath: join(root, "package.json"),
    packageJsonPath: join(root, RUNTIME, "package.json"),
    lockfilePath: join(root, RUNTIME, "pnpm-lock.yaml"),
    contractPath: join(root, RUNTIME, "contract.json"),
    runtimeRootPath: root,
  });
}

test("a current runtime rotates to no change", () => {
  withRepositoryCopy((root) => {
    const contract = readFileSync(join(root, RUNTIME, "contract.json"));
    const installs = [];
    const result = rotateVercelCliRuntimeContract({
      repositoryRoot: root,
      install: (runtimeRoot) => installs.push(runtimeRoot),
    });
    assert.deepEqual(result, { overridesChanged: false, changes: [] });
    assert.deepEqual(installs, [join(root, RUNTIME)]);
    assert.deepEqual(
      readFileSync(join(root, RUNTIME, "contract.json")),
      contract,
    );
  });
});

test("a root override change is mirrored and the contract rotated", () => {
  withRepositoryCopy((root) => {
    const rootPackage = readJson(root, "package.json");
    rootPackage.pnpm.overrides["left-pad@<1.3.0"] = ">=1.3.0";
    writeFileSync(
      join(root, "package.json"),
      `${JSON.stringify(rootPackage, null, 2)}\n`,
    );
    assert.throws(() => assertContract(root), /manifest is not exact/u);
    const before = readJson(root, join(RUNTIME, "contract.json"));

    const result = rotateVercelCliRuntimeContract({
      repositoryRoot: root,
      install: () => {},
    });

    assert.equal(result.overridesChanged, true);
    assert.deepEqual(
      result.changes.map((change) => change.split(":")[0]),
      ["manifestSha256", "overridesSha256"],
    );
    assert.deepEqual(
      readJson(root, join(RUNTIME, "package.json")).pnpm.overrides,
      rootPackage.pnpm.overrides,
    );
    const after = readJson(root, join(RUNTIME, "contract.json"));
    assert.equal(after.vercelVersion, before.vercelVersion);
    assert.equal(after.registryIntegrity, before.registryIntegrity);
    assert.equal(after.lockfileSha256, before.lockfileSha256);
    assertContract(root);
  });
});

test("a regenerated runtime lockfile rotates its digest", () => {
  withRepositoryCopy((root) => {
    const result = rotateVercelCliRuntimeContract({
      repositoryRoot: root,
      install: (runtimeRoot) =>
        appendFileSync(join(runtimeRoot, "pnpm-lock.yaml"), "\n"),
    });
    assert.equal(result.overridesChanged, false);
    assert.deepEqual(
      result.changes.map((change) => change.split(":")[0]),
      ["lockfileSha256"],
    );
    assertContract(root);
  });
});

function recordingRun(versionOutput) {
  const calls = [];
  const run = (command, args, options) => {
    calls.push({ command, args, cwd: options?.cwd });
    return args.includes("--version") ? versionOutput : "";
  };
  return { calls, run };
}

test("the root packageManager pin is the only accepted pnpm version", () => {
  assert.equal(pinnedPnpmVersion("pnpm@10.34.5"), "10.34.5");
  assert.equal(
    pinnedPnpmVersion(
      "pnpm@10.34.5+sha512.0123456789abcdef0123456789abcdef0123456789abcdef",
    ),
    "10.34.5",
  );
  for (const invalid of [
    undefined,
    "",
    "pnpm",
    "pnpm@latest",
    "pnpm@^10.34.5",
    "yarn@4.5.0",
    "pnpm@10.34",
  ]) {
    assert.throws(
      () => pinnedPnpmVersion(invalid),
      /Root package\.json packageManager must pin an exact pnpm version/u,
    );
  }
});

test("the runtime lockfile is regenerated with the pinned pnpm, never PATH pnpm", () => {
  const { calls, run } = recordingRun("10.34.5\n");
  regenerateRuntimeLockfile("/runtime", { pnpmVersion: "10.34.5", run });
  assert.deepEqual(calls, [
    {
      command: "npx",
      args: ["--yes", "pnpm@10.34.5", "--version"],
      cwd: "/runtime",
    },
    {
      command: "npx",
      args: [
        "--yes",
        "pnpm@10.34.5",
        "install",
        "--lockfile-only",
        "--ignore-workspace",
      ],
      cwd: "/runtime",
    },
  ]);
  assert.ok(calls.every(({ command }) => command !== "pnpm"));
});

test("a pnpm that cannot be obtained or reports another version fails before install", () => {
  const unavailable = () => {
    throw Object.assign(new Error("spawnSync npx ENOENT"), { code: "ENOENT" });
  };
  assert.throws(
    () =>
      regenerateRuntimeLockfile("/runtime", {
        pnpmVersion: "10.34.5",
        run: unavailable,
      }),
    /Could not run pnpm@10\.34\.5 \(root packageManager\) via npx: spawnSync npx ENOENT/u,
  );

  const { calls, run } = recordingRun("12.29.0\n");
  assert.throws(
    () =>
      regenerateRuntimeLockfile("/runtime", { pnpmVersion: "10.34.5", run }),
    /npx pnpm@10\.34\.5 reported version 12\.29\.0/u,
  );
  assert.equal(calls.length, 1);
});

test("rotation regenerates through the pinned pnpm by default", () => {
  withRepositoryCopy((root) => {
    const pin = pinnedPnpmVersion(
      readJson(root, "package.json").packageManager,
    );
    const { calls, run } = recordingRun(`${pin}\n`);
    rotateVercelCliRuntimeContract({ repositoryRoot: root, run });
    assert.deepEqual(
      calls.map(({ command, args, cwd }) => [command, args.slice(0, 3), cwd]),
      [
        ["npx", ["--yes", `pnpm@${pin}`, "--version"], join(root, RUNTIME)],
        ["npx", ["--yes", `pnpm@${pin}`, "install"], join(root, RUNTIME)],
      ],
    );
  });
});

test("rotation passes the root pin to the installer and refuses a missing pin before writing", () => {
  withRepositoryCopy((root) => {
    const expected = pinnedPnpmVersion(
      readJson(root, "package.json").packageManager,
    );
    const versions = [];
    rotateVercelCliRuntimeContract({
      repositoryRoot: root,
      install: (_runtimeRoot, { pnpmVersion }) => versions.push(pnpmVersion),
    });
    assert.deepEqual(versions, [expected]);

    const rootPackage = readJson(root, "package.json");
    delete rootPackage.packageManager;
    rootPackage.pnpm.overrides["left-pad@<1.3.0"] = ">=1.3.0";
    writeFileSync(
      join(root, "package.json"),
      `${JSON.stringify(rootPackage, null, 2)}\n`,
    );
    const runtimeManifest = readFileSync(join(root, RUNTIME, "package.json"));
    let installed = false;
    assert.throws(
      () =>
        rotateVercelCliRuntimeContract({
          repositoryRoot: root,
          install: () => {
            installed = true;
          },
        }),
      /packageManager must pin an exact pnpm version/u,
    );
    assert.equal(installed, false);
    assert.deepEqual(
      readFileSync(join(root, RUNTIME, "package.json")),
      runtimeManifest,
    );
  });
});
