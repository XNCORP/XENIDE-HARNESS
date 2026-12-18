// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const BINARY_EXTS = new Set(['.exe', '.dll', '.node']);

function setMediumIntegrity(targetPath) {
  if (process.platform !== 'win32' || !targetPath || !fs.existsSync(targetPath)) {
    return false;
  }
  execFileSync('icacls', [targetPath, '/setintegritylevel', 'Medium'], {
    stdio: 'pipe',
  });
  return true;
}

function fixTreeIntegrity(dirPath) {
  if (process.platform !== 'win32' || !dirPath || !fs.existsSync(dirPath)) {
    return 0;
  }
  let fixed = 0;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      fixed += fixTreeIntegrity(full);
    } else if (entry.isFile() && BINARY_EXTS.has(path.extname(entry.name).toLowerCase())) {
      if (setMediumIntegrity(full)) fixed++;
    }
  }
  return fixed;
}

function fixOutputArtifacts(rootDir = path.resolve(__dirname, '..')) {
  if (process.platform !== 'win32') return 0;
  let fixed = 0;
  const dirs = [
    path.join(rootDir, 'output', 'build'),
    path.join(rootDir, 'output', 'release'),
  ];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isFile() && path.extname(entry.name).toLowerCase() === '.exe') {
        if (setMediumIntegrity(full)) fixed++;
      } else if (entry.isDirectory() && entry.name === 'win-unpacked') {
        fixed += fixTreeIntegrity(full);
      }
    }
  }
  return fixed;
}

async function afterAllArtifactBuild(buildResult) {
  if (process.platform === 'win32' && Array.isArray(buildResult?.artifactPaths)) {
    for (const p of buildResult.artifactPaths) {
      if (typeof p === 'string' && path.extname(p).toLowerCase() === '.exe') {
        setMediumIntegrity(p);
      }
    }
  }
  return [];
}

if (require.main === module) {
  const count = fixOutputArtifacts();
  console.log(`[fix-win-integrity] Set Medium integrity level on ${count} binary artifact(s).`);
}

module.exports = afterAllArtifactBuild;
module.exports.default = afterAllArtifactBuild;
module.exports.setMediumIntegrity = setMediumIntegrity;
module.exports.fixTreeIntegrity = fixTreeIntegrity;
module.exports.fixOutputArtifacts = fixOutputArtifacts;
