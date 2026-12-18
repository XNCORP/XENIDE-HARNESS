import { describe, it, expect, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { ipcMain } from 'electron';
import { TerminalManager } from '../../electron/ipc/terminal';

describe('H-13: Remove unused shell:run-command IPC', () => {
  it('TerminalManager does not register shell:run-command handler', () => {
    const registered: string[] = [];
    const spy = vi.spyOn(ipcMain, 'handle').mockImplementation(((ch: string) => {
      registered.push(ch);
    }) as any);
    try {
      const tm = new TerminalManager();
      tm.registerIpc(() => null, () => null);
      expect(registered).not.toContain('shell:run-command');
    } finally {
      spy.mockRestore();
    }
  });

  it('preload.ts and src/types.ts no longer expose runCommand', () => {
    const preloadSrc = fs.readFileSync(path.join(process.cwd(), 'electron', 'preload.ts'), 'utf8');
    const typesSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'types.ts'), 'utf8');
    expect(preloadSrc).not.toMatch(/\brunCommand\b/);
    expect(preloadSrc).not.toContain('shell:run-command');
    expect(typesSrc).not.toMatch(/\brunCommand\b/);
  });
});
