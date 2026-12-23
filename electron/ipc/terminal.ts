// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { BrowserWindow, app } from 'electron';
import { guardedHandle, guardedOn } from './senderGuard';
import { spawn, ChildProcess } from 'child_process';
import { StringDecoder } from 'string_decoder';
import { createTerminalOutputBatcher } from '../services/terminalBatcher';
import {
  TerminalCreateSchema,
  TerminalWriteSchema,
  TerminalResizeSchema,
  TerminalKillSchema,
  TerminalAckSchema,
  ShellCancelSchema,
} from './schemas';

const MAX_TERMINALS = 8;

export class TerminalManager {
  private ptyProcesses = new Map<string, any>();
  private fallbackProcesses = new Map<string, ChildProcess>();
  private terminalBatchers = new Map<string, ReturnType<typeof createTerminalOutputBatcher>>();
  private activeShellProcesses = new Set<ChildProcess>();
  private lastShellProcess: ChildProcess | null = null;
  private cachedPty: any = undefined;

  private killChildTree(proc: ChildProcess) {
    try {
      if (proc.pid) {
        if (process.platform === 'win32') {
          const killer = spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
          killer.on('error', () => {
            try { proc.kill('SIGKILL'); } catch {}
          });
        } else {
          process.kill(-proc.pid, 'SIGKILL');
        }
      }
    } catch {
      try { proc.kill('SIGKILL'); } catch {}
    }
  }

  private loadPty(): any {
    if (!app.isPackaged && process.env.XLAUDE_FORCE_NO_PTY === '1') {
      return null;
    }
    if (this.cachedPty !== undefined) {
      return this.cachedPty;
    }
    try {
      this.cachedPty = require('node-pty');
      return this.cachedPty;
    } catch {
      this.cachedPty = null;
      return null;
    }
  }

  public hasActiveProcesses(): boolean {
    return this.ptyProcesses.size > 0 || this.fallbackProcesses.size > 0 || this.activeShellProcesses.size > 0;
  }

  public killAllProcesses() {
    for (const [_, proc] of this.ptyProcesses.entries()) {
      try {
        proc.kill();
      } catch {}
    }
    this.ptyProcesses.clear();

    for (const [_, proc] of this.fallbackProcesses.entries()) {
      this.killChildTree(proc);
    }
    this.fallbackProcesses.clear();

    for (const proc of this.activeShellProcesses) {
      this.killChildTree(proc);
    }
    this.activeShellProcesses.clear();
    this.lastShellProcess = null;
  }

  public killAllPtyProcesses() {
    this.killAllProcesses();
  }

  public killLastShellProcess() {
    const proc = this.lastShellProcess;
    if (!proc || !proc.pid) return;
    this.lastShellProcess = null;
    this.activeShellProcesses.delete(proc);
    this.killChildTree(proc);
  }

  public registerIpc(
    getActiveWorkspacePath: () => string | null,
    getMainWindow: () => BrowserWindow | null
  ) {
    guardedHandle('terminal:create', getMainWindow, async (_, raw) => {
      const parsed = TerminalCreateSchema.safeParse(raw);
      if (!parsed.success) {
        throw new Error('Invalid terminal:create payload');
      }
      const { id, cols, rows } = parsed.data;
      const activeWorkspacePath = getActiveWorkspacePath();
      if (!activeWorkspacePath) {
        throw new Error('Access denied: no active workspace selected.');
      }

      const existingPty = this.ptyProcesses.get(id);
      if (existingPty) {
        if (cols && rows) {
          try { existingPty.resize(Math.max(1, cols), Math.max(1, rows)); } catch {}
        }
        return { success: true, isFallback: false, attached: true };
      }
      if (this.fallbackProcesses.has(id)) {
        return { success: true, isFallback: true, attached: true };
      }

      if (this.ptyProcesses.size + this.fallbackProcesses.size >= MAX_TERMINALS) {
        throw new Error(`Maximum ${MAX_TERMINALS} terminals reached`);
      }

      const isWin = process.platform === 'win32';
      const shellExec = isWin ? (process.env.COMSPEC || 'cmd.exe') : (process.env.SHELL || '/bin/bash');
      const ptyModule = this.loadPty();

      if (ptyModule) {
        try {
          const ptyProcess = ptyModule.spawn(shellExec, [], {
            name: 'xterm-color',
            cols: cols || 80,
            rows: rows || 24,
            cwd: activeWorkspacePath,
            env: process.env as any,
          });

          const batcher = createTerminalOutputBatcher({
            onFlush: (chunk) => {
              const win = getMainWindow();
              if (win && !win.isDestroyed()) {
                win.webContents.send(`terminal:data:${id}`, chunk);
              }
            },
            onPause: () => {
              try { ptyProcess.pause?.(); } catch {}
            },
            onResume: () => {
              try { ptyProcess.resume?.(); } catch {}
            },
          });

          this.terminalBatchers.set(id, batcher);
          ptyProcess.onData((data: string) => {
            batcher.push(data);
          });

          ptyProcess.onExit(({ exitCode }: { exitCode: number }) => {
            batcher.flushNow();
            batcher.dispose();
            this.terminalBatchers.delete(id);
            if (this.ptyProcesses.get(id) === ptyProcess) {
              this.ptyProcesses.delete(id);
              const win = getMainWindow();
              if (win && !win.isDestroyed()) {
                win.webContents.send(`terminal:exit:${id}`, typeof exitCode === 'number' ? exitCode : 0);
              }
            }
          });

          this.ptyProcesses.set(id, ptyProcess);
          return { success: true, isFallback: false };
        } catch (err) {
          console.warn('node-pty spawn failed, using child_process fallback:', err);
        }
      }

      // child_process fallback
      const child = isWin
        ? spawn(shellExec, [], { cwd: activeWorkspacePath, env: process.env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
        : spawn(shellExec, ['-i'], { cwd: activeWorkspacePath, env: process.env, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });

      const stdoutDecoder = new StringDecoder('utf8');
      const stderrDecoder = new StringDecoder('utf8');
      const fallbackBatcher = createTerminalOutputBatcher({
        onFlush: (chunk) => {
          const win = getMainWindow();
          if (win && !win.isDestroyed()) {
            win.webContents.send(`terminal:data:${id}`, chunk);
          }
        },
        onPause: () => {
          try { child.stdout?.pause(); } catch {}
          try { child.stderr?.pause(); } catch {}
        },
        onResume: () => {
          try { child.stdout?.resume(); } catch {}
          try { child.stderr?.resume(); } catch {}
        },
      });

      this.terminalBatchers.set(id, fallbackBatcher);
      child.stdout?.on('data', (d: Buffer) => {
        const text = stdoutDecoder.write(d);
        if (text) fallbackBatcher.push(text);
      });

      child.stderr?.on('data', (d: Buffer) => {
        const text = stderrDecoder.write(d);
        if (text) fallbackBatcher.push(text);
      });

      child.on('close', (code) => {
        const remOut = stdoutDecoder.end();
        const remErr = stderrDecoder.end();
        if (remOut) fallbackBatcher.push(remOut);
        if (remErr) fallbackBatcher.push(remErr);
        fallbackBatcher.flushNow();
        fallbackBatcher.dispose();
        this.terminalBatchers.delete(id);
        const win = getMainWindow();
        if (this.fallbackProcesses.get(id) === child) {
          this.fallbackProcesses.delete(id);
          if (win && !win.isDestroyed()) {
            win.webContents.send(`terminal:exit:${id}`, typeof code === 'number' ? code : 0);
          }
        }
      });

      this.fallbackProcesses.set(id, child);
      return { success: true, isFallback: true };
    });

    guardedHandle('terminal:write', getMainWindow, (_, raw) => {
      const parsed = TerminalWriteSchema.safeParse(raw);
      if (!parsed.success) {
        throw new Error('Invalid terminal:write payload');
      }
      const { id, data } = parsed.data;
      const proc = this.ptyProcesses.get(id);
      if (proc) {
        proc.write(data);
        return true;
      }
      const fallbackProc = this.fallbackProcesses.get(id);
      if (fallbackProc && fallbackProc.stdin && !fallbackProc.stdin.destroyed) {
        fallbackProc.stdin.write(data);
        return true;
      }
      return false;
    });

    guardedHandle('terminal:resize', getMainWindow, (_, raw) => {
      const parsed = TerminalResizeSchema.safeParse(raw);
      if (!parsed.success) {
        throw new Error('Invalid terminal:resize payload');
      }
      const { id, cols, rows } = parsed.data;
      const proc = this.ptyProcesses.get(id);
      if (proc) {
        try { proc.resize(Math.max(1, cols), Math.max(1, rows)); } catch {}
        return true;
      }
      if (this.fallbackProcesses.has(id)) {
        return true;
      }
      return false;
    });

    guardedHandle('terminal:kill', getMainWindow, (_, raw) => {
      const parsed = TerminalKillSchema.safeParse(raw);
      if (!parsed.success) {
        throw new Error('Invalid terminal:kill payload');
      }
      const { id } = parsed.data;
      const proc = this.ptyProcesses.get(id);
      if (proc) {
        try { proc.kill(); } catch {}
        this.ptyProcesses.delete(id);
      }
      const fallbackProc = this.fallbackProcesses.get(id);
      if (fallbackProc) {
        this.fallbackProcesses.delete(id);
        this.killChildTree(fallbackProc);
      }
      const batcher = this.terminalBatchers.get(id);
      if (batcher) {
        batcher.dispose();
        this.terminalBatchers.delete(id);
      }
      return true;
    });

    guardedOn('terminal:ack', getMainWindow, (_, raw) => {
      const parsed = TerminalAckSchema.safeParse(raw);
      if (!parsed.success) return;
      this.terminalBatchers.get(parsed.data.id)?.ack(parsed.data.bytes);
    });

    guardedHandle('shell:cancel', getMainWindow, (_, raw) => {
      const parsed = ShellCancelSchema.safeParse(raw);
      if (!parsed.success) {
        throw new Error('Invalid shell:cancel payload');
      }
      this.killLastShellProcess();
    });
  }
}
