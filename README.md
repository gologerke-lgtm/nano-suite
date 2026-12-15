# nano-suite

Zero-dependency unified process supervisor, dependency-ordered fleet orchestrator, and live control dashboard for the `nano-*` Node.js microservice ecosystem.

## Architecture & 10-Service Fleet

`nano-suite` boots core infrastructure first (`nano-env-vault`, `nano-ttl-cache`, `nano-cron-runner`, `nano-job-queue`, `nano-pub-sub`, `nano-feature-flags`, `nano-webhook-relay`), wires them behind `nano-rate-proxy` (`:8080`), and starts active monitoring (`nano-uptime-probe`) and log streaming (`nano-log-tailer`) with automatic crash restarts and health checks.

| Service | Default Port | Gateway Route | Health Endpoint | Role |
| :--- | :--- | :--- | :--- | :--- |
| `nano-suite` | `:8000` | — | `/api/fleet` | Fleet supervisor, SSE log aggregator & web dashboard |
| `nano-rate-proxy` | `:8080` | `/` | `/_proxy/stats` | Rate-limited reverse proxy & unified API gateway |
| `nano-cron-runner` | `:8090` | `/cron/*` | `/jobs` | Persistent cron scheduler & job runner |
| `nano-ttl-cache` | `:8100` | `/cache/*` | `/health` | In-memory TTL key-value cache |
| `nano-log-tailer` | `:8110` | — | `/` | Real-time file tailer & SSE log streamer |
| `nano-env-vault` | `:8120` | `/vault/*` | `/health` | AES-256-GCM encrypted secret vault & env injector |
| `nano-job-queue` | `:8130` | `/queue/*` | `/health` | Persistent background worker queue with retries & DLQ |
| `nano-pub-sub` | `:8140` | `/events/*` | `/health` | Wildcard topic pub/sub broker (HTTP/SSE & TCP) |
| `nano-feature-flags` | `:8150` | `/flags/*` | `/health` | Deterministic SHA-256 rollouts & dynamic feature toggles |
| `nano-webhook-relay` | `:8160` | `/webhooks/*` | `/health` | HMAC-SHA256 signed outbound webhook delivery & DLQ |
| `nano-uptime-probe` | `:8170` | `/uptime/*` | `/sla` | Active HTTP/TCP health prober, TLS inspector & SLA tracker |

## Quick Start

```bash
# Start all 10 services and open the dashboard on http://localhost:8000
node bin/cli.js

# Run a single fleet health check and exit
node bin/cli.js --once

# Query active SLA uptime metrics through the unified gateway
curl http://localhost:8080/uptime/sla


## Testing

```bash
npm test
```
