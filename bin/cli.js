#!/usr/bin/env node
const { parseArgs } = require("node:util");
const { discoverPackages, runSuiteTests, startFleet } = require("../src/suite");

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    root: { type: "string", short: "r", default: "" },
    filter: { type: "string", short: "f", default: "" },
    json: { type: "boolean", default: false },
    check: { type: "boolean", default: false },
    help: { type: "boolean", short: "h", default: false }
  }
});

if (values.help) {
  console.log(`Usage: nano-suite <command> [options]

Commands:
  list     List all 25 nano-* packages, default ports, and install status
  test     Run npm test across all installed nano-* repos
  up       Boot port-assigned microservices and probe /health endpoints

Options:
  -r, --root <dir>     Parent directory containing nano-* repos
  -f, --filter <text>  Filter packages by substring
  --check              Boot services, verify /health, and exit cleanly
  --json               Output machine-readable JSON
  -h, --help           Show this help message`);
  process.exit(0);
}

(async () => {
  const cmd = positionals[0] || "list";

  if (cmd === "up") {
    const { statuses, stopAll } = await startFleet(values.root || undefined, values.filter);
    if (values.json) {
      console.log(JSON.stringify(statuses, null, 2));
    } else {
      for (const s of statuses) {
        console.log(`${s.healthy ? "UP  " : "DOWN"} ${s.name.padEnd(23)} :${String(s.port).padEnd(6)} ${s.health}`);
      }
    }
    if (values.check) {
      stopAll();
      process.exit(statuses.every((s) => s.healthy) ? 0 : 1);
    }
    process.on("SIGINT", () => { stopAll(); process.exit(0); });
    process.on("SIGTERM", () => { stopAll(); process.exit(0); });
    return;
  }

  if (cmd === "test") {
    const results = runSuiteTests(values.root || undefined, values.filter);
    if (values.json) {
      console.log(JSON.stringify(results, null, 2));
    } else {
      for (const r of results) {
        console.log((r.ok ? "PASS" : "FAIL") + " " + r.name.padEnd(23) + " (" + r.durationMs + "ms)");
      }
    }
    process.exit(results.every((r) => r.ok) ? 0 : 1);
  }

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
})();
