import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

describe('SECTION E: Build Size and Memory', () => {
  const root = path.resolve(__dirname, '../..');

  it('E1: Monaco trimming in src/monacoConfig.ts imports editor.api and only specified languages', () => {
    const configContent = fs.readFileSync(path.join(root, 'src/lib/monacoConfig.ts'), 'utf8');

    // Must import from editor.api, not the entire monaco-editor bundle
    expect(configContent).toContain("from 'monaco-editor/esm/vs/editor/editor.api'");
    expect(configContent).not.toMatch(/import\s+\*\s+as\s+monaco\s+from\s+'monaco-editor';/);

    // Must include the 11 specified languages
    const expectedLanguages = [
      'typescript',
      'javascript',
      'json',
      'css',
      'html',
      'markdown',
      'python',
      'shell',
      'yaml',
      'sql',
      'xml',
    ];
    for (const lang of expectedLanguages) {
      expect(configContent).toContain(lang);
    }

    // Must NOT import dropped workers (cssWorker, htmlWorker)
    expect(configContent).not.toContain('css.worker');
    expect(configContent).not.toContain('html.worker');

    // Kept workers: editor.worker, ts.worker, json.worker
    expect(configContent).toContain('editor.worker');
    expect(configContent).toContain('ts.worker');
    expect(configContent).toContain('json.worker');
  });

  it('E2: App.tsx code-splits IdeMode with React.lazy and Suspense skeleton fallback', () => {
    const appContent = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');

    // Must not statically import IdeMode
    expect(appContent).not.toMatch(/import\s+\{\s*IdeMode\s*\}\s+from\s+'\.\/components\/(ide\/)?IdeMode';/);

    // Must dynamically import IdeMode with lazy()
    expect(appContent).toContain('lazy(');
    expect(appContent).toMatch(/import\('\.\/components\/(ide\/)?IdeMode'\)/);

    // Must wrap IdeMode in Suspense with fallback
    expect(appContent).toContain('<Suspense fallback=');
    expect(appContent).toContain('IdeSkeleton');
  });

  it('E3: package.json build script configures 4GB heap cross-platform', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    expect(pkg.scripts.build).toContain('--max-old-space-size=4096');
  });

  const hasDistAssets = fs.existsSync(path.join(root, 'dist/assets'));
  it.skipIf(!hasDistAssets)('E4: Built main bundle (index-*.js) is under 1MB (1,048,576 bytes)', () => {
    const distAssets = path.join(root, 'dist/assets');
    expect(fs.existsSync(distAssets)).toBe(true);

    const files = fs.readdirSync(distAssets);
    const indexJs = files.find((f) => f.startsWith('index-') && f.endsWith('.js'));
    expect(indexJs).toBeDefined();

    const stats = fs.statSync(path.join(distAssets, indexJs!));
    const sizeKb = stats.size / 1024;

    console.log(`Main chunk (${indexJs}): ${sizeKb.toFixed(2)} kB`);
    // Hard target: under 1MB (1024 kB)
    expect(stats.size).toBeLessThan(1024 * 1024);
  });
});
