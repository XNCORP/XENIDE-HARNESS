// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const distFinal = path.join(root, 'dist');
const distElectronFinal = path.join(root, 'dist-electron');

const distStaging = path.join(root, '.dist-staging');
const distElectronStaging = path.join(root, '.dist-electron-staging');
const buildTmpDir = path.join(root, '.build-tmp');

function safeRm(dir) {
  try {
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  } catch {}
}

function atomicSwap(stagingDir, targetDir) {
  const backupDir = targetDir + '-old-' + Date.now();
  let hasOld = false;
  if (fs.existsSync(targetDir)) {
    fs.renameSync(targetDir, backupDir);
    hasOld = true;
  }
  try {
    fs.renameSync(stagingDir, targetDir);
    if (hasOld) {
      safeRm(backupDir);
    }
  } catch (err) {
    if (hasOld && !fs.existsSync(targetDir)) {
      try {
        fs.renameSync(backupDir, targetDir);
      } catch {}
    }
    throw err;
  }
}

function runBuild() {
  safeRm(distStaging);
  safeRm(distElectronStaging);
  safeRm(buildTmpDir);
  fs.mkdirSync(buildTmpDir, { recursive: true });

  const isWin = process.platform === 'win32';
  const npxCmd = isWin ? 'npx.cmd' : 'npx';
  const env = {
    ...process.env,
    TEMP: buildTmpDir,
    TMP: buildTmpDir,
    NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --max-old-space-size=4096`.trim(),
  };

  try {
    console.log('[safe-build] 1/3 Checking renderer types (tsc)...');
    execSync(`${npxCmd} tsc`, { cwd: root, stdio: 'inherit', env });

    console.log('[safe-build] 2/3 Building renderer bundle to staging (vite)...');
    execSync(`${npxCmd} vite build --outDir "${distStaging}"`, { cwd: root, stdio: 'inherit', env });

    console.log('[safe-build] 3/3 Building electron to staging (tsc)...');
    execSync(`${npxCmd} tsc -p tsconfig.electron.json --outDir "${distElectronStaging}"`, { cwd: root, stdio: 'inherit', env });

    console.log('[safe-build] Swapping build artifacts into place...');
    const distBackup = distFinal + '-old-' + Date.now();
    let hadDist = false;
    if (fs.existsSync(distFinal)) {
      fs.renameSync(distFinal, distBackup);
      hadDist = true;
    }
    try {
      fs.renameSync(distStaging, distFinal);
      atomicSwap(distElectronStaging, distElectronFinal);
      if (hadDist) {
        safeRm(distBackup);
      }
    } catch (swapErr) {
      if (!fs.existsSync(distStaging) && fs.existsSync(distFinal)) {
        try { fs.renameSync(distFinal, distStaging); } catch {}
      }
      if (hadDist && !fs.existsSync(distFinal) && fs.existsSync(distBackup)) {
        try { fs.renameSync(distBackup, distFinal); } catch {}
      }
      throw swapErr;
    }

    console.log('[safe-build] Build completed successfully.');
  } catch (err) {
    console.error('[safe-build] Build failed! Preserving existing dist and dist-electron directories.');
    safeRm(distStaging);
    safeRm(distElectronStaging);
    safeRm(buildTmpDir);
    process.exit(1);
  }
  safeRm(buildTmpDir);
}

if (require.main === module) {
  runBuild();
}

module.exports = {
  runBuild,
  atomicSwap,
};
