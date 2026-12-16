const fs = require('node:fs');
const path = require('node:path');

class LogRotator {
  constructor(options = {}) {
    this.maxBytes = Number(options.maxBytes || process.env.NANO_LOG_MAX_BYTES || 2 * 1024 * 1024); // 2 MB default
    this.maxFiles = Number(options.maxFiles || process.env.NANO_LOG_MAX_FILES || 3);
    this.intervalMs = Number(options.intervalMs || 60000);
    this.timer = null;
  }

  rotateFile(filePath) {
    try {
      if (!fs.existsSync(filePath)) return false;
      const stat = fs.statSync(filePath);
      if (stat.size < this.maxBytes) return false;

      // Remove oldest backup if at maxFiles limit
      const oldest = `${filePath}.${this.maxFiles}`;
      if (fs.existsSync(oldest)) {
        fs.unlinkSync(oldest);
      }

      // Shift existing rotated backups (.2 -> .3, .1 -> .2)
      for (let i = this.maxFiles - 1; i >= 1; i--) {
        const src = `${filePath}.${i}`;
        const dst = `${filePath}.${i + 1}`;
        if (fs.existsSync(src)) {
          fs.renameSync(src, dst);
        }
      }

      // Copy active log to .1 and truncate active file in-place so open file descriptors keep writing
      fs.copyFileSync(filePath, `${filePath}.1`);
      fs.truncateSync(filePath, 0);
      return true;
    } catch {
      return false;
    }
  }

  sweepDirectory(logDir) {
    let rotated = 0;
    try {
      if (!fs.existsSync(logDir)) return 0;
      for (const entry of fs.readdirSync(logDir)) {
        const full = path.join(logDir, entry);
        // Prune orphaned backup indices beyond maxFiles
        const match = entry.match(/\.log\.(\d+)$/);
        if (match && Number(match[1]) > this.maxFiles) {
          fs.unlinkSync(full);
          continue;
        }
        if (entry.endsWith('.log')) {
          if (this.rotateFile(full)) rotated++;
        }
      }
    } catch {
      // Ignore transient FS races
    }
    return rotated;
  }

  start(logDir) {
    this.sweepDirectory(logDir);
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => this.sweepDirectory(logDir), this.intervalMs);
    if (this.timer.unref) this.timer.unref();
    return this;
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

module.exports = { LogRotator };
