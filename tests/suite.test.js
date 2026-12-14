const test = require("node:test");
const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { CATALOG, discoverPackages, loadSdk } = require("../src/suite");

const execFileAsync = promisify(execFile);

test("discoverPackages detects all 25 installed nano-* packages and loadSdk exports core classes", () => {
  assert.equal(CATALOG.length, 25);
  const found = discoverPackages();
  assert.equal(found.length, 25);
  assert.equal(found.every((p) => p.installed), true);

  const sdk = loadSdk();
  assert.equal(typeof sdk.KVCache, "function");
  assert.equal(typeof sdk.EventBus, "function");
  assert.equal(typeof sdk.NanoRouter, "function");
  assert.equal(typeof sdk.WsHub, "function");
  assert.equal(typeof sdk.renderTable, "function");
  assert.equal(typeof sdk.SessionStore, "function");
  assert.equal(typeof sdk.PropertyGraph, "function");
  assert.equal(typeof sdk.FeatureFlags, "function");
});

test("CLI list and --help exit 0", async () => {
  const { stdout: helpOut } = await execFileAsync(process.execPath, ["bin/cli.js", "--help"], { encoding: "utf8" });
  assert.match(helpOut, /Usage: nano-suite/);

  const { stdout: listOut } = await execFileAsync(process.execPath, ["bin/cli.js", "list", "--json"], { encoding: "utf8" });
  const parsed = JSON.parse(listOut);
  assert.equal(parsed.length, 25);
});

test("startFleet boots filtered HTTP services and verifies /health", async () => {
  const { startFleet } = require("../src/suite");
  const { statuses, stopAll } = await startFleet(undefined, "nano-feature-flags");
  try {
    assert.equal(statuses.length, 1);
    assert.equal(statuses[0].healthy, true);
  } finally {
    stopAll();
  }
});
