import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  BUILD_VARIABLE_CLASSIFICATIONS,
  getVercelBuildRequirements,
  loadVercelPulledEnvironment,
  parseVercelPulledEnvironment,
  selectVercelPulledEnvironment,
  serializeVercelPulledEnvironment,
  validateVercelBuildCredentialBoundary,
  validateVercelBuildEnvironment,
} from "./vercel-build-environment.mjs";

const repoRoot = fileURLToPath(new URL("../", import.meta.url));
const scriptPath = fileURLToPath(
  new URL("./vercel-build-environment.mjs", import.meta.url),
);

const TARGET_ENVIRONMENTS = {
  app: ["preview", "production"],
  reserve: ["preview", "production"],
};

function validValues(target, environment) {
  return Object.fromEntries(
    getVercelBuildRequirements(target, environment).map((requirement) => [
      requirement.name,
      requirement.expectedValue ?? `${requirement.name}-fixture`,
    ]),
  );
}

test("every target/environment has classified required build variables", () => {
  for (const [target, environments] of Object.entries(TARGET_ENVIRONMENTS)) {
    for (const environment of environments) {
      const requirements = getVercelBuildRequirements(target, environment);
      assert.ok(requirements.length >= 4, `${target}/${environment}`);
      assert.equal(
        new Set(requirements.map((requirement) => requirement.name)).size,
        requirements.length,
      );
      for (const requirement of requirements) {
        assert.ok(
          BUILD_VARIABLE_CLASSIFICATIONS.includes(
            requirement.platformClassification,
          ),
        );
        assert.ok(
          BUILD_VARIABLE_CLASSIFICATIONS.includes(requirement.ciClassification),
        );
      }
      assert.doesNotThrow(() =>
        validateVercelBuildEnvironment({
          target,
          environment,
          values: validValues(target, environment),
        }),
      );
    }
  }
});

// MGP-18 retired the App custom `v3` environment. The App builds production
// semantics like every other target, and the retired environment cannot
// re-enter through any target.
test("app production semantics are ordinary and the retired v3 environment is gone", () => {
  const requirements = getVercelBuildRequirements("app", "production");
  const constants = Object.fromEntries(
    requirements
      .filter((requirement) => requirement.expectedValue !== undefined)
      .map((requirement) => [requirement.name, requirement.expectedValue]),
  );
  assert.deepEqual(constants, {
    VERCEL_ENV: "production",
    VERCEL_TARGET_ENV: "production",
    NEXT_PUBLIC_VERCEL_ENV: "production",
  });
  assert.equal(
    requirements.some(
      (requirement) => requirement.name === "SENTRY_AUTH_TOKEN",
    ),
    true,
  );
  for (const target of ["app", "reserve"]) {
    assert.throws(
      () => getVercelBuildRequirements(target, "v3"),
      new RegExp(`Unsupported ${target} environment: v3`),
    );
  }
  assert.doesNotMatch(
    readFileSync(scriptPath, "utf8"),
    /v3/,
    "the retired v3 environment must not re-enter the build contract",
  );
});

test("Sensitive variables have explicit #517 GitHub mappings", () => {
  const requirements = ["app", "reserve"].flatMap((target) => [
    ...getVercelBuildRequirements(target, "preview"),
    ...getVercelBuildRequirements(target, "production"),
  ]);
  for (const target of ["app", "reserve"]) {
    assert.deepEqual(
      getVercelBuildRequirements(target, "preview")
        .filter((item) => item.ciClassification === "sensitive-non-exportable")
        .map((item) => item.name),
      [],
      target,
    );
  }
  assert.deepEqual(
    getVercelBuildRequirements("reserve", "production")
      .filter((item) => item.ciClassification === "sensitive-non-exportable")
      .map((item) => item.name),
    ["SENTRY_AUTH_TOKEN"],
  );
  for (const requirement of requirements.filter(
    (item) => item.ciClassification === "sensitive-non-exportable",
  )) {
    assert.equal(requirement.githubSecret, requirement.name);
    assert.ok(requirement.githubScope);
  }
});

// Governance is no longer a Vercel deployment target (ADR 0017), so its build
// contract, including its explorer credential, cannot be requested.
test("the retired governance target has no build contract", () => {
  for (const environment of ["preview", "production"]) {
    assert.throws(
      () => getVercelBuildRequirements("governance", environment),
      /governance/,
    );
  }
  assert.doesNotMatch(readFileSync(scriptPath, "utf8"), /ETHERSCAN_API_KEY/);
});

// The UI showcase is no longer a Vercel deployment target (ADR 0018), so its
// build contract cannot be requested either. Its pixel VRT build keeps its own
// CI-scoped storage URL outside this contract.
test("the retired ui target has no build contract", () => {
  for (const environment of ["preview", "production"]) {
    assert.throws(
      () => getVercelBuildRequirements("ui", environment),
      /Unknown Vercel target: ui/,
    );
  }
});

test("production Sentry auth is required only for production semantics", () => {
  for (const target of ["app", "reserve"]) {
    assert.equal(
      getVercelBuildRequirements(target, "production").some(
        (item) => item.name === "SENTRY_AUTH_TOKEN",
      ),
      true,
    );
    assert.equal(
      getVercelBuildRequirements(target, "preview").some(
        (item) => item.name === "SENTRY_AUTH_TOKEN",
      ),
      false,
    );
  }
});

test("runtime-critical application variables reject empty values", () => {
  const app = validValues("app", "preview");
  app.NEXT_PUBLIC_WALLET_CONNECT_ID = "";
  assert.throws(
    () =>
      validateVercelBuildEnvironment({
        target: "app",
        environment: "preview",
        values: app,
      }),
    /NEXT_PUBLIC_WALLET_CONNECT_ID/,
  );

  const reserveRequirements = getVercelBuildRequirements("reserve", "preview");
  assert.ok(
    reserveRequirements.some(
      (item) => item.name === "NEXT_PUBLIC_ANALYTICS_API_URL",
    ),
  );
  const reserve = validValues("reserve", "preview");
  delete reserve.NEXT_PUBLIC_ANALYTICS_API_URL;
  assert.throws(
    () =>
      validateVercelBuildEnvironment({
        target: "reserve",
        environment: "preview",
        values: reserve,
      }),
    /NEXT_PUBLIC_ANALYTICS_API_URL/,
  );
});

test("Vercel-pulled files are loaded before explicit workflow values", () => {
  const directory = mkdtempSync(join(tmpdir(), "vercel-env-"));
  try {
    mkdirSync(join(directory, ".vercel"));
    writeFileSync(
      join(directory, ".vercel", ".env.preview.local"),
      [
        "NEXT_PUBLIC_STORAGE_URL=https://pulled.example",
        "NEXT_PUBLIC_WALLET_CONNECT_ID=pulled-wallet",
        "NEXT_PUBLIC_SENTRY_DSN_SWAP=",
        "VERCEL_ENV=pulled-wrong-value",
      ].join("\n"),
    );
    assert.deepEqual(
      loadVercelPulledEnvironment({
        target: "app",
        projectDirectory: directory,
        environment: "preview",
        values: { VERCEL_ENV: "preview" },
      }),
      {
        NEXT_PUBLIC_STORAGE_URL: "https://pulled.example",
        NEXT_PUBLIC_WALLET_CONNECT_ID: "pulled-wallet",
        NEXT_PUBLIC_SENTRY_DSN_SWAP: "",
        VERCEL_ENV: "preview",
      },
    );
  } finally {
    rmSync(directory, { force: true, recursive: true });
  }
});

test("materialization selects only declared vercel-pull values", () => {
  const sensitiveSentinel = "sensitive-sentinel-must-not-cross";
  const unknownSentinel = "unknown-sentinel-must-not-cross";
  const selected = selectVercelPulledEnvironment({
    target: "app",
    environment: "preview",
    pulledValues: {
      NEXT_PUBLIC_STORAGE_URL: "https://storage.example/path?a=1#section",
      NEXT_PUBLIC_WALLET_CONNECT_ID: "wallet id with spaces",
      NEXT_PUBLIC_SENTRY_DSN_SWAP: "",
      SENTRY_AUTH_TOKEN: sensitiveSentinel,
      ETHERSCAN_API_KEY: sensitiveSentinel,
      UNKNOWN_VARIABLE: unknownSentinel,
    },
  });
  assert.deepEqual(selected, {
    NEXT_PUBLIC_STORAGE_URL: "https://storage.example/path?a=1#section",
    NEXT_PUBLIC_WALLET_CONNECT_ID: "wallet id with spaces",
    NEXT_PUBLIC_SENTRY_DSN_SWAP: "",
  });
  const serialized = serializeVercelPulledEnvironment(selected);
  assert.deepEqual(parseVercelPulledEnvironment(serialized), selected);
  assert.doesNotMatch(serialized, new RegExp(sensitiveSentinel));
  assert.doesNotMatch(serialized, new RegExp(unknownSentinel));
});

test("canonical materialization round-trips special characters or rejects safely by name", () => {
  const values = {
    BACKSLASH: String.raw`path\\with\\backslashes`,
    DOUBLE_QUOTE: 'value with "double quotes" and # fragment',
    EQUALS: "a=b=c",
    SINGLE_QUOTE: "value with 'single quote' and spaces",
  };
  const serialized = serializeVercelPulledEnvironment(values);
  assert.deepEqual(parseVercelPulledEnvironment(serialized), values);
  assert.equal(serialized, serializeVercelPulledEnvironment({ ...values }));

  for (const [name, value] of [
    ["CONTROL_VALUE", "line one\nline two"],
    ["ALL_DELIMITERS", "contains ' and \" and `"],
    ["DOUBLE_QUOTED_ESCAPE", "contains ' and ` and \\n"],
  ]) {
    assert.throws(
      () => serializeVercelPulledEnvironment({ [name]: value }),
      (error) => {
        assert.match(error.message, new RegExp(name));
        assert.doesNotMatch(
          error.message,
          new RegExp(value.replaceAll("\\", "\\\\")),
        );
        return true;
      },
    );
  }
  assert.throws(
    () => serializeVercelPulledEnvironment({ "BAD\nNAME": "sentinel" }),
    (error) => {
      assert.match(error.message, /name is invalid/);
      assert.doesNotMatch(error.message, /BAD|sentinel/);
      return true;
    },
  );
});

test("selection rejects missing, empty, oversized, and controlled required values by name only", () => {
  const base = {
    NEXT_PUBLIC_STORAGE_URL: "https://storage.example",
    NEXT_PUBLIC_WALLET_CONNECT_ID: "wallet-id",
    NEXT_PUBLIC_SENTRY_DSN_SWAP: "",
  };
  for (const [name, value] of [
    ["NEXT_PUBLIC_STORAGE_URL", undefined],
    ["NEXT_PUBLIC_STORAGE_URL", ""],
    ["NEXT_PUBLIC_STORAGE_URL", "x".repeat(32 * 1_024 + 1)],
    ["NEXT_PUBLIC_STORAGE_URL", "https://storage.example\u0000sentinel"],
  ]) {
    const pulledValues = { ...base };
    if (value === undefined) delete pulledValues[name];
    else pulledValues[name] = value;
    assert.throws(
      () =>
        selectVercelPulledEnvironment({
          target: "app",
          environment: "preview",
          pulledValues,
        }),
      (error) => {
        assert.match(error.message, new RegExp(name));
        if (typeof value === "string" && value.length > 0) {
          assert.doesNotMatch(error.message, /storage\.example|xxxx/);
        }
        return true;
      },
    );
  }
});

test("production materialization omits pulled sensitive variables", () => {
  const requirements = getVercelBuildRequirements(
    "reserve",
    "production",
  ).filter((item) => item.ciClassification === "vercel-pull");
  const pulledValues = Object.fromEntries(
    requirements.map((item) => [
      item.name,
      item.allowEmpty ? "" : `${item.name}-value`,
    ]),
  );
  pulledValues.SENTRY_AUTH_TOKEN = "pulled-sentry-secret";
  const selected = selectVercelPulledEnvironment({
    target: "reserve",
    environment: "production",
    pulledValues,
  });
  assert.equal(Object.hasOwn(selected, "SENTRY_AUTH_TOKEN"), false);
  assert.equal(Object.keys(selected).length, requirements.length);
});

test("missing Vercel-pulled files fail closed without exposing values", () => {
  const directory = mkdtempSync(join(tmpdir(), "vercel-env-"));
  try {
    assert.throws(
      () =>
        loadVercelPulledEnvironment({
          target: "app",
          projectDirectory: directory,
          environment: "production",
          values: { SECRET_VALUE: "do-not-print-this-secret-value" },
        }),
      (error) => {
        assert.match(error.message, /\.env\.production\.local/);
        assert.doesNotMatch(error.message, /do-not-print-this-secret-value/);
        return true;
      },
    );
  } finally {
    rmSync(directory, { force: true, recursive: true });
  }
});

test("root CLI validates the exact linked project directory", () => {
  const directory = mkdtempSync(join(tmpdir(), "vercel-env-cli-"));
  const projectDirectory = join(directory, "apps", "reserve.mento.org");
  try {
    mkdirSync(join(projectDirectory, ".vercel"), { recursive: true });
    writeFileSync(
      join(projectDirectory, ".vercel", ".env.preview.local"),
      [
        "NEXT_PUBLIC_ANALYTICS_API_URL=https://analytics.example",
        "NEXT_PUBLIC_STORAGE_URL=https://pulled.example",
        "NEXT_PUBLIC_SENTRY_DSN_RESERVE=",
        "",
      ].join("\n"),
    );
    const output = execFileSync(
      process.execPath,
      [
        scriptPath,
        "check",
        "--target",
        "reserve",
        "--environment",
        "preview",
        "--project-directory",
        projectDirectory,
      ],
      {
        cwd: repoRoot,
        encoding: "utf8",
        env: {
          NEXT_PUBLIC_VERCEL_ENV: "preview",
          VERCEL_ENV: "preview",
          VERCEL_TARGET_ENV: "preview",
        },
      },
    );
    assert.match(output, /verified for reserve\/preview/);
  } finally {
    rmSync(directory, { force: true, recursive: true });
  }
});

test("missing-variable failures reveal names but never values", () => {
  const secretValue = "do-not-print-this-secret-value";
  const values = validValues("reserve", "production");
  values.NEXT_PUBLIC_STORAGE_URL = secretValue;
  delete values.SENTRY_AUTH_TOKEN;

  assert.throws(
    () =>
      validateVercelBuildEnvironment({
        target: "reserve",
        environment: "production",
        values,
      }),
    (error) => {
      assert.match(error.message, /SENTRY_AUTH_TOKEN/);
      assert.doesNotMatch(error.message, new RegExp(secretValue));
      return true;
    },
  );
});

test("sensitive build variables come only from the exact explicit target scope", () => {
  assert.deepEqual(
    validateVercelBuildCredentialBoundary({
      target: "reserve",
      environment: "preview",
      pulledValues: {},
      explicitValues: {},
    }),
    { target: "reserve", environment: "preview", checked: 1 },
  );
  assert.deepEqual(
    validateVercelBuildCredentialBoundary({
      target: "app",
      environment: "production",
      pulledValues: {},
      explicitValues: { SENTRY_AUTH_TOKEN: "app-production-secret" },
    }),
    { target: "app", environment: "production", checked: 1 },
  );
});

test("preview credential boundaries reject pulled sensitive values and cross-target secrets by name", () => {
  const secretValue = "do-not-print-this-sensitive-value";
  for (const fixture of [
    {
      target: "app",
      pulledValues: { SENTRY_AUTH_TOKEN: secretValue },
      explicitValues: {},
      expectedName: "SENTRY_AUTH_TOKEN",
    },
    {
      target: "reserve",
      pulledValues: {},
      explicitValues: { SENTRY_AUTH_TOKEN: secretValue },
      expectedName: "SENTRY_AUTH_TOKEN",
    },
  ]) {
    assert.throws(
      () =>
        validateVercelBuildCredentialBoundary({
          target: fixture.target,
          environment: "preview",
          pulledValues: fixture.pulledValues,
          explicitValues: fixture.explicitValues,
        }),
      (error) => {
        assert.match(error.message, new RegExp(fixture.expectedName));
        assert.doesNotMatch(error.message, new RegExp(secretValue));
        return true;
      },
    );
  }
});

test("production requires its explicit Sentry token without exposing values", () => {
  assert.throws(
    () =>
      validateVercelBuildCredentialBoundary({
        target: "reserve",
        environment: "production",
        pulledValues: {},
        explicitValues: {},
      }),
    /Missing explicit sensitive Vercel build variables: SENTRY_AUTH_TOKEN/,
  );
});

test("constant mismatches reveal only variable names", () => {
  const values = validValues("app", "preview");
  values.VERCEL_ENV = "secretly-wrong";
  assert.throws(
    () =>
      validateVercelBuildEnvironment({
        target: "app",
        environment: "preview",
        values,
      }),
    (error) => {
      assert.match(error.message, /VERCEL_ENV/);
      assert.doesNotMatch(error.message, /secretly-wrong/);
      return true;
    },
  );
});

test("unsupported target/environment combinations fail before validation", () => {
  assert.throws(() => getVercelBuildRequirements("unknown", "preview"));
  assert.throws(() => getVercelBuildRequirements("app", "v3"));
});

// The trove-history subgraph switch is optional: an unset variable keeps the
// app on Subgraph Studio, so neither name may become a required build input,
// but a configured value must cross the candidate environment boundary.
for (const environment of ["preview", "production"]) {
  test(`app ${environment} carries the optional troves subgraph switch through materialization`, () => {
    for (const name of [
      "NEXT_PUBLIC_GRAPH_API_KEY",
      "NEXT_PUBLIC_TROVES_SUBGRAPH_URL_CELO",
    ]) {
      for (const value of [
        undefined,
        "",
        name === "NEXT_PUBLIC_GRAPH_API_KEY"
          ? "graph-key-fixture"
          : "https://gateway.thegraph.com/api/subgraphs/id/TestSubgraphId",
      ]) {
        const values = validValues("app", environment);
        delete values[name];
        if (value !== undefined) values[name] = value;
        const selected = selectVercelPulledEnvironment({
          target: "app",
          environment,
          pulledValues: values,
        });
        const restored = parseVercelPulledEnvironment(
          serializeVercelPulledEnvironment(selected),
        );
        assert.equal(restored[name], value);
        assert.equal(Object.hasOwn(restored, name), value !== undefined);
        assert.doesNotThrow(() =>
          validateVercelBuildEnvironment({
            target: "app",
            environment,
            values,
          }),
        );
      }
    }
  });
}
