// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

function normalizeCmp(p: string): string {
  const norm = path.resolve(p).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? norm.toLowerCase() : norm;
}

function safeRealpath(p: string): string {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return path.resolve(p);
  }
}

function getAppUserDataPath(overridePath?: string): string | null {
  if (overridePath && typeof overridePath === 'string') return overridePath;
  if (process.env.XLAUDE_USER_DATA_DIR) return process.env.XLAUDE_USER_DATA_DIR;
  try {
    const electron = require('electron');
    if (electron && electron.app && typeof electron.app.getPath === 'function') {
      return electron.app.getPath('userData');
    }
  } catch {
    // Non-electron environment
  }
  return null;
}

export function isDangerousWorkspaceRoot(
  candidateDir: string,
  options?: { homeDir?: string; userDataPath?: string }
): boolean {
  if (!candidateDir || typeof candidateDir !== 'string') return true;
  const resolved = safeRealpath(path.resolve(candidateDir));
  const sep = process.platform === 'win32' ? '\\' : '/';
  const cmp = normalizeCmp(resolved);

  // Reject filesystem / drive roots (e.g. C:\ or /)
  const root = path.parse(resolved).root;
  if (cmp === normalizeCmp(root)) {
    return true;
  }

  // Reject user home directory itself AND its ancestors (e.g. C:\Users, /home, /Users)
  const homeResolved = safeRealpath(options?.homeDir || os.homedir());
  const homeCmp = normalizeCmp(homeResolved);
  if (cmp === homeCmp || homeCmp.startsWith(cmp + sep)) {
    return true;
  }

  // Reject .ssh and .aws directories anywhere in path
  const rawSegments = resolved.split(/[\\/]+/).filter(Boolean);
  for (const seg of rawSegments) {
    const s = process.platform === 'win32' ? seg.toLowerCase() : seg;
    if (s === '.ssh' || s === '.aws') {
      return true;
    }
  }

  // Reject AppData / Roaming / Local / LocalLow (allowing isolated subdirs under OS temp dir for tests)
  const sysTempCmp = normalizeCmp(safeRealpath(os.tmpdir()));
  if (cmp === sysTempCmp) {
    return true;
  }
  const appDataRoots = [
    normalizeCmp(safeRealpath(path.join(homeResolved, 'AppData'))),
    process.env.APPDATA ? normalizeCmp(safeRealpath(process.env.APPDATA)) : '',
    process.env.LOCALAPPDATA ? normalizeCmp(safeRealpath(process.env.LOCALAPPDATA)) : '',
  ].filter(Boolean);
  for (const adRoot of appDataRoots) {
    if (cmp === adRoot) return true;
    const exemptRealSysTemp = sysTempCmp.startsWith(adRoot + sep) && cmp.startsWith(sysTempCmp + sep);
    if (cmp.startsWith(adRoot + sep) && !exemptRealSysTemp) {
      return true;
    }
  }

  // Reject app userData directory, its ancestors (parents), and its descendants
  const udPath = getAppUserDataPath(options?.userDataPath);
  if (udPath) {
    const udCmp = normalizeCmp(safeRealpath(udPath));
    if (cmp === udCmp || cmp.startsWith(udCmp + sep) || udCmp.startsWith(cmp + sep)) {
      return true;
    }
  }

  if (process.platform === 'win32') {
    const sysRoot = normalizeCmp(process.env.SystemRoot || 'C:\\Windows');
    const progFiles = normalizeCmp(process.env.ProgramFiles || 'C:\\Program Files');
    const progFilesX86 = normalizeCmp(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)');
    const progData = normalizeCmp(process.env.ProgramData || 'C:\\ProgramData');
    const systemDirs = [sysRoot, progFiles, progFilesX86, progData].filter(Boolean);
    for (const sysDir of systemDirs) {
      if (cmp === sysDir || cmp.startsWith(sysDir + '\\')) {
        return true;
      }
    }
  } else {
    const unixSystemDirs = ['/bin', '/sbin', '/usr', '/etc', '/var', '/System', '/Library'];
    for (const sysDir of unixSystemDirs) {
      if (cmp === sysDir || cmp.startsWith(sysDir + '/')) {
        return true;
      }
    }
  }

  return false;
}

export function resolveXenideFileCandidate(targetPath: string): string | null {
  try {
    const st = fs.statSync(targetPath);
    let candidate: string | null = null;
    if (st.isDirectory()) {
      candidate = targetPath;
    } else if (st.isFile()) {
      const raw = fs.readFileSync(targetPath, 'utf8').trim();
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.workspacePath === 'string' && parsed.workspacePath.trim()) {
          candidate = parsed.workspacePath.trim();
        }
      } catch {
        // Not JSON; ignore file contents
      }
      if (!candidate) {
        candidate = path.dirname(targetPath);
      }
    }
    if (!candidate || !fs.existsSync(candidate)) return null;
    const candidateStat = fs.statSync(candidate);
    if (!candidateStat.isDirectory()) return null;
    const resolved = fs.realpathSync.native(candidate);
    if (isDangerousWorkspaceRoot(resolved)) {
      return null;
    }
    return resolved;
  } catch {
    return null;
  }
}

export async function confirmAndOpenExternalWorkspace(params: {
  targetPath: string;
  showDialog: (opts: {
    type: 'question';
    buttons: string[];
    defaultId: number;
    cancelId: number;
    title: string;
    message: string;
    detail: string;
  }) => Promise<{ response: number }>;
  onAccept: (resolvedPath: string) => void | boolean | { activated: boolean; reason?: string } | Promise<void | boolean | { activated: boolean; reason?: string }>;
}): Promise<{ opened: boolean; resolvedPath?: string; reason?: string }> {
  const resolvedPath = resolveXenideFileCandidate(params.targetPath);
  if (!resolvedPath) {
    return { opened: false, reason: 'Target path is missing, not a directory, or is a protected root/system/home folder.' };
  }

  const res = await params.showDialog({
    type: 'question',
    buttons: ['Cancel', 'Open Workspace'],
    defaultId: 0,
    cancelId: 0,
    title: 'Open External Workspace',
    message: `Open ${resolvedPath} as workspace?`,
    detail: `An external launch requested opening ${resolvedPath} as the active workspace.`,
  });

  if (res.response !== 1) {
    return { opened: false, resolvedPath, reason: 'Cancelled by user' };
  }

  const acceptRes = await params.onAccept(resolvedPath);
  if (acceptRes === false || (acceptRes && typeof acceptRes === 'object' && acceptRes.activated === false)) {
    const reason = acceptRes && typeof acceptRes === 'object' && acceptRes.reason ? acceptRes.reason : 'Activation rejected';
    return { opened: false, resolvedPath, reason };
  }
  return { opened: true, resolvedPath };
}
