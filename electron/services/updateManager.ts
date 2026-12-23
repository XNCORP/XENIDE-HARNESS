// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { app, shell } from 'electron';
import { autoUpdater, CancellationToken } from 'electron-updater';
import type { UpdateInfo, ProgressInfo } from 'electron-updater';
import { UpdateState } from '../types';
import { RotatingLogger, sanitizeUserError } from './logger';

export const GITHUB_RELEASES_URL = 'https://github.com/XNCORP/XENIDE-HARNESS/releases';
const STARTUP_CHECK_DELAY_MS = 5000;
const AUTO_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

export interface AutoUpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  allowPrerelease: boolean;
  allowDowngrade: boolean;
  logger: any;
  on(event: string, listener: (...args: any[]) => void): any;
  checkForUpdates(): Promise<any>;
  downloadUpdate(cancellationToken?: CancellationToken): Promise<any>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
}

export interface UpdateManagerOptions {
  updater?: AutoUpdaterLike;
  logger?: RotatingLogger | null;
  isPackaged?: boolean;
  currentVersion?: string;
  isPortable?: boolean;
  onStateChange?: (state: UpdateState) => void;
  prepareForInstall?: () => Promise<void>;
  isActiveWorkRunning?: () => boolean;
  openExternal?: (url: string) => Promise<void>;
  createCancellationToken?: () => CancellationToken;
}

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function normalizeReleaseNotes(notes: unknown): string | null {
  if (!notes) return null;
  if (typeof notes === 'string') {
    const cleaned = stripHtmlTags(notes);
    return cleaned || null;
  }
  if (Array.isArray(notes)) {
    const parts = notes
      .map((entry: any) => {
        if (!entry) return '';
        if (typeof entry === 'string') return stripHtmlTags(entry);
        const ver = typeof entry.version === 'string' ? `v${entry.version}` : '';
        const note = typeof entry.note === 'string' ? stripHtmlTags(entry.note) : '';
        return [ver, note].filter(Boolean).join('\n');
      })
      .filter(Boolean);
    const joined = parts.join('\n\n').trim();
    return joined || null;
  }
  return null;
}

export class UpdateManager {
  private updater: AutoUpdaterLike;
  private logger: RotatingLogger | null;
  private isPackaged: boolean;
  private isPortable: boolean;
  private onStateChange?: (state: UpdateState) => void;
  private prepareForInstall?: () => Promise<void>;
  private isActiveWorkRunning?: () => boolean;
  private openExternal: (url: string) => Promise<void>;
  private createCancellationToken: () => CancellationToken;

  private state: UpdateState;
  private cancellationToken: CancellationToken | null = null;
  private startupTimer: ReturnType<typeof setTimeout> | null = null;
  private intervalTimer: ReturnType<typeof setInterval> | null = null;
  private isCancelledDownload = false;

  constructor(options: UpdateManagerOptions = {}) {
    this.updater = options.updater || autoUpdater;
    this.logger = options.logger ?? null;
    this.isPackaged = options.isPackaged ?? app.isPackaged;
    this.isPortable = options.isPortable ?? Boolean(process.env.PORTABLE_EXECUTABLE_FILE);
    this.onStateChange = options.onStateChange;
    this.prepareForInstall = options.prepareForInstall;
    this.isActiveWorkRunning = options.isActiveWorkRunning;
    this.openExternal = options.openExternal || ((url: string) => shell.openExternal(url));
    this.createCancellationToken = options.createCancellationToken || (() => new CancellationToken());

    this.state = {
      status: 'idle',
      currentVersion: options.currentVersion ?? app.getVersion(),
      availableVersion: null,
      releaseNotes: null,
      releaseDate: null,
      progress: null,
      error: null,
      isPortable: this.isPortable,
      isPackaged: this.isPackaged,
      isManualCheck: false,
      activeWorkRunning: false,
    };

    this.configureUpdater();
  }

  private configureUpdater(): void {
    this.updater.autoDownload = false;
    this.updater.autoInstallOnAppQuit = false;
    this.updater.allowPrerelease = false;
    this.updater.allowDowngrade = false;

    this.updater.logger = {
      info: (msg: unknown) => this.log('INFO', String(msg ?? '')),
      warn: (msg: unknown) => this.log('WARN', String(msg ?? '')),
      error: (msg: unknown) => this.log('ERROR', String(msg ?? '')),
      debug: (msg: unknown) => this.log('INFO', String(msg ?? '')),
    };

    this.updater.on('checking-for-update', () => {
      if (this.state.status !== 'checking') {
        this.updateState({ status: 'checking', error: null });
      }
    });

    this.updater.on('update-available', (info: UpdateInfo) => {
      this.log('INFO', `Update available: ${info?.version || 'unknown'}`);
      this.updateState({
        status: 'available',
        availableVersion: info?.version || null,
        releaseNotes: normalizeReleaseNotes(info?.releaseNotes),
        releaseDate: typeof info?.releaseDate === 'string' ? info.releaseDate : null,
        progress: null,
        error: null,
      });
    });

    this.updater.on('update-not-available', () => {
      this.log('INFO', 'App is up to date.');
      this.updateState({
        status: 'not-available',
        availableVersion: null,
        releaseNotes: null,
        releaseDate: null,
        progress: null,
        error: null,
      });
    });

    this.updater.on('download-progress', (p: ProgressInfo) => {
      if (this.state.status !== 'downloading') return;
      this.updateState({
        progress: {
          percent: Math.max(0, Math.min(100, Number(p?.percent || 0))),
          transferred: Number(p?.transferred || 0),
          total: Number(p?.total || 0),
          bytesPerSecond: Number(p?.bytesPerSecond || 0),
        },
      });
    });

    this.updater.on('update-downloaded', (info: UpdateInfo) => {
      this.cancellationToken = null;
      this.log('INFO', `Update downloaded: ${info?.version || this.state.availableVersion || 'unknown'}`);
      this.updateState({
        status: 'downloaded',
        availableVersion: info?.version || this.state.availableVersion,
        progress: {
          percent: 100,
          transferred: this.state.progress?.total || 0,
          total: this.state.progress?.total || 0,
          bytesPerSecond: 0,
        },
        error: null,
      });
    });

    this.updater.on('error', (err: unknown) => {
      if (this.isCancelledDownload) {
        return;
      }
      const safeErr = sanitizeUserError(err);
      this.log('ERROR', `Updater error: ${safeErr}`);
      this.cancellationToken = null;
      this.updateState({
        status: 'error',
        progress: null,
        error: safeErr,
      });
    });
  }

  private log(level: 'INFO' | 'WARN' | 'ERROR', message: string): void {
    try {
      this.logger?.write(level, `[AutoUpdate] ${message}`);
    } catch {
      // ignore logger errors
    }
  }

  private updateState(partial: Partial<UpdateState>): UpdateState {
    this.state = {
      ...this.state,
      ...partial,
      activeWorkRunning: Boolean(this.isActiveWorkRunning?.()),
    };
    this.onStateChange?.(this.getState());
    return this.getState();
  }

  public getState(): UpdateState {
    return {
      ...this.state,
      activeWorkRunning: Boolean(this.isActiveWorkRunning?.()),
    };
  }

  public startAutoCheckSchedule(): void {
    if (!this.isPackaged) return;
    if (this.startupTimer || this.intervalTimer) return;

    this.startupTimer = setTimeout(() => {
      this.startupTimer = null;
      void this.checkForUpdates(false);
    }, STARTUP_CHECK_DELAY_MS);
    this.startupTimer.unref?.();

    this.intervalTimer = setInterval(() => {
      void this.checkForUpdates(false);
    }, AUTO_CHECK_INTERVAL_MS);
    this.intervalTimer.unref?.();
  }

  public dispose(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer);
      this.intervalTimer = null;
    }
    if (this.cancellationToken) {
      try {
        this.cancellationToken.cancel();
      } catch {}
      this.cancellationToken = null;
    }
  }

  public async checkForUpdates(manual = true): Promise<UpdateState> {
    if (!this.isPackaged) {
      return this.getState();
    }
    if (this.state.status === 'checking' || this.state.status === 'downloading') {
      return this.getState();
    }

    this.updateState({
      status: 'checking',
      isManualCheck: manual,
      error: null,
      progress: null,
    });

    try {
      await this.updater.checkForUpdates();
    } catch (err) {
      const safeErr = sanitizeUserError(err);
      this.log('ERROR', `Check for updates failed: ${safeErr}`);
      this.updateState({
        status: 'error',
        progress: null,
        error: safeErr,
      });
    }

    return this.getState();
  }

  public async downloadUpdate(): Promise<boolean> {
    if (!this.isPackaged) return false;
    if (this.state.status !== 'available') return false;

    if (this.isPortable) {
      await this.openExternal(GITHUB_RELEASES_URL);
      return true;
    }

    this.isCancelledDownload = false;
    const token = this.createCancellationToken();
    this.cancellationToken = token;

    this.updateState({
      status: 'downloading',
      error: null,
      progress: {
        percent: 0,
        transferred: 0,
        total: 0,
        bytesPerSecond: 0,
      },
    });

    try {
      await this.updater.downloadUpdate(token);
      return true;
    } catch (err) {
      if (this.isCancelledDownload) {
        this.isCancelledDownload = false;
        this.updateState({
          status: 'available',
          progress: null,
          error: null,
        });
        return false;
      }
      const safeErr = sanitizeUserError(err);
      this.log('ERROR', `Download update failed: ${safeErr}`);
      this.cancellationToken = null;
      this.updateState({
        status: 'error',
        progress: null,
        error: safeErr,
      });
      return false;
    }
  }

  public cancelDownload(): boolean {
    if (this.state.status !== 'downloading' || !this.cancellationToken) {
      return false;
    }
    this.isCancelledDownload = true;
    try {
      this.cancellationToken.cancel();
    } catch {
      // ignore cancel errors
    }
    this.cancellationToken = null;
    this.updateState({
      status: 'available',
      progress: null,
      error: null,
    });
    return true;
  }

  public async installUpdate(): Promise<boolean> {
    if (!this.isPackaged || this.isPortable) return false;
    if (this.state.status !== 'downloaded') return false;

    this.log('INFO', `Installing update ${this.state.availableVersion || ''} and relaunching...`);
    try {
      if (this.prepareForInstall) {
        await this.prepareForInstall();
      }
      this.updater.quitAndInstall(false, true);
      return true;
    } catch (err) {
      const safeErr = sanitizeUserError(err);
      this.log('ERROR', `Install update failed: ${safeErr}`);
      this.updateState({
        status: 'error',
        error: safeErr,
      });
      return false;
    }
  }

  public async openReleasePage(): Promise<boolean> {
    await this.openExternal(GITHUB_RELEASES_URL);
    return true;
  }
}
