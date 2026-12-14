# nano-suite (`v1.3.0`)

Unified CLI orchestrator, fleet test runner, and programmatic SDK gateway for **25 zero-dependency Node.js systems packages** (21 HTTP/UDP/WebSocket microservices + 4 core libraries).

## Architecture Highlights
- **Zero External Dependencies**: Built exclusively on native Node.js built-in modules (`node:http`, `node:crypto`, `node:sqlite`, `node:net`, `node:dgram`, `node:worker_threads`, `node:fs`).
- **Unified SDK Gateway**: Import any class or server factory across all 25 repositories from a single `loadSdk()` call.
- **Deterministic Port Map**: Dedicated microservice ports spanning `:8070`–`:8270` with standardized `/health` probes.

## Complete 25-Package Catalog & Port Map

| # | Package | Version | Port / Type | Health | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | [nano-uptime-probe](https://github.com{p.name}) | `v1.0.0` | `:8070` | `/sla` | Zero-dependency synthetic HTTP uptime, TLS expiry, and SLA probe monitor |
| 2 | [nano-chaos-proxy](https://github.com{p.name}) | `v1.0.0` | `:8080` | `/_chaos/stats` | Zero-dependency HTTP chaos and fault-injection reverse proxy with runtime control API |
| 3 | [nano-webhook-relay](https://github.com{p.name}) | `v1.0.0` | `:8090` | `/health` | Zero-dependency HMAC-SHA256 webhook delivery relay with exponential backoff retries and dead-letter queue |
| 4 | [nano-rate-limit](https://github.com{p.name}) | `v1.0.0` | `:8100` | `/_ratelimit/stats` | Zero-dependency token-bucket and sliding-window rate limiter library and HTTP reverse proxy gateway |
| 5 | [nano-circuit](https://github.com{p.name}) | `v1.0.0` | `:8110` | `/_circuit/stats` | Zero-dependency circuit breaker, timeout, and resilience reverse proxy for Node.js |
| 6 | [nano-worker-pool](https://github.com{p.name}) | `v1.0.0` | `:8120` | `/_pool/stats` | Zero-dependency multi-threaded worker_threads pool with bounded queue, timeouts, and HTTP runner |
| 7 | [nano-cron](https://github.com{p.name}) | `v1.0.0` | `:8130` | `/jobs` | Zero-dependency 5-field cron expression parser, overlap-safe scheduler, and HTTP control API |
| 8 | [nano-kv-cache](https://github.com{p.name}) | `v1.0.0` | `:8140` | `/_kv/stats` | Zero-dependency in-memory LRU + TTL key-value store with atomic counters, snapshots, and HTTP API |
| 9 | [nano-event-bus](https://github.com{p.name}) | `v1.0.0` | `:8150` | `/_bus/stats` | Zero-dependency wildcard pub/sub event broker with ring-buffer replay and SSE streaming |
| 10 | [nano-log-shipper](https://github.com{p.name}) | `v1.0.0` | `:8160` | `/_shipper/stats` | Zero-dependency real-time log file tailer with byte-offset checkpointing, batching, and HTTP forwarding |
| 11 | [nano-config-vault](https://github.com{p.name}) | `v1.0.0` | `:8170` | `/health` | Zero-dependency AES-256-GCM encrypted secrets vault, .env exporter, and hot-reloading config server |
| 12 | [nano-jwt](https://github.com{p.name}) | `v1.0.0` | `:8180` | `/health` | Zero-dependency RFC 7519 JWT signer, verifier, and HTTP token introspection service |
| 13 | [nano-router](https://github.com{p.name}) | `v1.0.0` | `:8190` | `/health` | Zero-dependency HTTP router, :param matcher, and composable middleware framework for Node.js |
| 14 | [nano-migrations](https://github.com{p.name}) | `v1.0.0` | `lib` | — | Zero-dependency schema & data migration runner with SHA-256 checksum verification and rollback support |
| 15 | [nano-health-dashboard](https://github.com{p.name}) | `v1.0.0` | `:8200` | `/health` | Zero-dependency fleet health aggregator and live HTML/JSON status dashboard for nano-* microservices |
| 16 | [nano-lb](https://github.com{p.name}) | `v1.0.0` | `:8210` | `/_lb/stats` | Zero-dependency L7 HTTP reverse-proxy load balancer with round-robin, least-connections, and active health checks |
| 17 | [nano-sqlite-orm](https://github.com{p.name}) | `v1.0.0` | `lib` | — | Zero-dependency ORM and schema repository layer built on Node.js native node:sqlite |
| 18 | [nano-queue](https://github.com{p.name}) | `v1.0.0` | `:8220` | `/_queue/stats` | Zero-dependency persistent disk-backed job queue with delayed execution, retries, and HTTP API |
| 19 | [nano-stream-etl](https://github.com{p.name}) | `v1.0.0` | `lib` | — | Zero-dependency streaming CSV/NDJSON/JSON ETL pipeline and transform engine for Node.js |
| 20 | [nano-dns-mock](https://github.com{p.name}) | `v1.0.0` | `:8230` | `/_dns/stats` | Zero-dependency RFC 1035 UDP/TCP mock DNS server and binary DNS packet encoder/decoder with HTTP control API |
| 21 | [nano-ws-hub](https://github.com{p.name}) | `v1.0.0` | `:8240` | `/_ws/stats` | Zero-dependency RFC 6455 WebSocket server and room pub/sub hub with HTTP broadcast API |
| 22 | [nano-cli-ui](https://github.com{p.name}) | `v1.0.0` | `lib` | — | Zero-dependency ANSI terminal tables, progress bars, spinners, and status badges for Node.js CLIs |
| 23 | [nano-auth-session](https://github.com{p.name}) | `v1.0.0` | `:8250` | `/health` | Zero-dependency encrypted session store, HMAC cookie signer, CSRF protector, and HTTP session server |
| 24 | [nano-graph-db](https://github.com{p.name}) | `v1.0.0` | `:8260` | `/health` | Zero-dependency in-memory property graph database, shortest-path traversal engine, and HTTP query server |
| 25 | [nano-feature-flags](https://github.com{p.name}) | `v1.0.0` | `:8270` | `/health` | Zero-dependency deterministic feature flag engine, percentage rollout evaluator, and HTTP control server |

## Quick Start

### CLI Usage
```bash
# List all 25 packages, versions, and ports
node bin/cli.js list

# Output machine-readable JSON catalog
node bin/cli.js list --json
```

### Programmatic SDK & Gateway Demo
```js
const { loadSdk } = require("./src/suite");
const { NanoRouter, SessionStore, FeatureFlags, PropertyGraph, KVCache } = loadSdk();
```

Run the 5-module end-to-end integration demo:
```bash
node examples/gateway-demo.js
```

## License
MIT © [gologerke-lgtm](https://github.com)
