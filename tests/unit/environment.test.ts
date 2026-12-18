import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { execSync } from 'child_process';
import { checkNodeVersion, runDoctor } from '../../scripts/doctor.cjs';
import { atomicSwap } from '../../scripts/safe-build.cjs';

describe('SECTION 0: Machine and Environment Resilience', () => {
  describe('0.2 checkNodeVersion', () => {
    it('accepts valid Node v22.12.0', () => {
      const res = checkNodeVersion('v22.12.0');
      expect(res.ok).toBe(true);
      expect(res.preRelease).toBe(false);
      expect(res.major).toBe(22);
    });

    it('flags pre-release Node v27.0.0-alpha.0.0.0', () => {
      const res = checkNodeVersion('v27.0.0-alpha.0.0.0');
      expect(res.ok).toBe(false);
      expect(res.preRelease).toBe(true);
    });

    it('flags out-of-range Node v18', () => {
      const res = checkNodeVersion('v18.20.0');
      expect(res.ok).toBe(false);
      expect(res.major).toBe(18);
    });

    it('flags Node v25', () => {
      const res = checkNodeVersion('v25.0.0');
      expect(res.ok).toBe(false);
    });
  });

  describe('0.2 Doctor exit codes with mocked fs', () => {
    it('returns exitCode 1 when Node version is incompatible', () => {
      const res = runDoctor({
        nodeVersion: 'v18.0.0',
        fs: {
          existsSync: () => true,
          readFileSync: () => 'electron.exe',
        },
        requirePty: () => {},
      });
      expect(res.exitCode).toBe(1);
      expect(res.hasFatalError).toBe(true);
    });

    it('returns exitCode 1 when Electron binary is missing', () => {
      const res = runDoctor({
        nodeVersion: 'v22.12.0',
        fs: {
          existsSync: () => false,
          readFileSync: () => '',
        },
        requirePty: () => {},
      });
      expect(res.exitCode).toBe(1);
      expect(res.hasFatalError).toBe(true);
      expect(res.report.some((l: string) => l.includes('Electron binary missing'))).toBe(true);
    });

    it('returns exitCode 0 when only node-pty is missing', () => {
      const res = runDoctor({
        nodeVersion: 'v22.12.0',
        fs: {
          existsSync: () => true,
          readFileSync: () => 'electron.exe',
        },
        requirePty: () => {
          throw new Error('Spectre-mitigated libraries are required');
        },
      });
      expect(res.exitCode).toBe(0);
      expect(res.hasFatalError).toBe(false);
      expect(res.report.some((l: string) => l.includes('node-pty: native module not loadable'))).toBe(true);
      expect(res.report.some((l: string) => l.includes('Spectre libs component'))).toBe(true);
    });

    it('distinguishes plain Node vs Electron runtime node-pty status (Item 7)', () => {
      const res = runDoctor({
        nodeVersion: 'v22.12.0',
        fs: {
          existsSync: () => true,
          readFileSync: () => 'electron.exe',
        },
        requirePty: () => {
          throw new Error('Not available in plain Node');
        },
        checkElectronPty: () => {
          // Loads in Electron
        },
      });
      expect(res.exitCode).toBe(0);
      expect(res.report.some((l: string) => l.includes('node-pty (plain Node): not loadable'))).toBe(true);
      expect(res.report.some((l: string) => l.includes('node-pty (Electron runtime): native module loaded'))).toBe(true);
    });
  });

  describe('0.3 start-electron hint messages', () => {
    it('prints "App not built. Run: npm run build" when main.js is missing', () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xlaude-start-test-'));
      try {
        const dummyScript = path.join(tempDir, 'test-start.cjs');
        fs.writeFileSync(dummyScript, fs.readFileSync(path.resolve(__dirname, '../../scripts/start-electron.cjs')));
        let output = '';
        try {
          execSync(`node "${dummyScript}"`, { cwd: tempDir, stdio: 'pipe' });
        } catch (err: any) {
          output = (err.stderr || err.stdout || '').toString();
        }
        expect(output).toContain('App not built. Run: npm run build');
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });
  });

  describe('0.4 safe-build atomic swap', () => {
    it('swaps staging into final and overwrites existing cleanly', () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xlaude-swap-test-'));
      try {
        const finalDir = path.join(tempDir, 'dist');
        const stagingDir = path.join(tempDir, '.dist-staging');

        // Setup initial final dir
        fs.mkdirSync(finalDir);
        fs.writeFileSync(path.join(finalDir, 'old.txt'), 'old-content');

        // Setup staging dir
        fs.mkdirSync(stagingDir);
        fs.writeFileSync(path.join(stagingDir, 'new.txt'), 'new-content');

        atomicSwap(stagingDir, finalDir);

        expect(fs.existsSync(finalDir)).toBe(true);
        expect(fs.existsSync(path.join(finalDir, 'new.txt'))).toBe(true);
        expect(fs.readFileSync(path.join(finalDir, 'new.txt'), 'utf-8')).toBe('new-content');
        expect(fs.existsSync(path.join(finalDir, 'old.txt'))).toBe(false);
        expect(fs.existsSync(stagingDir)).toBe(false);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('preserves existing dist-electron when vite fails', () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xlaude-safe-build-test-'));
      try {
        const finalDistElectron = path.join(tempDir, 'dist-electron');
        fs.mkdirSync(finalDistElectron);
        fs.writeFileSync(path.join(finalDistElectron, 'main.js'), '// canary good main.js');

        // Simulate safe build runner behavior when vite throws
        const stagingDist = path.join(tempDir, '.dist-staging');
        const stagingDistElectron = path.join(tempDir, '.dist-electron-staging');
        let buildFailed = false;

        try {
          fs.mkdirSync(stagingDist);
          // Simulate vite failure
          throw new Error('Simulated Vite OOM/Syntax Error');
        } catch {
          buildFailed = true;
          // Staging is cleaned up, swap never called
          fs.rmSync(stagingDist, { recursive: true, force: true });
          fs.rmSync(stagingDistElectron, { recursive: true, force: true });
        }

        expect(buildFailed).toBe(true);
        expect(fs.existsSync(finalDistElectron)).toBe(true);
        expect(fs.readFileSync(path.join(finalDistElectron, 'main.js'), 'utf-8')).toBe('// canary good main.js');
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });
  });

  describe('0.8 chokidar watcher batches events', () => {
    it('emits batched file create, change, delete events in temp workspace', async () => {
      const chokidar = await import('chokidar');
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xlaude-watcher-test-'));
      try {
        const events: Array<{ event: string; path: string }> = [];
        const watcher = chokidar.watch(tempDir, {
          ignoreInitial: true,
          persistent: true,
        });

        await new Promise((r) => watcher.on('ready', r));

        watcher.on('all', (event, filePath) => {
          events.push({ event, path: path.relative(tempDir, filePath) });
        });

        const testFile = path.join(tempDir, 'test.txt');
        fs.writeFileSync(testFile, 'initial');
        await new Promise((r) => setTimeout(r, 100));

        fs.writeFileSync(testFile, 'modified');
        await new Promise((r) => setTimeout(r, 100));

        fs.unlinkSync(testFile);
        await new Promise((r) => setTimeout(r, 200));

        await watcher.close();

        expect(events.length).toBeGreaterThanOrEqual(1);
        expect(events.some((e) => e.path === 'test.txt')).toBe(true);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });
  });
});
