#!/usr/bin/env node
const fs = require("node:fs");
const { SuiteOrchestrator, createSuiteServer, buildDefaultFleet } = require("../src");

const args = process.argv.slice(2);
const opts = {
  port: 8000,
  host: "127.0.0.1",
  config: null,
  stateDir: null,
  vaultFile: null,
  vaultKey: process.env.NANO_VAULT_KEY || null,
  once: false
};

for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === "--port" || arg === "-p") opts.port = Number(args[++i]);
  else if (arg === "--host") opts.host = args[++i];
  else if (arg === "--config" || arg === "-c") opts.config = args[++i];
  else if (arg === "--state-dir") opts.stateDir = args[++i];
  else if (arg === "--vault-file") opts.vaultFile = args[++i];
  else if (arg === "--vault-key") opts.vaultKey = args[++i];
  else if (arg === "--once") opts.once = true;
  else if (arg === "--help" || arg === "-h") {
    console.log(`Usage: nano-suite [options]

Options:
  -p, --port <num>        Orchestrator web dashboard & API port (default: 8000)
      --host <addr>       Bind address (default: 127.0.0.1)
  -c, --config <file>     Optional custom JSON service manifest
      --vault-file <path> Path to AES-256-GCM .vault file for secret injection
      --vault-key <key>   Master passphrase for decrypting --vault-file
      --once              Start fleet, run a health check, print JSON summary, and exit`);
    process.exit(0);
  }
}

const fleet = opts.config
  ? JSON.parse(fs.readFileSync(opts.config, "utf8"))
  : buildDefaultFleet({
      suitePort: opts.port,
      stateDir: opts.stateDir,
      vaultFile: opts.vaultFile,
      vaultKey: opts.vaultKey,
      skipVaultInit: Boolean(opts.vaultFile && opts.vaultKey)
    });

const orchestrator = new SuiteOrchestrator({
  stateDir: fleet.stateDir,
  services: fleet.services,
  vaultFile: opts.vaultFile || fleet.vaultFile || null,
  vaultKey: opts.vaultKey || fleet.vaultKey || null
});

async function main() {
  await orchestrator.startAll();

  if (opts.once) {
    await new Promise((r) => setTimeout(r, 750));
    const snap = await orchestrator.checkHealthOnce();
    console.log(JSON.stringify(snap, null, 2));
    await orchestrator.stopAll();
    process.exit(0);
  }

  const web = createSuiteServer(orchestrator);
  const addr = await web.listen(opts.port, opts.host);
  console.error(`nano-suite orchestrator running ${orchestrator.services.size} services -> http://${addr.address}:${addr.port}`);

  const shutdown = async () => {
    console.error("Shutting down nano-suite fleet...");
    await web.close();
    await orchestrator.stopAll();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main();
