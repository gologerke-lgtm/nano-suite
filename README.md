# nano-suite

Zero-dependency unified process orchestrator, encrypted secret injector, auto-restarting supervisor, and live SSE web health dashboard for the `nano-*` ecosystem (`nano-env-vault`, `nano-ttl-cache`, `nano-cron-runner`, `nano-job-queue`, `nano-pub-sub`, `nano-feature-flags`, `nano-webhook-relay`, `nano-rate-proxy`, and `nano-log-tailer`).

## Features

- **Zero external dependencies**: Built strictly on Node.js built-ins (`node:child_process`, `node:crypto`, `node:http`, `node:fs`, `node:events`).
- **Encrypted Secret Injection (`nano-env-vault`)**: Automatically initializes or decrypts `~/.nano-suite/suite.vault` (`AES-256-GCM` + `scrypt`) and injects secrets into every managed service's environment on startup while serving the vault API on `:8120` (`/vault` via `nano-rate-proxy`).
- **Dependency-Ordered 9-Service Fleet**: Launches `nano-env-vault` (`:8120`), `nano-ttl-cache` (`:8100`), `nano-cron-runner` (`:8090`), `nano-job-queue` (`:8130`), `nano-pub-sub` (`:8140` HTTP / `:6390` TCP), `nano-feature-flags` (`:8150`), `nano-webhook-relay` (`:8160`), `nano-rate-proxy` (`:8080` routing `/cache`, `/cron`, `/vault`, `/queue`, `/events`, `/flags`, and `/webhooks`), and `nano-log-tailer` (`:8110`).
- **Real-Time SSE Log Streaming (`GET /api/services/:name/stream`, `GET /api/logs/stream`)**: Streams per-service or fleet-wide stdout/stderr logs live into the web dashboard with history backfill.

## Quick Start

```bash
# Launch the full 9-service nano-* stack + live SSE web dashboard on :8000
nano-suite --port 8000

# Run a single fleet boot + health verification check
nano-suite --once

# Run unit and end-to-end integration tests
npm test

