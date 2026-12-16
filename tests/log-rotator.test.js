const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { LogRotator } = require('../src/log-rotator');

test('LogRotator truncates oversized .log files in-place and caps backup count', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nano-rotator-'));
  const logFile = path.join(tmpDir, 'worker.log');

  try {
    const rotator = new LogRotator({ maxBytes: 100, maxFiles: 2 });

    // Write 150 bytes -> should rotate to worker.log.1 and truncate worker.log to 0
    fs.writeFileSync(logFile, 'A'.repeat(150));
    const count1 = rotator.sweepDirectory(tmpDir);
    assert.equal(count1, 1);
    assert.equal(fs.statSync(logFile).size, 0);
    assert.equal(fs.statSync(`${logFile}.1`).size, 150);

    // Write another 150 bytes -> shifts .1 to .2, creates new .1
    fs.writeFileSync(logFile, 'B'.repeat(150));
    rotator.sweepDirectory(tmpDir);
    assert.equal(fs.statSync(`${logFile}.1`).size, 150);
    assert.equal(fs.readFileSync(`${logFile}.1`, 'utf8')[0], 'B');
    assert.equal(fs.readFileSync(`${logFile}.2`, 'utf8')[0], 'A');

    // Third rotation -> evicts oldest (.3 never exists)
    fs.writeFileSync(logFile, 'C'.repeat(150));
    rotator.sweepDirectory(tmpDir);
    assert.equal(fs.existsSync(`${logFile}.3`), false);
    assert.equal(fs.readFileSync(`${logFile}.1`, 'utf8')[0], 'C');
    assert.equal(fs.readFileSync(`${logFile}.2`, 'utf8')[0], 'B');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
