// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import * as fs from 'fs';
import * as path from 'path';

const MAX_LOG_FILES = 5;
const MAX_LOG_BYTES = 2 * 1024 * 1024; // 2 MB

export function redactLogText(input: string, extraSecrets: string[] = []): string {
  let out = String(input || '');
  for (const s of extraSecrets) {
    if (s && s.length >= 6) {
      out = out.split(s).join('[REDACTED]');
    }
  }
  out = out
    .replace(/(Authorization\s*:\s*(?:Bearer|Basic|Token)\s+)[^\s\r\n"']+/gi, '$1[REDACTED]')
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/-]{12,}/gi, '$1[REDACTED]')
    .replace(/\b(sk-[A-Za-z0-9_-]{8,})/g, '[REDACTED]')
    .replace(/\b(AIza[0-9A-Za-z_-]{16,})/g, '[REDACTED]')
    .replace(/\b(ghp_[A-Za-z0-9_]{10,}|github_pat_[A-Za-z0-9_]{10,}|xoxb-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{12,})/g, '[REDACTED]');
  return out;
}

export function sanitizeUserError(err: unknown, extraSecrets: string[] = []): string {
  const raw = err instanceof Error ? err.message : String(err || 'Unknown error');
  // Strip stack traces if someone passed error.stack or multi-line stack
  const withoutStack = raw.split(/\r?\n\s*at\s+/)[0].trim();
  const redacted = redactLogText(withoutStack, extraSecrets);

  if (/401|unauthorized|invalid_api_key|incorrect api key/i.test(redacted)) {
    return 'Authentication failed (401): API key was rejected. Check your API key in Settings.';
  }
  if (/403|forbidden/i.test(redacted)) {
    return 'Access denied (403): Check your API permissions or account status.';
  }
  if (/404|not found/i.test(redacted) && /http|url|endpoint|model/i.test(redacted)) {
    return 'Endpoint or model not found (404): Verify the Base URL and Model name in Settings.';
  }
  if (/ETIMEDOUT|ESOCKETTIMEDOUT|timed out|timeout|AbortError/i.test(redacted)) {
    return 'Request timed out: Check your network connection or provider status and try again.';
  }
  if (/ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(redacted)) {
    return 'DNS lookup failed: Could not resolve the provider host. Check the Base URL and internet connection.';
  }
  if (/ECONNREFUSED/i.test(redacted)) {
    return 'Connection refused: Make sure the local server or endpoint is running and reachable.';
  }
  return redacted || 'An unexpected error occurred. Check logs for details.';
}

export class RotatingLogger {
  private logDir: string;
  private logPath: string;
  private maxBytes: number;
  private maxFiles: number;

  constructor(userDataDir: string, maxBytes: number = MAX_LOG_BYTES, maxFiles: number = MAX_LOG_FILES) {
    this.logDir = path.join(userDataDir, 'logs');
    this.logPath = path.join(this.logDir, 'xenide.log');
    this.maxBytes = maxBytes;
    this.maxFiles = maxFiles;
  }

  public getLogDir(): string {
    fs.mkdirSync(this.logDir, { recursive: true });
    return this.logDir;
  }

  private rotateIfNeeded(incomingBytes: number): void {
    try {
      if (!fs.existsSync(this.logPath)) return;
      const stat = fs.statSync(this.logPath);
      if (stat.size + incomingBytes <= this.maxBytes) return;

      for (let i = this.maxFiles - 1; i >= 1; i--) {
        const src = i === 1 ? this.logPath : `${this.logPath}.${i - 1}`;
        const dst = `${this.logPath}.${i}`;
        if (fs.existsSync(src)) {
          if (fs.existsSync(dst)) fs.unlinkSync(dst);
          fs.renameSync(src, dst);
        }
      }
    } catch {
      // best-effort log rotation
    }
  }

  public write(level: 'INFO' | 'WARN' | 'ERROR', message: string, extraSecrets: string[] = []): void {
    try {
      fs.mkdirSync(this.logDir, { recursive: true });
      const line = `${new Date().toISOString()} [${level}] ${redactLogText(message, extraSecrets)}\n`;
      this.rotateIfNeeded(Buffer.byteLength(line, 'utf8'));
      fs.appendFileSync(this.logPath, line, 'utf8');
    } catch {
      // never crash app due to logging failure
    }
  }
}
