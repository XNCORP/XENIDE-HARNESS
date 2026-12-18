// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

/**
 * electron-builder `afterPack` hook for Windows builds.
 *
 * Calls `fixTreeIntegrity(context.appOutDir)` from `fix-win-integrity.cjs`, which
 * recursively resets the Windows Mandatory Integrity Level (`icacls <path> /setintegritylevel Medium`)
 * on all `.exe`, `.dll`, and `.node` binaries inside the packed output directory.
 *
 * Why: archives/build staging folders created under temp or sandboxed tokens can carry
 * Low Integrity ACLs into `win-unpacked/`, causing Chromium/Electron child processes,
 * native `.node` addons (like node-pty), or packaged installers to fail at runtime on Windows.
 */
const { fixTreeIntegrity } = require('./fix-win-integrity.cjs');

async function afterPack(context) {
  if (context && context.electronPlatformName === 'win32' && context.appOutDir) {
    fixTreeIntegrity(context.appOutDir);
  }
}

module.exports = afterPack;
module.exports.default = afterPack;
