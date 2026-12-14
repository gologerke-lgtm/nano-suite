# nano-suite

Zero-dependency unified SDK gateway and CLI orchestrator for the 22-package nano-* Node.js ecosystem.

## Features
- Unified SDK Exports: Re-exports KVCache, EventBus, NanoRouter, WsHub, MockDnsServer, DiskQueue, NanoORM, renderTable, and more from a single require("nano-suite").
- Fleet Discovery & Test Runner: Inspect installed versions, default ports, and execute npm test across every package via nano-suite list and nano-suite test.

## Usage
List all packages with node bin/cli.js list or run tests with npm test.
