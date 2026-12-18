// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

const fs = require('fs');
const path = require('path');
const cp = require('child_process');

function checkNodeVersion(v) {
  if (!v || typeof v !== 'string') {
    return { ok: false, reason: 'Invalid version string', preRelease: false };
  }
  const clean = v.trim().replace(/^v/, '');
  const isPreRelease = clean.includes('-');
  const parts = clean.split('.');
  const major = parseInt(parts[0], 10);

  if (isNaN(major)) {
    return { ok: false, reason: `Unparseable version: ${v}`, preRelease: isPreRelease };
  }

  if (isPreRelease) {
    return { ok: false, reason: `Pre-release version not allowed: ${v}`, preRelease: true, major };
  }

  if (major < 20 || major >= 25) {
    return { ok: false, reason: `Node version ${v} out of range (>=20 <25 required)`, preRelease: false, major };
  }

  return { ok: true, version: clean, major, preRelease: false };
}

function runDoctor(options = {}) {
  const root = options.root || path.resolve(__dirname, '..');
  const nodeVersion = options.nodeVersion || process.version;
  const fsModule = options.fs || fs;

  let hasFatalError = false;
  const report = [];

  // 1. Check Node
  const nodeCheck = checkNodeVersion(nodeVersion);
  if (!nodeCheck.ok) {
    hasFatalError = true;
    report.push(`[FAIL] Node: ${nodeVersion} (${nodeCheck.reason})`);
    report.push(`       Fix command: nvm install 22.12.0 && nvm use 22.12.0`);
  } else {
    report.push(`[OK]   Node: ${nodeVersion} (compatible >=20 <25)`);
  }

  // 2. Check Electron
  const electronDir = path.join(root, 'node_modules', 'electron');
  const pathTxt = path.join(electronDir, 'path.txt');
  const defaultExeName = process.platform === 'win32'
    ? 'electron.exe'
    : process.platform === 'darwin'
      ? 'Electron.app/Contents/MacOS/Electron'
      : 'electron';
  let electronExeName = defaultExeName;
  let pathTxtExists = false;
  try {
    if (fsModule.existsSync(pathTxt)) {
      pathTxtExists = true;
      electronExeName = fsModule.readFileSync(pathTxt, 'utf-8').trim() || defaultExeName;
    }
  } catch {}

  const distExe = path.join(electronDir, 'dist', electronExeName);
  let distExeExists = false;
  try {
    if (fsModule.existsSync(distExe)) {
      distExeExists = true;
    }
  } catch {}

  if (!pathTxtExists || !distExeExists) {
    hasFatalError = true;
    report.push(`[FAIL] Electron binary missing (path.txt: ${pathTxtExists ? 'found' : 'missing'}, dist/${electronExeName}: ${distExeExists ? 'found' : 'missing'})`);
    report.push(`       Fix command 1: node node_modules\\electron\\install.js`);
    report.push(`       Fix command 2: set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ && node node_modules\\electron\\install.js`);
  } else {
    report.push(`[OK]   Electron: binary present at ${path.relative(root, distExe)}`);
  }

  // 3. Check node-pty in plain Node
  let nodePtyOk = false;
  let nodePtyErr = null;
  try {
    if (options.requirePty) {
      options.requirePty();
      nodePtyOk = true;
    } else {
      require('node-pty');
      nodePtyOk = true;
    }
  } catch (err) {
    nodePtyErr = err;
  }

  // 4. Check node-pty in Electron runtime (via ELECTRON_RUN_AS_NODE=1)
  let electronPtyOk = false;
  let electronPtyErr = null;
  if (options.checkElectronPty) {
    try {
      options.checkElectronPty();
      electronPtyOk = true;
    } catch (err) {
      electronPtyErr = err.message;
    }
  } else if (options.requirePty) {
    electronPtyOk = nodePtyOk;
    electronPtyErr = nodePtyErr ? nodePtyErr.message : null;
  } else if (distExeExists) {
    try {
      const checkCode = 'try { require("node-pty"); process.exit(0); } catch(e) { console.error(e.message); process.exit(1); }';
      const checkRes = cp.spawnSync(distExe, ['-e', checkCode], {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        encoding: 'utf8',
        windowsHide: true,
      });
      if (checkRes.status === 0) {
        electronPtyOk = true;
      } else {
        electronPtyErr = (checkRes.stderr || checkRes.stdout || '').trim() || `Exit code ${checkRes.status}`;
      }
    } catch (err) {
      electronPtyErr = err.message;
    }
  } else {
    electronPtyErr = 'Electron binary missing';
  }

  // Report node-pty status
  report.push(`[${nodePtyOk ? 'OK' : 'WARN'}]   node-pty (plain Node): ${nodePtyOk ? 'native module loaded' : `not loadable (${nodePtyErr ? nodePtyErr.message : 'unspecified error'})`}`);
  report.push(`[${electronPtyOk ? 'OK' : 'WARN'}]   node-pty (Electron runtime): ${electronPtyOk ? 'native module loaded' : `not loadable (${electronPtyErr || 'failed'})`}`);

  if (!nodePtyOk || !electronPtyOk) {
    report.push(`[WARN] node-pty: native module not loadable in ${!nodePtyOk && !electronPtyOk ? 'both environments' : !nodePtyOk ? 'plain Node' : 'Electron runtime'}`);
    report.push(`       Fix command: npx @electron/rebuild -f -w node-pty`);
    report.push(`       Spectre libs component: Microsoft.VisualStudio.Component.VC.Runtimes.x86.x64.Spectre`);
  }

  return {
    hasFatalError,
    exitCode: hasFatalError ? 1 : 0,
    report,
  };
}

if (require.main === module) {
  const res = runDoctor();
  console.log('=== Xlaude Environment Doctor ===');
  res.report.forEach(line => console.log(line));
  console.log('=================================');
  process.exit(res.exitCode);
}

module.exports = {
  checkNodeVersion,
  runDoctor,
};
