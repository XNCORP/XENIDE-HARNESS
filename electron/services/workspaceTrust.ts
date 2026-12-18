// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import * as fs from 'fs';
import * as path from 'path';
import { canonicalizePath, isStrictlyInside } from '../agent/permissionPolicy';
import { getConfigSigner } from './configSigner';

const TRUST_FILE_NAME = 'trusted_workspaces.json';

function getTrustFilePath(userDataPath: string): string {
  return path.join(userDataPath, TRUST_FILE_NAME);
}

function readTrustedSet(userDataPath: string): Set<string> {
  const filePath = getTrustFilePath(userDataPath);
  try {
    if (!fs.existsSync(filePath)) return new Set();
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!Array.isArray(parsed?.trusted)) return new Set();
    const items = parsed.trusted.filter((p: unknown): p is string => typeof p === 'string').sort();
    const signer = getConfigSigner(userDataPath);
    if (!signer.verifyPayloadSignature(JSON.stringify(items), parsed._hmac)) {
      console.warn('WorkspaceTrust: trusted_workspaces.json signature invalid or missing; treating all workspaces as untrusted.');
      return new Set();
    }
    return new Set(items);
  } catch {
    // Ignore corrupt trust file and fail closed (untrusted)
  }
  return new Set();
}

export function isWorkspaceTrusted(userDataPath: string, workspacePath: string): boolean {
  if (!userDataPath || !workspacePath) return false;
  const canonicalWs = canonicalizePath(workspacePath, path.dirname(workspacePath));
  const trusted = readTrustedSet(userDataPath);
  return trusted.has(canonicalWs);
}

export function setWorkspaceTrusted(userDataPath: string, workspacePath: string, trusted: boolean): void {
  if (!userDataPath || !workspacePath) return;
  const canonicalWs = canonicalizePath(workspacePath, path.dirname(workspacePath));
  const set = readTrustedSet(userDataPath);
  if (trusted) {
    set.add(canonicalWs);
  } else {
    set.delete(canonicalWs);
  }
  const items = Array.from(set).sort();
  const signer = getConfigSigner(userDataPath);
  const hmac = signer.signPayload(JSON.stringify(items));
  const filePath = getTrustFilePath(userDataPath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify({ trusted: items, _hmac: hmac }, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

export function safeReadTrustedFile(
  filePath: string,
  rootDir: string,
  maxBytes: number
): { content: string | null; truncated: boolean; skippedReason?: string } {
  try {
    const lst = fs.lstatSync(filePath);
    if (lst.isSymbolicLink() || !lst.isFile()) {
      return { content: null, truncated: false, skippedReason: 'symlink_or_nonfile_rejected' };
    }
    const realFile = canonicalizePath(fs.realpathSync(filePath), rootDir);
    const realRoot = canonicalizePath(fs.realpathSync(rootDir), path.dirname(rootDir));
    if (!isStrictlyInside(realRoot, realFile)) {
      return { content: null, truncated: false, skippedReason: 'escapes_root_boundary' };
    }
    const buf = fs.readFileSync(realFile);
    if (buf.length > maxBytes) {
      const sliced = buf.subarray(0, maxBytes).toString('utf8');
      return {
        content: sliced + `\n[truncated at ${Math.round(maxBytes / 1024)}KB]`,
        truncated: true,
      };
    }
    return { content: buf.toString('utf8'), truncated: false };
  } catch {
    return { content: null, truncated: false, skippedReason: 'unreadable' };
  }
}
