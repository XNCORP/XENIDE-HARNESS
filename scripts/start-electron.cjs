// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

delete process.env.ELECTRON_RUN_AS_NODE;

const isDev = process.argv.includes('--dev');
if (isDev) {
  process.env.VITE_DEV_SERVER_URL = 'http://localhost:5173';
}

const repoRoot = path.resolve(__dirname, '..');
const mainJsPath = path.resolve(repoRoot, 'dist-electron', 'main.js');
if (!fs.existsSync(mainJsPath)) {
  console.error('App not built. Run: npm run build');
  process.exit(1);
}

let electronPath;
try {
  electronPath = require('electron');
  if (typeof electronPath !== 'string' || !fs.existsSync(electronPath)) {
    throw new Error('Electron binary not found');
  }
} catch (err) {
  console.error('Electron binary missing. Run: npm run doctor');
  process.exit(1);
}

const extraArgs = process.argv.slice(2).filter((a) => a !== '--dev');
const child = spawn(electronPath, ['.', ...extraArgs], {
  cwd: repoRoot,
  stdio: 'inherit',
  env: process.env,
});

child.on('exit', (code) => {
  process.exit(code ?? 0);
});

child.on('error', (err) => {
  console.error('Failed to start Electron:', err.message);
  process.exit(1);
});
