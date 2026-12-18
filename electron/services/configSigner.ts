// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { safeStorage } from 'electron';

function normalizeUserDataKey(userDataPath: string): string {
  let resolved = path.resolve(userDataPath);
  try {
    resolved = fs.realpathSync.native(resolved);
  } catch {
    // Keep path.resolve if directory does not exist yet
  }
  resolved = resolved.replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

const signersByUserData = new Map<string, ConfigSigner>();

export function getConfigSigner(userDataPath: string): ConfigSigner {
  const key = normalizeUserDataKey(userDataPath);
  let signer = signersByUserData.get(key);
  if (!signer) {
    signer = new ConfigSigner(userDataPath);
    signersByUserData.set(key, signer);
  }
  return signer;
}

export class ConfigSigner {
  private readonly keyPath: string;
  private keyCache: Buffer | null = null;

  constructor(userDataPath: string) {
    this.keyPath = path.join(userDataPath, 'xlaude_config.key');
  }

  public hasKey(): boolean {
    return fs.existsSync(this.keyPath);
  }

  private readExistingKey(canEncrypt: boolean): Buffer | null {
    try {
      if (!fs.existsSync(this.keyPath)) return null;
      const raw = fs.readFileSync(this.keyPath, 'utf8').trim();
      let hex = '';
      if (raw.startsWith('enc:') && canEncrypt) {
        hex = safeStorage.decryptString(Buffer.from(raw.slice(4), 'base64'));
      } else if (/^[0-9a-fA-F]{64}$/.test(raw)) {
        hex = raw;
      }
      if (/^[0-9a-fA-F]{64}$/.test(hex)) {
        return Buffer.from(hex, 'hex');
      }
    } catch {
      // Unreadable/corrupt key file
    }
    return null;
  }

  public getOrCreateKey(): Buffer {
    if (this.keyCache && this.hasKey()) {
      return this.keyCache;
    }
    this.keyCache = null;

    const canEncrypt = Boolean(safeStorage && typeof safeStorage.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable());
    const existing = this.readExistingKey(canEncrypt);
    if (existing) {
      this.keyCache = existing;
      return existing;
    }

    const newKey = crypto.randomBytes(32);
    try {
      fs.mkdirSync(path.dirname(this.keyPath), { recursive: true });
      const stored = canEncrypt
        ? 'enc:' + safeStorage.encryptString(newKey.toString('hex')).toString('base64')
        : newKey.toString('hex');
      fs.writeFileSync(this.keyPath, stored, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      this.keyCache = newKey;
      return newKey;
    } catch (err: any) {
      if (err && err.code === 'EEXIST') {
        const raced = this.readExistingKey(canEncrypt);
        if (raced) {
          this.keyCache = raced;
          return raced;
        }
      }
      // Fall back to non-exclusive overwrite if corrupt/unreadable
      try {
        const stored = canEncrypt
          ? 'enc:' + safeStorage.encryptString(newKey.toString('hex')).toString('base64')
          : newKey.toString('hex');
        fs.writeFileSync(this.keyPath, stored, { encoding: 'utf8', mode: 0o600 });
      } catch {
        // Best-effort persistence
      }
    }
    this.keyCache = newKey;
    return newKey;
  }

  public signPayload(payload: string): string {
    return crypto.createHmac('sha256', this.getOrCreateKey()).update(payload).digest('hex');
  }

  public verifyHmacHex(expectedHex: string, actualHex: string | undefined): boolean {
    if (!actualHex || typeof actualHex !== 'string') return false;
    try {
      const a = Buffer.from(expectedHex, 'hex');
      const b = Buffer.from(actualHex, 'hex');
      if (a.length !== b.length || a.length === 0) return false;
      return crypto.timingSafeEqual(a, b);
    } catch {
      return false;
    }
  }

  public verifyPayloadSignature(payload: string, sigHex: string | undefined): boolean {
    if (!this.hasKey()) return false;
    return this.verifyHmacHex(this.signPayload(payload), sigHex);
  }
}
