// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React, { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { Header } from './components/layout/Header';
import { ChatMode } from './components/chat/ChatMode';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { UpdateModal } from './components/common/UpdateModal';
import { AppConfig, EffortMode, ThemeId, UpdateState, WorkspaceValidationStatus } from './types';
import { useTheme } from './lib/theme';

// Code-split heavy components with React.lazy and Suspense for faster initial load
const IdeMode = lazy(() => import('./components/ide/IdeMode').then((m) => ({ default: m.IdeMode })));
const SettingsModal = lazy(() => import('./components/settings/SettingsModal').then((m) => ({ default: m.SettingsModal })));

function IdeSkeleton() {
  return (
    <div className="flex-1 flex overflow-hidden bg-main">
      <div className="w-64 border-r border-divider bg-sidebar p-3 space-y-3 animate-pulse">
        <div className="h-5 bg-elevated rounded w-3/4" />
        <div className="h-4 bg-elevated rounded w-1/2" />
        <div className="h-4 bg-elevated rounded w-2/3" />
        <div className="h-4 bg-elevated rounded w-4/5" />
      </div>
      <div className="flex-1 flex flex-col p-4 space-y-4 animate-pulse">
        <div className="h-7 bg-elevated rounded w-1/3" />
        <div className="flex-1 bg-elevated/50 rounded-[8px] border border-divider" />
      </div>
    </div>
  );
}

export const App: React.FC = () => {
  const [mode, setMode] = useState<'chat' | 'ide'>('chat');
  const [hasMountedIde, setHasMountedIde] = useState<boolean>(false);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [configWarnings, setConfigWarnings] = useState<string[]>([]);
  const [warningsExpanded, setWarningsExpanded] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [previewTheme, setPreviewTheme] = useState<ThemeId | null>(null);
  const [updateState, setUpdateState] = useState<UpdateState | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState<boolean>(false);
  const [suppressedUpdateVersion, setSuppressedUpdateVersion] = useState<string | null>(null);
  useTheme(previewTheme ?? config?.theme);
  const [workspacePath, setWorkspacePath] = useState<string | null>(() => {
    if (typeof window !== 'undefined' && typeof window.xlaude?.getActiveWorkspace === 'function') {
      return null;
    }
    return localStorage.getItem('xlaude_workspace_path') || null;
  });
  const [workspaceValidation, setWorkspaceValidation] = useState<{
    status: WorkspaceValidationStatus | 'checking';
    message?: string;
  }>(() => ({
    status:
      typeof window !== 'undefined' &&
      typeof window.xlaude?.getActiveWorkspace !== 'function' &&
      localStorage.getItem('xlaude_workspace_path')
        ? 'checking'
        : 'ok',
  }));
  const hasSyncedInitialWorkspaceRef = useRef(false);
  const validationSeqRef = useRef(0);
  const [workspaceGeneration, setWorkspaceGeneration] = useState(0);
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(() => {
    return localStorage.getItem('xlaude_sidebar_open') !== 'false';
  });
  const [effortMode, setEffortMode] = useState<EffortMode>(() => {
    return (localStorage.getItem('xlaude_effort_mode') as EffortMode) || 'medium';
  });

  useEffect(() => {
    if (mode === 'ide') setHasMountedIde(true);
  }, [mode]);

  const handleToggleSidebar = useCallback(() => {
    setIsSidebarOpen((prev) => {
      const next = !prev;
      localStorage.setItem('xlaude_sidebar_open', String(next));
      return next;
    });
  }, []);

  useEffect(() => {
    // Load config from main process
    if (window.xlaude) {
      window.xlaude.getConfig().then((cfg) => {
        setConfig(cfg);
        if (Array.isArray(cfg.configWarnings) && cfg.configWarnings.length > 0) {
          setConfigWarnings(cfg.configWarnings);
        }
        if (cfg.effortMode) {
          setEffortMode(cfg.effortMode);
        }
      }).catch((err) => {
        console.error('Failed to load initial config:', err);
      });
    }
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        handleToggleSidebar();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleToggleSidebar]);

  const handleSaveConfig = useCallback(async (newConfig: Partial<AppConfig> & { clearApiKey?: boolean }): Promise<AppConfig | void> => {
    if (window.xlaude) {
      const updated = await window.xlaude.saveConfig(newConfig);
      setConfig(updated);
      if (updated.effortMode) {
        setEffortMode(updated.effortMode);
      }
      return updated;
    }
  }, []);

  const handleSelectEffort = useCallback((newEffort: EffortMode) => {
    setEffortMode(newEffort);
    localStorage.setItem('xlaude_effort_mode', newEffort);
    handleSaveConfig({ effortMode: newEffort }).catch((err) => {
      console.error('Failed to save effort mode:', err);
    });
  }, [handleSaveConfig]);

  const validateWorkspacePath = useCallback(async (targetPath: string | null) => {
    const seq = ++validationSeqRef.current;
    if (!targetPath || !window.xlaude?.validateWorkspace) {
      setWorkspaceValidation({ status: 'ok' });
      return;
    }
    try {
      const res = await window.xlaude.validateWorkspace(targetPath);
      if (seq !== validationSeqRef.current) return;
      if (res.valid) {
        setWorkspaceValidation({ status: 'ok' });
        if (res.resolvedPath && res.resolvedPath !== targetPath) {
          setWorkspacePath(res.resolvedPath);
          localStorage.setItem('xlaude_workspace_path', res.resolvedPath);
        }
      } else {
        setWorkspaceValidation({
          status: res.status,
          message: res.message,
        });
      }
    } catch {
      if (seq !== validationSeqRef.current) return;
      setWorkspaceValidation({
        status: 'inaccessible',
        message: 'Unable to verify project folder availability.',
      });
    }
  }, []);

  useEffect(() => {
    if (!hasSyncedInitialWorkspaceRef.current && typeof window.xlaude?.getActiveWorkspace === 'function') {
      hasSyncedInitialWorkspaceRef.current = true;
      window.xlaude
        .getActiveWorkspace()
        .then((active) => {
          if (active) {
            setWorkspacePath(active);
            setWorkspaceGeneration((g) => g + 1);
            localStorage.setItem('xlaude_workspace_path', active);
          } else {
            setWorkspacePath(null);
            localStorage.removeItem('xlaude_workspace_path');
            setWorkspaceValidation({ status: 'ok' });
          }
        })
        .catch(() => {
          setWorkspacePath(null);
          localStorage.removeItem('xlaude_workspace_path');
          setWorkspaceValidation({ status: 'ok' });
        });
      return;
    }
    validateWorkspacePath(workspacePath);
  }, [workspacePath, mode, validateWorkspacePath]);

  useEffect(() => {
    const unsub = window.xlaude?.onWorkspaceOpenExternal?.((externalPath) => {
      if (externalPath) {
        setWorkspacePath(externalPath);
        setWorkspaceGeneration((g) => g + 1);
        localStorage.setItem('xlaude_workspace_path', externalPath);
        void validateWorkspacePath(externalPath);
      }
    });
    return () => unsub?.();
  }, [validateWorkspacePath]);

  const handleSelectWorkspace = useCallback(async () => {
    if (window.xlaude) {
      const selected = await window.xlaude.selectDirectory();
      if (selected) {
        setWorkspacePath(selected);
        setWorkspaceGeneration((g) => g + 1);
        localStorage.setItem('xlaude_workspace_path', selected);
        await validateWorkspacePath(selected);
      }
    }
  }, [validateWorkspacePath]);

  const handleOpenSettings = useCallback(() => setIsSettingsOpen(true), []);
  const handleCloseSettings = useCallback(() => setIsSettingsOpen(false), []);

  const flushHandlersRef = useRef<Set<() => Promise<void>>>(new Set());
  const registerFlushHandler = useCallback((fn: () => Promise<void>) => {
    flushHandlersRef.current.add(fn);
    return () => {
      flushHandlersRef.current.delete(fn);
    };
  }, []);

  useEffect(() => {
    if (!window.xlaude?.getUpdateState || !window.xlaude?.onUpdateState) return;
    const applyUpdateState = (next: UpdateState) => {
      setUpdateState(next);
      if (next.status === 'available' && next.availableVersion) {
        if (next.isManualCheck || suppressedUpdateVersion !== next.availableVersion) {
          setUpdateModalOpen(true);
        }
      } else if (next.status === 'downloading' || next.status === 'downloaded') {
        setUpdateModalOpen(true);
      }
    };

    window.xlaude.getUpdateState().then((s) => {
      if (s) applyUpdateState(s);
    }).catch(() => {});

    const unsub = window.xlaude.onUpdateState((s) => {
      applyUpdateState(s);
    });
    return () => unsub();
  }, [suppressedUpdateVersion]);

  useEffect(() => {
    const preventFileDropNav = (e: DragEvent) => {
      e.preventDefault();
    };
    window.addEventListener('dragover', preventFileDropNav);
    window.addEventListener('drop', preventFileDropNav);
    return () => {
      window.removeEventListener('dragover', preventFileDropNav);
      window.removeEventListener('drop', preventFileDropNav);
    };
  }, []);

  useEffect(() => {
    const unsub = window.xlaude?.onAppFlush?.(async () => {
      await Promise.allSettled(Array.from(flushHandlersRef.current).map((fn) => fn()));
      window.xlaude.flushDone();
    });
    return () => unsub?.();
  }, []);

  return (
    <div className="h-screen w-screen flex flex-col bg-app text-primary font-sans antialiased overflow-hidden rounded-none xenide-theme-transition">
      <Header
        mode={mode}
        onModeChange={setMode}
        config={config}
        onOpenSettings={handleOpenSettings}
        workspacePath={workspacePath}
        onSelectWorkspace={handleSelectWorkspace}
        isSidebarOpen={isSidebarOpen}
        onToggleSidebar={handleToggleSidebar}
      />

      {configWarnings.length > 0 && (
        <div
          role="alert"
          className="px-4 py-2 bg-amber-950/70 border-b border-amber-500/40 text-amber-200 text-xs flex items-start justify-between gap-3 shrink-0"
        >
          <div className="min-w-0 flex-1">
            <div className={warningsExpanded ? 'whitespace-pre-wrap break-words' : 'truncate'}>
              {configWarnings.join(' | ')}
            </div>
            {configWarnings.join(' | ').length > 80 && (
              <button
                type="button"
                onClick={() => setWarningsExpanded((v) => !v)}
                className="text-amber-300/90 hover:text-white underline text-[11px] mt-0.5 cursor-pointer"
              >
                {warningsExpanded ? 'Collapse details' : 'Show full warning'}
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setConfigWarnings([])}
            className="text-amber-300 hover:text-white underline shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="flex-1 flex overflow-hidden min-h-0">
        <div className={mode === 'chat' ? 'flex-1 flex overflow-hidden min-h-0' : 'hidden'}>
          <ErrorBoundary fallbackTitle="Chat Error">
            <ChatMode
              config={config}
              onOpenSettings={handleOpenSettings}
              mode={mode}
              onModeChange={setMode}
              isSidebarOpen={isSidebarOpen}
              onToggleSidebar={handleToggleSidebar}
              effortMode={effortMode}
              onSelectEffort={handleSelectEffort}
              onSaveConfig={handleSaveConfig}
              workspacePath={workspacePath}
              onRegisterFlush={registerFlushHandler}
            />
          </ErrorBoundary>
        </div>
        {hasMountedIde && (
          <div className={mode === 'ide' ? 'flex-1 flex overflow-hidden min-h-0' : 'hidden'}>
            <ErrorBoundary fallbackTitle="IDE Agent Error">
              <Suspense fallback={<IdeSkeleton />}>
                <IdeMode
                  config={config}
                  workspacePath={workspacePath}
                  workspaceGeneration={workspaceGeneration}
                  workspaceValidation={workspaceValidation}
                  onRetryValidateWorkspace={() => validateWorkspacePath(workspacePath)}
                  onSelectWorkspace={handleSelectWorkspace}
                  onOpenSettings={handleOpenSettings}
                  mode={mode}
                  onModeChange={setMode}
                  isSidebarOpen={isSidebarOpen}
                  onToggleSidebar={handleToggleSidebar}
                  effortMode={effortMode}
                  onSelectEffort={handleSelectEffort}
                  onSaveConfig={handleSaveConfig}
                  onRegisterFlush={registerFlushHandler}
                />
              </Suspense>
            </ErrorBoundary>
          </div>
        )}
      </div>

      <ErrorBoundary fallbackTitle="Settings Error">
        {isSettingsOpen && (
          <Suspense fallback={null}>
            <SettingsModal
              isOpen={isSettingsOpen}
              onClose={() => {
                setPreviewTheme(null);
                handleCloseSettings();
              }}
              config={config}
              onSave={async (c) => {
                await handleSaveConfig(c);
                setPreviewTheme(null);
              }}
              onPreviewTheme={setPreviewTheme}
              workspacePath={workspacePath}
              updateState={updateState}
              onCheckForUpdates={() => {
                setSuppressedUpdateVersion(null);
                void window.xlaude?.checkForUpdates?.();
              }}
            />
          </Suspense>
        )}
      </ErrorBoundary>

      {updateState && (
        <UpdateModal
          state={updateState}
          isOpen={updateModalOpen}
          onClose={() => setUpdateModalOpen(false)}
          onCancelVersion={(ver) => {
            setSuppressedUpdateVersion(ver);
            setUpdateModalOpen(false);
          }}
          onDownload={() => {
            void window.xlaude?.downloadUpdate?.();
          }}
          onCancelDownload={() => {
            void window.xlaude?.cancelUpdateDownload?.();
          }}
          onInstall={() => {
            void window.xlaude?.installUpdate?.();
          }}
          onRetry={() => {
            void window.xlaude?.checkForUpdates?.();
          }}
        />
      )}
    </div>
  );
};
