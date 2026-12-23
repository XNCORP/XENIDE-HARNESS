import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

describe('Section F: Packaging and Quality', () => {
  const rootDir = path.resolve(__dirname, '../..');
  const packageJsonPath = path.join(rootDir, 'package.json');
  const readmePath = path.join(rootDir, 'README.md');

  it('F1: package.json has required build configuration', () => {
    const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));

    expect(pkg.build).toBeDefined();
    expect(pkg.build.appId).toBe('com.xenon.xenide');
    expect(pkg.build.productName).toBe('XENIDE');
    expect(pkg.build.asar).toBe(true);
    expect(pkg.build.asarUnpack).toContain('**/node_modules/node-pty/**');
    expect(pkg.build.directories?.output).toBe('output/build');
    expect(pkg.build.files).toContain('dist/**/*');
    expect(pkg.build.files).toContain('dist-electron/**/*');
    expect(pkg.build.npmRebuild).toBe(false);
    expect(pkg.build.win?.target).toContain('nsis');
    expect(pkg.build.win?.target).toContain('portable');
    expect(pkg.build.nsis?.oneClick).toBe(false);
    expect(pkg.build.nsis?.allowToChangeInstallationDirectory).toBe(true);
    expect(pkg.build.nsis?.createDesktopShortcut).toBe(true);

    expect(pkg.scripts['electron:build']).toBe('npm run build && electron-builder');
    expect(pkg.scripts['lint']).toBe('tsc --noEmit && tsc -p tsconfig.electron.json --noEmit && eslint .');
  });

  it('F3: README contains no paywall or cloud auth bypass claims', () => {
    const readme = fs.readFileSync(readmePath, 'utf8').toLowerCase();

    expect(readme).not.toContain('paywall');
    expect(readme).not.toContain('bypass cloud auth');
    expect(readme).not.toContain('bypasses cloud auth');
  });

  it('F3: README lists all 10 agent tools accurately', () => {
    const readme = fs.readFileSync(readmePath, 'utf8');
    const expectedTools = [
      'read_file',
      'write_file',
      'edit_file',
      'list_dir',
      'run_command',
      'grep',
      'glob',
      'multi_edit',
      'todo_write',
      'web_fetch',
    ];

    for (const tool of expectedTools) {
      expect(readme).toContain(`\`${tool}\``);
    }
  });

  it('F3: README contains accurate descriptions for models, MCP, terminal fallback, checkpoints, and XENIDE branding', () => {
    const readme = fs.readFileSync(readmePath, 'utf8');

    expect(readme).toContain('Anthropic');
    expect(readme).toContain('OpenAI');
    expect(readme).toContain('Ollama');
    expect(readme).toContain('OpenRouter');

    expect(readme).toContain('Model Context Protocol');
    expect(readme).toContain('fallback');
    expect(readme).toContain('Checkpoints');
    expect(readme).toContain('XENIDE');
  });

  const hasWinUnpacked = fs.existsSync(path.join(rootDir, 'output', 'build', 'win-unpacked'));
  it.skipIf(!hasWinUnpacked)('F2: electron-builder unpacked output exists', () => {
    const unpackedExe = path.join(rootDir, 'output', 'build', 'win-unpacked', 'XENIDE.exe');
    const legacyExe = path.join(rootDir, 'output', 'build', 'win-unpacked', 'X-CODE.exe');
    expect(fs.existsSync(unpackedExe) || fs.existsSync(legacyExe)).toBe(true);
  });

  const releasePortableExe = path.join(rootDir, 'output', 'release', 'XENIDE.exe');
  const releaseInstallerExe = path.join(rootDir, 'output', 'release', 'XENIDE-Setup.exe');
  const hasWinReleaseExes =
    process.platform === 'win32' &&
    fs.existsSync(releasePortableExe) &&
    fs.existsSync(releaseInstallerExe);

  it.skipIf(!hasWinReleaseExes)(
    'F2b: packaged Windows executables do not carry Low Mandatory Level',
    () => {
      const { execFileSync } = require('child_process');
      for (const exePath of [releasePortableExe, releaseInstallerExe]) {
        const acl = execFileSync('icacls', [exePath], { encoding: 'utf8' });
        expect(acl).not.toMatch(/Low Mandatory Level/i);
        expect(acl).toMatch(/Medium Mandatory Level/i);
      }
    }
  );

  it('F4: all external runtime modules imported in electron/ are declared in dependencies', () => {
    const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
    const builtins = new Set(require('module').builtinModules.concat(['electron']));
    const prodDeps = new Set(
      Object.keys(pkg.dependencies || {}).concat(Object.keys(pkg.optionalDependencies || {}))
    );

    function scan(dir: string): string[] {
      const list = fs.readdirSync(dir, { withFileTypes: true });
      let res: string[] = [];
      for (const d of list) {
        const p = path.join(dir, d.name);
        if (d.isDirectory()) {
          res = res.concat(scan(p));
        } else if (d.name.endsWith('.ts') && !d.name.endsWith('.d.ts')) {
          const txt = fs.readFileSync(p, 'utf8');
          const importRe =
            /(?:import\s+(?:[\s\S]*?from\s+)?['"]([^'"]+)['"])|(?:require\(['"]([^'"]+)['"]\))/g;
          let m: RegExpExecArray | null;
          while ((m = importRe.exec(txt)) !== null) {
            const mod = m[1] || m[2];
            if (!mod.startsWith('.')) {
              const base = mod.startsWith('@')
                ? mod.split('/').slice(0, 2).join('/')
                : mod.split('/')[0];
              res.push(base);
            }
          }
        }
      }
      return res;
    }

    const electronDir = path.join(rootDir, 'electron');
    const allExternal = Array.from(new Set(scan(electronDir)));
    const missing = allExternal.filter((x) => !builtins.has(x) && !prodDeps.has(x));

    expect(missing).toEqual([]);
  });
});
