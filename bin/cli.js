#!/usr/bin/env node
const { parseArgs } = require("node:util");
const { discoverPackages, runSuiteTests } = require("../src/suite");

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    root: { type: "string", short: "r", default: "" },
    filter: { type: "string", short: "f", default: "" },
    json: { type: "boolean", default: false },
    help: { type: "boolean", short: "h", default: false }
  }
});

if (values.help) {
  console.log("Usage: nano-suite <command> [options]\n\nCommands:\n  list                       List all 22 nano-* packages, default ports, and install status\n  test                       Run npm test across all installed nano-* packages\n\nOptions:\n  -r, --root <dir>           Parent directory containing nano-* repos\n  -f, --filter <text>        Filter packages by substring\n      --json                 Output machine-readable JSON\n  -h, --help                 Show this help message");
  process.exit(0);
}

const cmd = positionals[0] || "list";

if (cmd === "test") {
  const results = runSuiteTests(values.root || undefined, values.filter);
  if (values.json) {
    console.log(JSON.stringify(results, null, 2));
  } else {
    for (const r of results) {
      console.log((r.ok ? "PASS" : "FAIL") + "  " + r.name.padEnd(23) + " (" + r.durationMs + "ms)");
    }
  }
  process.exit(results.every((r) => r.ok) ? 0 : 1);
} else {
  const list = discoverPackages(values.root || undefined).filter(
    (p) => !values.filter || p.name.includes(values.filter)
  );
  if (values.json) {
    console.log(JSON.stringify(list, null, 2));
  } else {
    for (const p of list) {
      const portStr = p.port ? ":" + p.port : "lib";
      const status = p.installed ? "v" + p.version : "missing";
      console.log(p.name.padEnd(23) + " | " + status.padEnd(7) + " | " + portStr.padEnd(6) + " | " + p.description);
    }
  }
}
