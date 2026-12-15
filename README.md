# nano-suite

Zero-dependency unified process orchestrator, auto-restarting supervisor, and live web health dashboard for the `nano-*` ecosystem (`nano-ttl-cache`, `nano-cron-runner`, `nano-rate-proxy`, and `nano-log-tailer`).

## Features

- **Zero external dependencies**: Built strictly on `node:child_process`, `node:http`, `node:fs`, and `node:events`.
- **Dependency-Ordered Fleet Startup**: Launches `nano-ttl-cache` (`:8100`), `nano-cron-runner` (`:8090`), `nano-rate-proxy` (`:8080` routing `/cache` and `/cron`), and `nano-log-tailer` (`:8110` tailing `.nano-suite/logs/*.log`).
- **Auto-Restart Supervisor & Health Probes**: Captures per-service stdout/stderr logs, probes HTTP health endpoints, and automatically restarts crashed processes with bounded retry caps.
- **Live Web Fleet Console (`http://127.0.0.1:8000`)**: View PIDs, health badges, restart counts, tail live service logs, and start/stop/restart any service on demand.

## Quick Start

```bash
# Launch the entire 4-service nano-* stack + web dashboard on :8000
node bin/cli.js --port 8000

# Run a single fleet boot + health verification check
node bin/cli.js --once

# Run unit and integration tests
npm test
