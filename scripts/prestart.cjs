// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const mainJs = path.join(root, 'dist-electron', 'main.js');
const indexHtml = path.join(root, 'dist', 'index.html');

if (!fs.existsSync(mainJs) || !fs.existsSync(indexHtml)) {
  console.log('Build artifacts missing (dist-electron/main.js or dist/index.html). Running build...');
  execSync('npm run build', { stdio: 'inherit', cwd: root, env: process.env });
}
