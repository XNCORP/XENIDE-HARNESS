// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const noticesPath = path.join(rootDir, 'THIRD_PARTY_NOTICES.md');
const lockPath = path.join(rootDir, 'package-lock.json');

const DISALLOWED_PATTERNS = [
  /\bAGPL\b/i,
  /\bSSPL\b/i,
  /\bUNKNOWN\b/i,
  /\bCUSTOM\b/i,
];

function isDisallowedLicense(lic) {
  if (!lic || typeof lic !== 'string') return true;
  if (DISALLOWED_PATTERNS.some((re) => re.test(lic))) return true;
  // Disallow standalone GPL (without permissive OR option like "MIT OR GPL")
  if (/\bGPL\b/i.test(lic) && !/\bOR\b/i.test(lic)) return true;
  if (/\bGPL-/i.test(lic) && !/\bOR\b/i.test(lic)) return true;
  return false;
}

function normalizeRepoUrl(repo) {
  if (!repo) return '';
  let raw = typeof repo === 'string' ? repo : repo.url || '';
  raw = raw.replace(/^git\+/, '').replace(/\.git$/, '');
  if (raw.startsWith('git://github.com/')) raw = raw.replace('git://', 'https://');
  if (raw.startsWith('ssh://git@github.com/')) raw = raw.replace('ssh://git@github.com/', 'https://github.com/');
  if (/^[\w.-]+\/[\w.-]+$/.test(raw)) raw = `https://github.com/${raw}`;
  return raw;
}

function findLicenseText(pkgDir) {
  if (!fs.existsSync(pkgDir)) return null;
  const candidates = fs.readdirSync(pkgDir).filter((f) => /^(LICENSE|LICENCE|COPYING)(\.(md|txt|markdown))?$/i.test(f));
  if (candidates.length === 0) return null;
  const raw = fs.readFileSync(path.join(pkgDir, candidates[0]), 'utf8').trim();
  return raw.replace(/\r\n/g, '\n');
}

const BUNDLED_RENDERER_ROOTS = [
  '@monaco-editor/react',
  '@xterm/addon-fit',
  '@xterm/xterm',
  'highlight.js',
  'lucide-react',
  'monaco-editor',
  'react',
  'react-dom',
  'react-markdown',
  'rehype-highlight',
  'remark-gfm',
];

function resolvePkgLockKey(pkgs, parentKey, depName) {
  let cursor = parentKey;
  while (cursor) {
    const candidate = `${cursor}/node_modules/${depName}`;
    if (pkgs[candidate]) return candidate;
    const idx = cursor.lastIndexOf('/node_modules/');
    cursor = idx > 0 ? cursor.slice(0, idx) : '';
  }
  const top = `node_modules/${depName}`;
  return pkgs[top] ? top : null;
}

function collectProdPackages() {
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  const pkgs = lock.packages || {};
  const rootPkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const seedNames = [
    ...Object.keys(rootPkg.dependencies || {}),
    ...Object.keys(rootPkg.optionalDependencies || {}),
    ...BUNDLED_RENDERER_ROOTS,
  ];

  const visitedKeys = new Set();
  const queue = [];
  for (const name of seedNames) {
    const k = `node_modules/${name}`;
    if (pkgs[k] && !visitedKeys.has(k)) {
      visitedKeys.add(k);
      queue.push(k);
    }
  }

  while (queue.length > 0) {
    const key = queue.shift();
    const meta = pkgs[key];
    if (!meta) continue;
    const subDeps = {
      ...(meta.dependencies || {}),
      ...(meta.optionalDependencies || {}),
    };
    for (const depName of Object.keys(subDeps)) {
      const resolved = resolvePkgLockKey(pkgs, key, depName);
      if (resolved && !visitedKeys.has(resolved)) {
        visitedKeys.add(resolved);
        queue.push(resolved);
      }
    }
  }

  const map = new Map();
  for (const key of visitedKeys) {
    const meta = pkgs[key];
    if (!meta) continue;

    // Extract package name from last node_modules/ segment
    const idx = key.lastIndexOf('node_modules/');
    const name = key.slice(idx + 'node_modules/'.length);
    const version = meta.version || '';
    const pkgDir = path.join(rootDir, key);
    let license = typeof meta.license === 'string' ? meta.license : '';
    let repoUrl = '';

    const pkgJsonPath = path.join(pkgDir, 'package.json');
    if (fs.existsSync(pkgJsonPath)) {
      try {
        const pj = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
        if (!license) {
          if (typeof pj.license === 'string') license = pj.license;
          else if (pj.license && typeof pj.license.type === 'string') license = pj.license.type;
        }
        repoUrl = normalizeRepoUrl(pj.repository);
      } catch {
        // ignore malformed package.json
      }
    }

    if (isDisallowedLicense(license)) {
      throw new Error(`Disallowed or missing license "${license}" on production package ${name}@${version}`);
    }

    const dedupeKey = `${name}@${version}`;
    if (!map.has(dedupeKey)) {
      map.set(dedupeKey, {
        name,
        version,
        license: license || 'UNKNOWN',
        repository: repoUrl,
        pkgDir,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

export function generateNoticesMarkdown() {
  const packages = collectProdPackages();
  const licenseCounts = {};
  const sampleTextByLicense = new Map();

  for (const p of packages) {
    licenseCounts[p.license] = (licenseCounts[p.license] || 0) + 1;
    if (!sampleTextByLicense.has(p.license)) {
      const txt = findLicenseText(p.pkgDir);
      if (txt) sampleTextByLicense.set(p.license, { pkg: `${p.name}@${p.version}`, text: txt });
    }
  }

  const lines = [
    '# Third-Party Notices',
    '',
    'XENIDE includes open-source software components from third parties. Production and bundled renderer dependencies are listed below. No GPL, AGPL, SSPL, unknown, or custom-licensed production dependencies are included.',
    '',
    '## Runtime & Native Bundled Components',
    '',
    '- **Electron & Chromium**: Packaged builds ship `LICENSE.electron.txt` and `LICENSES.chromium.html` in the application root directory alongside `XENIDE.exe`.',
    '- **Lucide Icons** (`lucide-react`): ISC License.',
    '- **VS Code Codicons** (bundled via `monaco-editor`): MIT / CC-BY-4.0.',
    '- **Typography**: Uses OS-provided system sans-serif and monospace font stacks (no third-party font binaries bundled).',
    '',
    '## License Summary',
    '',
    `Total production & bundled renderer packages: **${packages.length}**`,
    '',
    '| License | Count |',
    '| :--- | ---: |',
    ...Object.entries(licenseCounts)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([lic, count]) => `| ${lic} | ${count} |`),
    '',
    '## Production & Bundled Renderer Dependencies',
    '',
    '| Package | Version | License | Repository |',
    '| :--- | :--- | :--- | :--- |',
    ...packages.map((p) => `| ${p.name} | ${p.version} | ${p.license} | ${p.repository || '-'} |`),
    '',
    '## Full License Texts (Per Unique License)',
    '',
  ];

  for (const lic of Array.from(sampleTextByLicense.keys()).sort()) {
    const sample = sampleTextByLicense.get(lic);
    lines.push(`### ${lic}`);
    lines.push('');
    lines.push(`Representative text (from \`${sample.pkg}\`):`);
    lines.push('');
    lines.push('```text');
    lines.push(sample.text);
    lines.push('```');
    lines.push('');
  }

  return lines.join('\n').replace(/\r\n/g, '\n');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const isCheck = process.argv.includes('--check');
  const generated = generateNoticesMarkdown();
  if (isCheck) {
    const existing = fs.existsSync(noticesPath)
      ? fs.readFileSync(noticesPath, 'utf8').replace(/\r\n/g, '\n')
      : '';
    if (existing !== generated) {
      console.error('THIRD_PARTY_NOTICES.md is out of date. Run: node scripts/generate-notices.mjs');
      process.exit(1);
    }
    console.log('THIRD_PARTY_NOTICES.md is up to date.');
  } else {
    fs.writeFileSync(noticesPath, generated, 'utf8');
    console.log(`Wrote ${noticesPath}`);
  }
}
