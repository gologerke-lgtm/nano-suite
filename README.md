# nano-suite

Zero-dependency unified process orchestrator, encrypted secret injector, auto-restarting supervisor, and live web health dashboard for the `nano-*` ecosystem (`nano-env-vault`, `nano-ttl-cache`, `nano-cron-runner`, `nano-job-queue`, `nano-pub-sub`, `nano-rate-proxy`, and `nano-log-tailer`).

## Features

- **Zero external dependencies**: Built strictly on Node.js built-ins (`node:child_process`, `node:crypto`, `node:http`, `node:fs`, `node:events`).
- **Encrypted Secret Injection (`nano-env-vault`)**: Automatically initializes or decrypts `.nano-suite/suite.vault` (`AES-256-GCM` + `scrypt`) and injects secrets into every managed service's environment on startup while serving the vault API on `:8120` (`/vault` via `nano-rate-proxy`).
- **Dependency-Ordered Fleet Startup**: Launches `nano-env-vault` (`:8120`), `nano-ttl-cache` (`:8100`), `nano-cron-runner` (`:8090`), `nano-job-queue` (`:8130`), `nano-pub-sub` (`:8140` HTTP / `:6390` TCP), `nano-rate-proxy` (`:8080` routing `/cache`, `/cron`, `/vault`, `/queue`, and `/events`), and `nano-log-tailer` (`:8110`).
- **Live Web Fleet Console (`http://127.0.0.1:8000`)**: View PIDs, health badges, restart counts, tail live service logs, and start/stop/restart any service on demand.

## Quick Start

```bash
# Launch the full 7-service nano-* stack + web dashboard on :8000
node bin/cli.js --port 8000

# Run a single fleet boot + health verification check
node bin/cli.js --once

# Run unit and end-to-end integration tests
npm test
