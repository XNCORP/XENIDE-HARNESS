// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React, { useState, useEffect, useRef, useMemo, lazy, Suspense } from 'react';
import Editor from '@monaco-editor/react';
import '../../lib/monacoConfig';
import { getLanguageForFile, disposeMonacoModel, disposeUnusedMonacoModels, syncMonacoTheme } from '../../lib/monacoConfig';
import {
  FolderOpen,
  Play,
  FileCode,
  Folder,
  Terminal as TerminalIcon,
  CheckCircle,
  AlertCircle,
  Clock,
  RotateCcw,
  ShieldAlert,
  X,
  FileCheck,
  ExternalLink,
  Search,
  ListTodo,
  PanelLeftOpen,
  Code2,
  Sparkles,
  Trash2,
  Cpu,
  Gauge,
  Copy,
  Check,
} from 'lucide-react';
import { AppConfig, ToolCallRecord, PermissionMode, ApprovalRequest, FileDiffItem, TodoItem, SkillItem, WorkspaceValidationStatus } from '../../types';
import { FileTree } from './FileTree';
const TerminalView = lazy(() => import('./TerminalView').then((m) => ({ default: m.TerminalView })));
const DiffReviewModal = lazy(() => import('./DiffReviewModal').then((m) => ({ default: m.DiffReviewModal })));
import { QuickOpenModal } from './QuickOpenModal';
import { ErrorBoundary } from '../common/ErrorBoundary';
import { ModeSwitcher } from '../layout/ModeSwitcher';
import { ModelEffortSelector } from '../chat/ModelEffortSelector';
import { UserMessage } from '../chat/UserMessage';
import { AssistantMessage } from '../chat/AssistantMessage';
import { AgentComposer } from './AgentComposer';
import { mapToolNameToActivityState, RealActivityState } from '../common/ActivityIndicator';
import { EffortMode } from '../../types';
import { copyTextToClipboard } from '../../lib/clipboard';

interface IdeModeProps {
  config: AppConfig | null;
  workspacePath: string | null;
  workspaceGeneration?: number;
  workspaceValidation?: { status: WorkspaceValidationStatus | 'checking'; message?: string } | null;
  onRetryValidateWorkspace?: () => void;
  onSelectWorkspace: () => void;
  onOpenSettings: () => void;
  mode?: 'chat' | 'ide';
  onModeChange?: (mode: 'chat' | 'ide') => void;
  isSidebarOpen?: boolean;
  onToggleSidebar?: () => void;
  effortMode?: EffortMode;
  onSelectEffort?: (effort: EffortMode) => void;
  onSaveConfig?: (config: Partial<AppConfig>) => Promise<AppConfig | void> | void;
  onRegisterFlush?: (fn: () => Promise<void>) => () => void;
}

interface OpenTab {
  path: string;
  name: string;
  content: string;
  diskContent: string;
  isDirty: boolean;
  hasDiskConflict?: boolean;
}

interface AgentEventLog {
  id: string;
  type: 'user' | 'message' | 'tool' | 'approval';
  content?: string;
  tool?: ToolCallRecord;
  approval?: ApprovalRequest;
  decision?: 'pending' | 'allowed' | 'denied' | 'expired';
}

interface QueuedTask {
  id: string;
  prompt: string;
  planMode: boolean;
  createdAt: number;
}

export const IdeMode: React.FC<IdeModeProps> = ({
  config,
  workspacePath,
  workspaceGeneration = 0,
  workspaceValidation,
  onRetryValidateWorkspace,
  onSelectWorkspace,
  onOpenSettings,
  mode = 'ide',
  onModeChange,
  isSidebarOpen = true,
  onToggleSidebar,
  effortMode = 'medium',
  onSelectEffort,
  onSaveConfig,
  onRegisterFlush,
}) => {
  const isWorkspaceChecking = Boolean(workspacePath && workspaceValidation?.status === 'checking');
  const isWorkspaceMissingOrInvalid = Boolean(
    workspacePath &&
      workspaceValidation &&
      workspaceValidation.status !== 'ok' &&
      workspaceValidation.status !== 'checking'
  );
  const isWorkspaceReady = Boolean(
    workspacePath && (!workspaceValidation || workspaceValidation.status === 'ok')
  );
  const lastValidWorkspaceRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isWorkspaceReady || !workspacePath) return;
    if (lastValidWorkspaceRef.current && lastValidWorkspaceRef.current !== workspacePath) {
      // Clear clean tabs from the previous project when a replacement folder loads
      setOpenTabs((prev) => prev.filter((t) => t.isDirty));
      setActiveTabPath((prev) => (prev && prev.startsWith(workspacePath) ? prev : null));
      setTreeRefreshTrigger((p) => p + 1);
    }
    lastValidWorkspaceRef.current = workspacePath;
  }, [isWorkspaceReady, workspacePath]);
  const displayModelName = useMemo(() => {
    const model = config?.selectedModel || 'Sonnet 3.5';
    if (/sonnet.*3[.-]7/i.test(model)) return 'Sonnet 3.7';
    if (/sonnet.*3[.-]5/i.test(model)) return 'Sonnet 3.5';
    if (/sonnet/i.test(model)) return 'Sonnet';
    if (/opus/i.test(model)) return 'Opus';
    if (/haiku/i.test(model)) return 'Haiku';
    if (/nemotron/i.test(model)) return 'Nemotron 3.5';
    if (/gpt-4o-mini/i.test(model)) return 'GPT-4o Mini';
    if (/gpt-4o/i.test(model)) return 'GPT-4o';
    if (/deepseek.*r1/i.test(model)) return 'DeepSeek R1';
    const clean = model.split('/').pop()?.replace(/:free$/i, '') || model;
    return clean.length > 18 ? clean.slice(0, 16) + '…' : clean;
  }, [config?.selectedModel]);
  // Pane Layout state (persisted in localStorage)
  const [treeWidth, setTreeWidth] = useState<number>(() => {
    const saved = localStorage.getItem('xlaude_ide_pane_tree');
    return saved ? Math.max(160, Math.min(500, parseInt(saved, 10))) : 240;
  });
  const [rightWidth, setRightWidth] = useState<number>(() => {
    const saved = localStorage.getItem('xlaude_ide_pane_right');
    return saved ? Math.max(360, Math.min(800, parseInt(saved, 10))) : 420;
  });

  // Editor Tabs
  const [openTabs, setOpenTabs] = useState<OpenTab[]>([]);
  const [activeTabPath, setActiveTabPath] = useState<string | null>(null);
  const [closePromptTab, setClosePromptTab] = useState<OpenTab | null>(null);

  // Quick Open & Global Search Modals
  const [quickOpenState, setQuickOpenState] = useState<{ isOpen: boolean; mode: 'file' | 'search' }>({
    isOpen: false,
    mode: 'file',
  });

  // XLAUDE.md status
  const [hasXlaudeMd, setHasXlaudeMd] = useState<boolean>(false);
  const [isWorkspaceTrusted, setIsWorkspaceTrusted] = useState<boolean>(false);
  const [loadedInstructions, setLoadedInstructions] = useState<string[]>([]);

  // Review changes diffs
  const [pendingDiffs, setPendingDiffs] = useState<FileDiffItem[]>([]);
  const [showDiffModal, setShowDiffModal] = useState<boolean>(false);

  // Right panel tabs: Agent vs Terminal
  const [rightTab, setRightTab] = useState<'agent' | 'terminal'>('agent');
  const [hasOpenedTerminal, setHasOpenedTerminal] = useState<boolean>(false);

  useEffect(() => {
    if (rightTab === 'terminal') setHasOpenedTerminal(true);
  }, [rightTab]);

  // Agent State
  const [taskInput, setTaskInput] = useState<string>('');
  const [planMode, setPlanMode] = useState<boolean>(false);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [approvalRememberMap, setApprovalRememberMap] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopyText = async (id: string, text: string) => {
    const success = await copyTextToClipboard(text);
    if (success) {
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
    }
  };
  const [logs, setLogs] = useState<AgentEventLog[]>([]);
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [finalStatus, setFinalStatus] = useState<string | null>(null);
  const [permissionMode, setPermissionMode] = useState<PermissionMode>(config?.permissionMode || 'ask');
  useEffect(() => {
    if (config?.permissionMode) {
      setPermissionMode(config.permissionMode);
    }
  }, [config?.permissionMode]);
  const [showAutoAllConfirm, setShowAutoAllConfirm] = useState(false);
  const [alertModalMessage, setAlertModalMessage] = useState<string | null>(null);
  const [treeRefreshTrigger, setTreeRefreshTrigger] = useState(0);

  // Elapsed Time timer
  const [elapsedSecs, setElapsedSecs] = useState<number>(0);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  // Auto-grow textarea & @file autocomplete
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionFiles, setMentionFiles] = useState<string[]>([]);
  const [mentionIdx, setMentionIdx] = useState(0);
  const [allWorkspaceFiles, setAllWorkspaceFiles] = useState<string[]>([]);

  // Slash commands autocomplete
  const [slashQuery, setSlashQuery] = useState<string | null>(null);
  const [slashIdx, setSlashIdx] = useState(0);
  const [installedSkills, setInstalledSkills] = useState<SkillItem[]>([]);

  // Task Queue
  const [taskQueue, setTaskQueue] = useState<QueuedTask[]>([]);
  const taskQueueRef = useRef<QueuedTask[]>([]);
  const [isQueuePaused, setIsQueuePaused] = useState(false);
  taskQueueRef.current = taskQueue;

  const [monacoTheme, setMonacoTheme] = useState<string>(() => syncMonacoTheme());
  useEffect(() => {
    if (typeof document === 'undefined') return;
    setMonacoTheme(syncMonacoTheme());
    const obs = new MutationObserver(() => {
      setMonacoTheme(syncMonacoTheme());
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-theme-base'] });
    return () => obs.disconnect();
  }, []);

  // Image & File Attachments in IDE
  const [attachments, setAttachments] = useState<Array<{
    id: string;
    name: string;
    type: 'image' | 'text';
    size: number;
    dataUrl?: string;
    textContent?: string;
    mimeType?: string;
  }>>([]);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const dragCounterRef = useRef(0);
  const seenLogIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    for (const l of logs) {
      seenLogIdsRef.current.add(l.id);
    }
  }, [logs]);

function joinWorkspacePath(ws: string | null | undefined, p: string): string {
  if (!ws) return p;
  if (/^[a-zA-Z]:[\\/]|^\//.test(p)) return p;
  const sep = ws.includes('\\') && !ws.includes('/') ? '\\' : '/';
  return `${ws.replace(/[\\/]+$/, '')}${sep}${p.replace(/^[\\/]+/, '')}`;
}

function makeShortId(prefix: string): string {
  const rand = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID().slice(0, 8)
    : `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  return `${prefix}_${rand}`;
}

  // Collapsed tool calls set
  const [expandedToolIds, setExpandedToolIds] = useState<Set<string>>(new Set());

  const activeDragCleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    return () => {
      if (activeDragCleanupRef.current) activeDragCleanupRef.current();
    };
  }, []);

  // Keep mentionFiles synchronized whenever mentionQuery or allWorkspaceFiles changes (supports both '@' typing and '+' button)
  useEffect(() => {
    if (mentionQuery === null) return;
    const q = mentionQuery.toLowerCase();
    const matches = allWorkspaceFiles
      .map((p) => (workspacePath ? p.replace(workspacePath, '').replace(/^[\\\/]+/, '') : p))
      .filter((rel) => rel.toLowerCase().includes(q))
      .slice(0, 10);
    setMentionFiles(matches);
  }, [mentionQuery, allWorkspaceFiles, workspacePath]);

  const logsEndRef = useRef<HTMLDivElement>(null);
  const activeTab = openTabs.find((t) => t.path === activeTabPath);
  const openTabsRef = useRef<OpenTab[]>(openTabs);
  openTabsRef.current = openTabs;

  // Check XLAUDE.md presence
  useEffect(() => {
    if (workspacePath && isWorkspaceReady) {
      window.xlaude.getXlaudeMd().then((res) => {
        setHasXlaudeMd(!!res);
      }).catch(() => {});
      window.xlaude.getWorkspaceTrust?.().then((trusted) => {
        setIsWorkspaceTrusted(Boolean(trusted));
      }).catch(() => setIsWorkspaceTrusted(false));
      // Load workspace files for @file autocomplete (debounced to avoid rapid rescans)
      let cancelled = false;
      const timer = setTimeout(async () => {
        try {
          if (typeof window.xlaude.listWorkspaceFiles === 'function') {
            const indexed = await window.xlaude.listWorkspaceFiles(undefined, 2500);
            if (!cancelled) setAllWorkspaceFiles(indexed);
            return;
          }
          const collected: string[] = [];
          const ignored = new Set(['node_modules', '.git', 'dist', 'dist-electron', 'release', '.next', '.cache', '.venv', 'venv', 'target', '__pycache__']);
          const scan = async (dir: string) => {
            if (cancelled || collected.length >= 2500) return;
            const items = await window.xlaude.listDirectory(dir);
            for (const item of items) {
              if (cancelled || collected.length >= 2500) return;
              if (ignored.has(item.name)) continue;
              if (item.isDirectory) {
                await scan(item.path);
              } else {
                collected.push(item.path);
              }
            }
          };
          await scan(workspacePath);
          if (!cancelled) setAllWorkspaceFiles(collected);
        } catch { }
      }, 300);
      return () => {
        cancelled = true;
        clearTimeout(timer);
      };
    } else if (!workspacePath) {
      setAllWorkspaceFiles([]);
      setHasXlaudeMd(false);
    }
  }, [workspacePath, isWorkspaceReady, treeRefreshTrigger]);

  // Load installed skills for slash command popup
  useEffect(() => {
    if (window.xlaude?.listSkills) {
      window.xlaude.listSkills(workspacePath || undefined).then((items) => {
        setInstalledSkills(items || []);
      }).catch(() => { });
    }
  }, [workspacePath]);

  const loadedHistoryWorkspaceRef = useRef<string | null>(null);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Persist agent logs and state across mode switches and reloads using reliable disk storage
  useEffect(() => {
    let cancelled = false;
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    loadedHistoryWorkspaceRef.current = null;
    setLogs([]);
    setTodos([]);
    setFinalStatus(null);
    setPendingDiffs([]);
    setTaskQueue([]);

    const loadHistory = async () => {
      if (!workspacePath) return;
      const targetWs = workspacePath;
      if (window.xlaude?.getIdeHistory) {
        try {
          const hist = await window.xlaude.getIdeHistory(targetWs);
          if (cancelled) return;
          if (hist) {
            const normalizedLogs = Array.isArray(hist.logs)
              ? hist.logs.map((l: any) => (l?.type === 'approval' && l?.decision === 'pending' ? { ...l, decision: 'expired' as const } : l))
              : [];
            seenLogIdsRef.current = new Set(normalizedLogs.map((l: any) => l.id));
            setLogs(normalizedLogs);
            setTodos(hist.todos || []);
            setFinalStatus(hist.finalStatus || null);
            setPendingDiffs(Array.isArray(hist.diffs) ? hist.diffs : []);
            loadedHistoryWorkspaceRef.current = targetWs;
            return;
          }
        } catch (err) {
          console.warn('Failed to load IDE history from disk:', err);
        }
      }
      if (cancelled) return;
      if (!cancelled) {
        setLogs([]);
        setTodos([]);
        setFinalStatus(null);
        setPendingDiffs([]);
        loadedHistoryWorkspaceRef.current = targetWs;
      }
    };
    loadHistory();
    return () => { cancelled = true; };
  }, [workspacePath]);

  // Debounced auto-save to persistent disk storage
  useEffect(() => {
    if (!workspacePath || !isWorkspaceReady || !window.xlaude?.saveIdeHistory) return;
    if (loadedHistoryWorkspaceRef.current !== workspacePath) return;
    const targetWs = workspacePath;
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
    }
    autosaveTimerRef.current = setTimeout(() => {
      if (loadedHistoryWorkspaceRef.current !== targetWs) return;
      window.xlaude.saveIdeHistory({
        workspacePath: targetWs,
        logs: logs.slice(-500).map((l) => (l.type === 'approval' && l.decision === 'pending' ? { ...l, decision: 'expired' as const } : l)),
        todos,
        finalStatus,
        diffs: pendingDiffs,
      }).catch((err) => console.warn('Failed to save IDE history:', err));
    }, 400);

    return () => {
      if (autosaveTimerRef.current) {
        clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
    };
  }, [logs, todos, finalStatus, pendingDiffs, workspacePath, isWorkspaceReady]);

  const latestFlushStateRef = useRef({ logs, todos, finalStatus, pendingDiffs, workspacePath, isWorkspaceReady });
  latestFlushStateRef.current = { logs, todos, finalStatus, pendingDiffs, workspacePath, isWorkspaceReady };

  // Flush on app close (subscribe once using ref to avoid listener thrashing on delta tokens)
  useEffect(() => {
    const doIdeFlush = async () => {
      const s = latestFlushStateRef.current;
      if (s.workspacePath && s.isWorkspaceReady && loadedHistoryWorkspaceRef.current === s.workspacePath && window.xlaude?.saveIdeHistory) {
        await window.xlaude.saveIdeHistory({
          workspacePath: s.workspacePath,
          logs: s.logs.slice(-500).map((l) => (l.type === 'approval' && l.decision === 'pending' ? { ...l, decision: 'expired' as const } : l)),
          todos: s.todos,
          finalStatus: s.finalStatus,
          diffs: s.pendingDiffs,
        }).catch(() => {});
      }
    };

    if (onRegisterFlush) {
      return onRegisterFlush(doIdeFlush);
    }

    if (!window.xlaude?.onAppFlush) return;
    const unsub = window.xlaude.onAppFlush(async () => {
      await doIdeFlush();
      window.xlaude.flushDone();
    });
    return unsub;
  }, [onRegisterFlush]);

  // Real-time disk change listener (D3)
  useEffect(() => {
    const unsub = window.xlaude.onWorkspaceChanged(async (events) => {
      setTreeRefreshTrigger((prev) => prev + 1);
      const currentTabs = openTabsRef.current;
      for (const ev of events) {
        if (ev.event === 'refresh-all' || !ev.path) continue;
        const fullPath = workspacePath ? `${workspacePath}\\${ev.path.replace(/\//g, '\\')}` : '';
        const matched = currentTabs.find((t) => t.path.toLowerCase() === fullPath.toLowerCase());
        if (!matched) continue;

        if (ev.event === 'unlink') {
          setOpenTabs((prev) =>
            prev.map((tab) => (tab.path === matched.path ? { ...tab, hasDiskConflict: true } : tab))
          );
        } else if (!matched.isDirty) {
          window.xlaude.readFile(matched.path).then((latest) => {
            setOpenTabs((curr) =>
              curr.map((t) =>
                t.path === matched.path ? { ...t, content: latest, diskContent: latest, isDirty: false } : t
              )
            );
          }).catch(() => {});
        } else {
          setOpenTabs((prev) =>
            prev.map((tab) => (tab.path === matched.path ? { ...tab, hasDiskConflict: true } : tab))
          );
          window.xlaude.readFile(matched.path).then((latest) => {
            setOpenTabs((curr) =>
              curr.map((t) => (t.path === matched.path ? { ...t, diskContent: latest, hasDiskConflict: true } : t))
            );
          }).catch(() => {});
        }
      }
    });
    return () => unsub();
  }, [workspacePath]);

  const handleSaveFileRef = useRef<(tabToSave?: OpenTab) => Promise<void>>(() => Promise.resolve());
  const activeTabRef = useRef<OpenTab | undefined>(activeTab);
  activeTabRef.current = activeTab;

  // Global Keyboard Shortcuts (Ctrl+P, Ctrl+Shift+F, Ctrl+S)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setQuickOpenState({ isOpen: true, mode: 'file' });
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setQuickOpenState({ isOpen: true, mode: 'search' });
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (activeTabRef.current) {
          handleSaveFileRef.current();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Elapsed timer when agent is running
  useEffect(() => {
    if (isRunning) {
      setElapsedSecs(0);
      timerRef.current = setInterval(() => {
        setElapsedSecs((s) => s + 1);
      }, 1000);
    } else {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isRunning]);

  // Auto-scroll agent log
  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs, isRunning]);

  // Listen to Agent Events (batched via requestAnimationFrame / 100ms hidden timer)
  useEffect(() => {
    let pendingAgentMsg: string | null = null;
    let rafId: number | null = null;
    let hiddenTimer: ReturnType<typeof setTimeout> | null = null;

    const flushAgentDelta = () => {
      rafId = null;
      if (hiddenTimer !== null) {
        clearTimeout(hiddenTimer);
        hiddenTimer = null;
      }
      const msg = pendingAgentMsg;
      if (msg === null) return;
      pendingAgentMsg = null;
      setLogs((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.type === 'message') {
          return [...prev.slice(0, -1), { ...last, content: msg }];
        } else {
          const updated = [...prev, { id: `msg_${crypto.randomUUID()}`, type: 'message' as const, content: msg }];
          return updated.length > 2000 ? updated.slice(updated.length - 2000) : updated;
        }
      });
    };

    const unsubDelta = window.xlaude.onAgentDelta((msg: string) => {
      pendingAgentMsg = msg;
      if (typeof document !== 'undefined' && document.hidden) {
        if (hiddenTimer === null) {
          hiddenTimer = setTimeout(flushAgentDelta, 100);
        }
      } else if (rafId === null) {
        rafId = requestAnimationFrame(flushAgentDelta);
      }
    });

    const unsubToolStart = window.xlaude.onAgentToolStart((tc: ToolCallRecord) => {
      flushAgentDelta();
      setLogs((prev) => {
        const updated = [...prev, { id: tc.id, type: 'tool' as const, tool: tc }];
        return updated.length > 2000 ? updated.slice(updated.length - 2000) : updated;
      });
    });

    const unsubToolComplete = window.xlaude.onAgentToolComplete((tc: ToolCallRecord) => {
      flushAgentDelta();
      setLogs((prev) => prev.map((log) => (log.id === tc.id ? { ...log, tool: tc } : log)));
    });

    const unsubApproval = window.xlaude.onAgentApprovalRequest((req: ApprovalRequest) => {
      flushAgentDelta();
      setLogs((prev) => {
        const updated = [...prev, { id: req.id, type: 'approval' as const, approval: req, decision: 'pending' as const }];
        return updated.length > 2000 ? updated.slice(updated.length - 2000) : updated;
      });
    });

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (hiddenTimer !== null) clearTimeout(hiddenTimer);
      unsubDelta();
      unsubToolStart();
      unsubToolComplete();
      unsubApproval();
    };
  }, []);

  const handleOpenFile = async (filePath: string) => {
    const existing = openTabs.find((t) => t.path === filePath);
    if (existing) {
      setActiveTabPath(filePath);
      return;
    }
    try {
      const content = await window.xlaude.readFile(filePath);
      const name = filePath.split(/\\|\//).pop() || filePath;
      const newTab: OpenTab = {
        path: filePath,
        name,
        content,
        diskContent: content,
        isDirty: false,
      };
      setOpenTabs((prev) => [...prev, newTab]);
      setActiveTabPath(filePath);
    } catch (err: any) {
      setAlertModalMessage(`Could not open file: ${err.message}`);
    }
  };

  const handleCloseTab = (e: React.MouseEvent, tab: OpenTab) => {
    e.stopPropagation();
    if (tab.isDirty) {
      setClosePromptTab(tab);
      return;
    }
    closeTabDirectly(tab.path);
  };

  const closeTabDirectly = (tabPath: string) => {
    setOpenTabs((prev) => {
      const remaining = prev.filter((t) => t.path !== tabPath);
      setActiveTabPath((curActive) => {
        if (curActive !== tabPath) return curActive;
        return remaining.length > 0 ? remaining[remaining.length - 1].path : null;
      });
      return remaining;
    });
    disposeMonacoModel(tabPath);
  };

  useEffect(() => {
    return () => {
      disposeUnusedMonacoModels(new Set());
    };
  }, [workspacePath]);

  const handleSaveFile = async (tabToSave?: OpenTab) => {
    const target = tabToSave || activeTab;
    if (!target) return;
    try {
      await window.xlaude.saveFile(target.path, target.content);
      setOpenTabs((prev) =>
        prev.map((t) =>
          t.path === target.path
            ? { ...t, isDirty: false, diskContent: t.content, hasDiskConflict: false }
            : t
        )
      );
    } catch (err: any) {
      setAlertModalMessage(`Save error: ${err.message}`);
    }
  };
  handleSaveFileRef.current = handleSaveFile;

  const activeActivityState: RealActivityState | undefined = useMemo(() => {
    if (!isRunning) return undefined;
    for (let i = logs.length - 1; i >= 0; i--) {
      const l = logs[i];
      if (l.type === 'approval' && l.decision === 'pending') {
        return 'Waiting for approval';
      }
      if (l.type === 'tool' && l.tool?.status === 'running') {
        return mapToolNameToActivityState(l.tool.name);
      }
    }
    return undefined;
  }, [isRunning, logs]);

  // Task Queue Management
  const handleQueueTask = (promptText?: string) => {
    const text = (promptText || taskInput).trim();
    if (!text) return;
    const item: QueuedTask = {
      id: makeShortId('task'),
      prompt: text,
      planMode,
      createdAt: Date.now(),
    };
    const updated = [...taskQueueRef.current, item];
    taskQueueRef.current = updated;
    setTaskQueue(updated);
    setIsQueuePaused(false);
    setTaskInput('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleRemoveFromQueue = (id: string) => {
    const updated = taskQueueRef.current.filter((t) => t.id !== id);
    taskQueueRef.current = updated;
    setTaskQueue(updated);
  };

  const handleClearQueue = () => {
    taskQueueRef.current = [];
    setTaskQueue([]);
    setIsQueuePaused(false);
  };

  const handleResumeQueue = () => {
    if (isRunning || taskQueueRef.current.length === 0) return;
    setIsQueuePaused(false);
    const next = taskQueueRef.current[0];
    const remaining = taskQueueRef.current.slice(1);
    taskQueueRef.current = remaining;
    setTaskQueue(remaining);
    executeAgentTask(next.prompt, next.planMode);
  };

  const handleFileAttach = (files: FileList | File[] | null) => {
    if (!files) return;
    Array.from(files).forEach((file) => {
      const isImg = file.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(file.name);
      if (isImg) {
        if (file.size > 10 * 1024 * 1024) {
          setAlertModalMessage(`Image ${file.name} exceeds 10MB limit.`);
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          setAttachments((prev) => [
            ...prev,
            {
              id: makeShortId('att'),
              name: file.name,
              type: 'image',
              size: file.size,
              dataUrl: reader.result as string,
              mimeType: file.type || 'image/png',
            },
          ]);
        };
        reader.readAsDataURL(file);
      } else {
        if (file.size > 200 * 1024) {
          setAlertModalMessage(`Text file ${file.name} exceeds 200KB limit.`);
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          setAttachments((prev) => [
            ...prev,
            {
              id: makeShortId('att'),
              name: file.name,
              type: 'text',
              size: file.size,
              textContent: reader.result as string,
            },
          ]);
        };
        reader.readAsText(file);
      }
    });
  };

  const executeAgentTask = async (currentGoal: string, isPlan: boolean) => {
    if (!config?.baseUrl || !config?.selectedModel) {
      onOpenSettings();
      return;
    }

    if (!workspacePath) {
      onSelectWorkspace();
      return;
    }

    setIsRunning(true);
    setFinalStatus(null);
    setLogs((prev) => {
      const updated = [
        ...prev,
        {
          id: `user_${crypto.randomUUID()}`,
          type: 'user' as const,
          content: isPlan ? `[Plan] ${currentGoal}` : currentGoal,
        },
      ];
      return updated.length > 2000 ? updated.slice(updated.length - 2000) : updated;
    });

    const imageAttachments = attachments.filter((a) => a.type === 'image' && a.dataUrl);
    const imagePayload = imageAttachments.length > 0
      ? imageAttachments.map((a) => ({
        name: a.name,
        mimeType: a.mimeType || 'image/png',
        dataUrl: a.dataUrl || '',
      }))
      : undefined;

    const textAttachments = attachments.filter((a) => a.type === 'text' && a.textContent);
    const effectiveGoal = textAttachments.length > 0
      ? [
          currentGoal,
          ...textAttachments.map((a) => `\n[Attached file: ${a.name}]\n\`\`\`\n${a.textContent}\n\`\`\``),
        ].filter(Boolean).join('\n')
      : currentGoal;

    setAttachments([]);

    let wasAborted = false;
    try {
      const result = await window.xlaude.runAgentTask({
        goal: effectiveGoal,
        workspacePath,
        planMode: isPlan,
        images: imagePayload,
      });

      if (result.diffs && result.diffs.length > 0) {
        setPendingDiffs(result.diffs);
      }
      if (result.todos && result.todos.length > 0) {
        setTodos(result.todos);
      }

      if (result.loadedInstructionFiles && result.loadedInstructionFiles.length > 0) {
        setLoadedInstructions(result.loadedInstructionFiles);
      } else {
        setLoadedInstructions([]);
      }
      if (result.instructionNotices && result.instructionNotices.length > 0) {
        setLogs((prev) => [
          ...prev,
          { id: `notice_${crypto.randomUUID()}`, type: 'message', content: result.instructionNotices!.join(' ') },
        ]);
      }

      if (result.reason === 'done') {
        setFinalStatus(isPlan ? 'Plan generated.' : 'Task finished successfully.');
      } else if (result.reason === 'max_turns') {
        const turnLabel = config?.maxTurns === 0 ? 'unlimited' : `${config?.maxTurns || 50} turns`;
        setFinalStatus(`Stopped: Reached maximum turn limit (${turnLabel}).`);
      } else if (result.reason === 'aborted') {
        wasAborted = true;
        setFinalStatus('Task was aborted by user.');
      } else if (result.reason === 'error') {
        setFinalStatus(`Error: ${result.error || result.text || 'Agent execution failed.'}`);
      } else {
        setFinalStatus(`Task ended: ${result.reason}`);
      }
      setTreeRefreshTrigger((prev) => prev + 1);
    } catch (err: any) {
      setFinalStatus(`Error: ${err.message}`);
    } finally {
      setIsRunning(false);

      // Handle queued tasks
      if (wasAborted) {
        if (taskQueueRef.current.length > 0) {
          setIsQueuePaused(true);
        }
      } else if (taskQueueRef.current.length > 0) {
        const next = taskQueueRef.current[0];
        const remaining = taskQueueRef.current.slice(1);
        taskQueueRef.current = remaining;
        setTaskQueue(remaining);

        // Run the next queued task automatically
        setTimeout(() => {
          executeAgentTask(next.prompt, next.planMode);
        }, 150);
      }
    }
  };

  const handleRunAgentTask = async (overridePrompt?: string, overridePlanMode?: boolean) => {
    const trimmed = (overridePrompt !== undefined ? overridePrompt : taskInput).trim();
    const effectivePlanMode = overridePlanMode !== undefined ? overridePlanMode : planMode;
    if (!trimmed) return;

    // Handle Slash Commands before queuing
    if (trimmed === '/new' || trimmed === '/plan' || trimmed === '/undo' || trimmed === '/clear') {
      if (isRunning) {
        setAlertModalMessage(`Stop the running agent task before running ${trimmed}.`);
        setTaskInput('');
        return;
      }
    }
    if (trimmed === '/new') {
      await window.xlaude.newAgentSession();
      if (workspacePath && window.xlaude?.clearIdeHistory) {
        await window.xlaude.clearIdeHistory(workspacePath);
      }
      setLogs([]);
      setTodos([]);
      setPendingDiffs([]);
      setFinalStatus('Started new agent session.');
      try {
        localStorage.removeItem(`xlaude_ide_logs_${workspacePath || 'global'}`);
        localStorage.removeItem(`xlaude_ide_todos_${workspacePath || 'global'}`);
        localStorage.removeItem(`xlaude_ide_status_${workspacePath || 'global'}`);
      } catch { }
      setTaskInput('');
      return;
    }
    if (trimmed === '/plan') {
      setPlanMode((prev) => !prev);
      setTaskInput('');
      return;
    }
    if (trimmed === '/undo') {
      handleUndoTask();
      setTaskInput('');
      return;
    }
    if (trimmed === '/clear') {
      setLogs([]);
      if (workspacePath && window.xlaude?.saveIdeHistory) {
        window.xlaude.saveIdeHistory({
          workspacePath,
          logs: [],
          todos,
          finalStatus,
        }).catch(() => { });
      }
      try {
        localStorage.removeItem(`xlaude_ide_logs_${workspacePath || 'global'}`);
      } catch { }
      setTaskInput('');
      return;
    }
    if (trimmed === '/skills') {
      try {
        const installed = await window.xlaude.listSkills(workspacePath || undefined);
        const skillListText = installed.length > 0
          ? `### Installed AI Skills (${installed.length})\n\n` + installed.map((s) => `• **${s.name}** (${s.scope})\n  ${s.description}\n  \`${s.path}\``).join('\n\n')
          : `No skills installed yet. You can install skills in **Settings > Skills** or tell the agent:\n\`install this skill https://github.com/XNCORP\``;
        setLogs((prev) => [
          ...prev,
          {
            id: `skill_${crypto.randomUUID()}`,
            type: 'message',
            content: skillListText,
          },
        ]);
      } catch (err: any) {
        setLogs((prev) => [
          ...prev,
          { id: `err_${crypto.randomUUID()}`, type: 'message', content: `Error fetching skills: ${err.message}` },
        ]);
      }
      setTaskInput('');
      return;
    }

    // Queue normal prompts while a task is currently running
    if (isRunning) {
      handleQueueTask(trimmed);
      return;
    }

    setTaskInput('');
    await executeAgentTask(trimmed, effectivePlanMode);
  };

  const handleUndoTask = async () => {
    try {
      const res = await window.xlaude.undoAgentTask();
      if (res.success) {
        setAlertModalMessage(res.message);
        setTreeRefreshTrigger((prev) => prev + 1);
        setPendingDiffs([]);
      } else {
        setAlertModalMessage(`Undo failed: ${res.message}`);
      }
    } catch (err: any) {
      setAlertModalMessage(`Undo error: ${err.message}`);
    }
  };

  const handleApproveAction = async (id: string, allow: boolean, remember: boolean = false) => {
    try {
      const accepted = await window.xlaude.approveAgentAction(id, allow, remember);
      const nextDecision: 'allowed' | 'denied' | 'expired' = allow
        ? (accepted ? 'allowed' : 'expired')
        : 'denied';
      setLogs((prev) =>
        prev.map((log) => (log.id === id ? { ...log, decision: nextDecision } : log))
      );
    } catch (err: any) {
      console.error('Approval submission error:', err);
      setLogs((prev) =>
        prev.map((log) => (log.id === id ? { ...log, decision: 'expired' } : log))
      );
    }
  };

  const handlePermissionModeChange = async (newMode: PermissionMode) => {
    if (isRunning) {
      setAlertModalMessage('Stop the running agent task before changing the permission mode.');
      return;
    }
    if (newMode === 'auto-all') {
      setShowAutoAllConfirm(true);
      return;
    }
    const prevMode = permissionMode;
    try {
      const saved = onSaveConfig
        ? await onSaveConfig({ permissionMode: newMode })
        : await window.xlaude.saveConfig({ permissionMode: newMode });
      setPermissionMode((saved && saved.permissionMode) ? saved.permissionMode : newMode);
    } catch (err: any) {
      setPermissionMode(prevMode);
      console.error('Failed to save permission mode:', err);
      setAlertModalMessage(err?.message || 'Failed to save permission mode.');
    }
  };

  const handleConfirmAutoAll = async (confirmed: boolean) => {
    setShowAutoAllConfirm(false);
    if (!confirmed) return;
    if (isRunning) {
      setAlertModalMessage('Stop the running agent task before enabling Auto-All mode.');
      return;
    }
    const prevMode = permissionMode;
    try {
      const saved = onSaveConfig
        ? await onSaveConfig({ permissionMode: 'auto-all' })
        : await window.xlaude.saveConfig({ permissionMode: 'auto-all' });
      setPermissionMode((saved && saved.permissionMode) ? saved.permissionMode : 'auto-all');
    } catch (err: any) {
      setPermissionMode(prevMode);
      console.error('Failed to save permission mode:', err);
      const msg = err?.message || '';
      setAlertModalMessage(msg || 'Failed to enable Auto-All mode.');
    }
  };

  // Slash commands catalog
  const availableCommands = useMemo(() => {
    const builtins = [
      {
        id: 'plan',
        name: '/plan',
        label: 'plan',
        description: 'Toggle Plan Mode (read-only architectural analysis)',
        icon: ListTodo,
      },
      {
        id: 'skills',
        name: '/skills',
        label: 'skills',
        description: 'List installed AI skills and instructions',
        icon: Sparkles,
      },
      {
        id: 'undo',
        name: '/undo',
        label: 'undo',
        description: 'Revert file modifications from the last agent cycle',
        icon: RotateCcw,
      },
      {
        id: 'new',
        name: '/new',
        label: 'new',
        description: 'Reset agent session and start fresh',
        icon: Play,
      },
      {
        id: 'clear',
        name: '/clear',
        label: 'clear',
        description: 'Clear the agent event logs',
        icon: Trash2,
      },
    ];

    const skillCommands = installedSkills.map((s) => ({
      id: `skill_${s.name}`,
      name: `/${s.name}`,
      label: s.name,
      description: s.description || `Run the ${s.name} specialized skill`,
      icon: Sparkles,
    }));

    return [...builtins, ...skillCommands];
  }, [installedSkills]);

  const filteredCommands = useMemo(() => {
    if (slashQuery === null) return [];
    const q = slashQuery.trim().toLowerCase();
    if (!q) return availableCommands;
    return availableCommands.filter(
      (cmd) => cmd.label.toLowerCase().includes(q) || cmd.description.toLowerCase().includes(q)
    );
  }, [availableCommands, slashQuery]);

  // Reset textarea height whenever input is cleared (e.g. after sending)
  useEffect(() => {
    if (!taskInput && textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  }, [taskInput]);

  // Textarea input and @file handling
  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setTaskInput(val);

    // Auto-grow
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 160)}px`;
    }

    // Check for @mention
    const cursor = e.target.selectionStart || 0;
    const textBefore = val.slice(0, cursor);
    const lastAt = textBefore.lastIndexOf('@');
    if (lastAt !== -1 && !/\s/.test(textBefore.slice(lastAt + 1))) {
      const q = textBefore.slice(lastAt + 1).toLowerCase();
      setMentionQuery(q);
      const matches = allWorkspaceFiles
        .map((p) => (workspacePath ? p.replace(workspacePath, '').replace(/^[\\\/]+/, '') : p))
        .filter((rel) => rel.toLowerCase().includes(q))
        .slice(0, 10);
      setMentionFiles(matches);
      setMentionIdx(0);
      setSlashQuery(null);
      return;
    } else {
      setMentionQuery(null);
    }

    // Check for /slash command
    const slashMatch = textBefore.match(/(?:^|\s)\/([a-zA-Z0-9_-]*)$/);
    if (slashMatch) {
      const q = slashMatch[1].toLowerCase();
      setSlashQuery(q);
      setSlashIdx(0);
    } else {
      setSlashQuery(null);
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Slash commands keyboard navigation
    if (slashQuery !== null && filteredCommands.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashIdx((prev) => (prev + 1) % filteredCommands.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashIdx((prev) => (prev - 1 + filteredCommands.length) % filteredCommands.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const safeIdx = Math.min(slashIdx, filteredCommands.length - 1);
        if (filteredCommands[safeIdx]) insertSlashCommand(filteredCommands[safeIdx]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setSlashQuery(null);
        return;
      }
    }

    // @file mention keyboard navigation
    if (mentionQuery !== null && mentionFiles.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionIdx((prev) => (prev + 1) % mentionFiles.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionIdx((prev) => (prev - 1 + mentionFiles.length) % mentionFiles.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const safeIdx = Math.min(mentionIdx, mentionFiles.length - 1);
        if (mentionFiles[safeIdx]) insertMention(mentionFiles[safeIdx]);
        return;
      }
      if (e.key === 'Escape') {
        setMentionQuery(null);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleRunAgentTask();
    }
  };

  const insertSlashCommand = (cmd: { name: string }) => {
    if (!textareaRef.current) return;
    const cursor = textareaRef.current.selectionStart || 0;
    const textBefore = taskInput.slice(0, cursor);
    const textAfter = taskInput.slice(cursor);
    const lastSlash = textBefore.lastIndexOf('/');
    if (lastSlash !== -1) {
      const updated = textBefore.slice(0, lastSlash) + `${cmd.name} ` + textAfter;
      setTaskInput(updated);
      setSlashQuery(null);
      setTimeout(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          const newPos = lastSlash + cmd.name.length + 1;
          textareaRef.current.setSelectionRange(newPos, newPos);
        }
      }, 10);
    }
  };

  const insertMention = (relPath: string) => {
    if (!textareaRef.current) return;
    const cursor = textareaRef.current.selectionStart || 0;
    const textBefore = taskInput.slice(0, cursor);
    const textAfter = taskInput.slice(cursor);
    const lastAt = textBefore.lastIndexOf('@');
    const updated = textBefore.slice(0, lastAt) + `@${relPath} ` + textAfter;
    setTaskInput(updated);
    setMentionQuery(null);
    setTimeout(() => textareaRef.current?.focus(), 10);
  };

  const hasPlan = useMemo(() => {
    return logs.some(
      (l) =>
        l.type === 'message' &&
        (l.content?.toLowerCase().includes('plan') ||
          l.content?.includes('1.') ||
          l.content?.includes('- [ ]'))
    );
  }, [logs]);

  const sessionTokenEstimate = useMemo(() => {
    let chars = 0;
    for (const log of logs) {
      if (log.content) chars += log.content.length;
      if (log.tool?.output) chars += Math.min(log.tool.output.length, 1000);
    }
    const est = Math.ceil(chars / 4);
    if (est >= 1000) {
      return `~${(est / 1000).toFixed(1)}k ctx`;
    }
    return `${est} ctx`;
  }, [logs]);

  return (
    <div className="flex-1 flex flex-col h-full bg-main text-primary overflow-hidden select-none text-[13px]">
      {/* IDE Top Bar: Height 48px, padding 0 16px, items gap 12px */}
      <div className="h-12 border-b border-divider bg-sidebar flex items-center justify-between px-4 shrink-0 gap-3 flex-nowrap min-w-0">
        <div className="flex items-center gap-3 shrink-0 min-w-0">
          <div className="flex items-center gap-2 text-muted text-[13px] font-medium shrink-0 min-w-0">
            <Folder className="w-4 h-4 text-muted shrink-0" />
            <span className="truncate max-w-[120px] lg:max-w-[180px]">
              {workspacePath ? workspacePath.split(/[\\/]/).pop() : 'No project'}
            </span>
          </div>

          {/* Mode Switcher icon-only in IDE top bar */}
          <div className="shrink-0">
            <ModeSwitcher mode={mode} onModeChange={onModeChange} variant="compact" />
          </div>

          {/* XENIDE.md badge if active */}
          {workspacePath && (
            <div className="shrink-0">
              {hasXlaudeMd ? (
                <div className="flex items-center gap-1.5">
                  <span
                    className="px-2 py-0.5 rounded-full bg-success-soft text-success border border-success/30 text-[11px] font-medium flex items-center gap-1 shrink-0 whitespace-nowrap"
                    title={loadedInstructions.length > 0 ? `Loaded: ${loadedInstructions.join(', ')}` : 'Workspace instructions file'}
                  >
                    <FileCheck className="w-3 h-3" /> XENIDE.md{loadedInstructions.length > 0 ? ` (${loadedInstructions.length})` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      const next = await window.xlaude.setWorkspaceTrust?.(!isWorkspaceTrusted);
                      if (typeof next === 'boolean') setIsWorkspaceTrusted(next);
                    }}
                    className={`px-2 py-0.5 rounded-full text-[11px] border transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
                      isWorkspaceTrusted
                        ? 'bg-success-soft text-success border-success/30'
                        : 'bg-warning-soft text-warning border-warning/30 hover:opacity-90'
                    }`}
                    title={isWorkspaceTrusted ? 'Workspace instructions and local skills are trusted (click to untrust)' : 'Workspace instructions and local skills are skipped until trusted (click to trust)'}
                  >
                    {isWorkspaceTrusted ? 'Trusted' : 'Untrusted (Trust)'}
                  </button>
                </div>
              ) : (
                <button
                  onClick={async () => {
                    await window.xlaude.createXlaudeMd();
                    setHasXlaudeMd(true);
                    setTreeRefreshTrigger((p) => p + 1);
                  }}
                  className="px-2 py-0.5 rounded-full bg-app hover:bg-hover border border-divider text-muted hover:text-primary text-[11px] transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                >
                  + Add XENIDE.md
                </button>
              )}
            </div>
          )}

          {/* Search icon button for compact tier (900-1023px) */}
          <button
            type="button"
            onClick={() => setQuickOpenState({ isOpen: true, mode: 'file' })}
            className="lg:hidden w-8 h-8 rounded-[8px] bg-app hover:bg-hover flex items-center justify-center text-muted hover:text-secondary transition-colors cursor-pointer shrink-0"
            title="Search files or run command"
            aria-label="Search files or run command"
          >
            <Search className="w-4 h-4 shrink-0" />
          </button>
        </div>

        {/* Center: ONE command bar (>= 1024px) */}
        <button
          type="button"
          onClick={() => setQuickOpenState({ isOpen: true, mode: 'file' })}
          className="hidden lg:flex flex-1 min-w-0 max-w-[420px] h-8 bg-app rounded-[8px] items-center px-3 text-muted hover:text-secondary hover:bg-hover transition-colors cursor-pointer group shrink mx-2"
          title="Search files or run command"
          aria-label="Search files or run command"
        >
          <Search className="w-3.5 h-3.5 mr-2 text-muted group-hover:text-secondary shrink-0" />
          <span className="text-[13px] flex-1 text-left truncate">Search files or run command</span>
        </button>

        {/* Right header controls */}
        <div className="flex items-center gap-3 shrink-0 whitespace-nowrap">
          {/* Pending Changes Review Button */}
          {pendingDiffs.length > 0 && (
            <button
              onClick={() => setShowDiffModal(true)}
              className="flex items-center gap-1.5 h-8 px-3 rounded-[8px] bg-elevated hover:bg-hover text-primary text-[12px] font-medium transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              <FileCode className="w-3.5 h-3.5 text-accent shrink-0" />
              <span>Review changes ({pendingDiffs.length})</span>
            </button>
          )}

          {/* Undo task button */}
          {workspacePath && (
            <button
              onClick={handleUndoTask}
              title="Undo last agent task (file edits only)"
              className="flex items-center gap-1 h-8 px-3 rounded-[8px] hover:bg-hover text-muted hover:text-primary text-[12px] transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>Undo</span>
            </button>
          )}

          {/* Real Effort Mode & Model Selector */}
          <div className="shrink-0">
            <ModelEffortSelector
              config={config}
              selectedModel={config?.selectedModel || ''}
              onSelectModel={(newModel) => {
                onSaveConfig?.({ selectedModel: newModel });
              }}
              effortMode={effortMode}
              onSelectEffort={(newEffort) => {
                onSelectEffort?.(newEffort);
              }}
              onOpenSettings={onOpenSettings}
              displayModelName={displayModelName}
              variant="ide"
              onSaveConfig={onSaveConfig}
            />
          </div>

          {/* ONE Open Project button: icon + text on xl (>= 1280), icon only below 1280 */}
          <button
            onClick={onSelectWorkspace}
            className="h-8 px-2.5 xl:px-3 rounded-[8px] bg-elevated hover:bg-hover text-primary text-[12px] font-medium flex items-center gap-2 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            title="Open Project Folder"
            aria-label="Open Project Folder"
          >
            <FolderOpen className="w-3.5 h-3.5 text-secondary shrink-0" />
            <span className="hidden xl:inline">Open Project</span>
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      {!workspacePath ? (
        <div className="flex-1 flex flex-col items-center justify-center bg-main p-6 text-center select-none">
          <Folder className="w-12 h-12 mb-4 text-muted/60" />
          <h2 className="text-[18px] font-semibold text-primary mb-2">Open a project to start</h2>
          <p className="text-[13px] text-muted max-w-[380px] mb-6 leading-relaxed">
            Open a directory to browse files, run commands, and let the agent edit code.
          </p>
          <div className="flex items-center gap-3">
            <button
              onClick={onSelectWorkspace}
              className="h-9 px-4 rounded-[8px] bg-accent hover:bg-accent-hover text-[var(--on-accent)] text-[13px] font-semibold flex items-center gap-2 transition-colors cursor-pointer shadow-sm"
            >
              <FolderOpen className="w-4 h-4" />
              <span>Open Project Folder</span>
            </button>
            {onModeChange && (
              <button
                onClick={() => onModeChange('chat')}
                className="h-9 px-4 rounded-[8px] hover:bg-hover text-secondary hover:text-primary text-[13px] font-medium transition-colors cursor-pointer"
              >
                Switch to Chat Mode
              </button>
            )}
          </div>
        </div>
      ) : (
        /* 3-Pane Layout */
        <div className="flex-1 flex overflow-hidden">
          {/* Left Pane: File Tree */}
          <div
            style={{ width: isSidebarOpen ? `${treeWidth}px` : '0px' }}
            className={`shrink-0 h-full overflow-hidden flex flex-col transition-all duration-150 ease-out bg-sidebar border-r border-divider ${isSidebarOpen ? 'opacity-100' : 'opacity-0 border-r-0 pointer-events-none'
              }`}
          >
            <div className="flex-1 overflow-hidden flex flex-col min-h-0">
              {isWorkspaceReady ? (
                <FileTree
                  workspacePath={workspacePath!}
                  selectedFilePath={activeTabPath}
                  onSelectFile={handleOpenFile}
                  refreshTrigger={treeRefreshTrigger}
                />
              ) : (
                <div className="p-3 text-[12px] text-muted select-none">
                  {isWorkspaceChecking ? 'Validating project folder...' : 'Project folder unavailable'}
                </div>
              )}
            </div>
          </div>

          {/* Tree Resize Handle */}
          {isSidebarOpen && (
            <div
              onMouseDown={(e) => {
                e.preventDefault();
                const startX = e.clientX;
                const startWidth = treeWidth;
                let latestW = startWidth;
                const onMouseMove = (moveEvent: MouseEvent) => {
                  latestW = Math.max(160, Math.min(500, startWidth + (moveEvent.clientX - startX)));
                  setTreeWidth(latestW);
                };
                const onMouseUp = () => {
                  window.removeEventListener('mousemove', onMouseMove);
                  window.removeEventListener('mouseup', onMouseUp);
                  activeDragCleanupRef.current = null;
                  localStorage.setItem('xlaude_ide_pane_tree', String(latestW));
                };
                if (activeDragCleanupRef.current) activeDragCleanupRef.current();
                activeDragCleanupRef.current = () => {
                  window.removeEventListener('mousemove', onMouseMove);
                  window.removeEventListener('mouseup', onMouseUp);
                };
                window.addEventListener('mousemove', onMouseMove);
                window.addEventListener('mouseup', onMouseUp);
              }}
              className="w-1 hover:w-1.5 hover:bg-accent cursor-col-resize transition-all bg-divider shrink-0 z-10"
            />
          )}

          {/* Center Pane: Monaco Editor Tabs & Editor */}
          <div className="flex-1 flex flex-col min-w-0 h-full bg-main overflow-hidden">
            {/* Tabs bar */}
            <div className="h-9 bg-sidebar border-b border-divider flex items-center px-1 overflow-x-auto shrink-0 select-none">
              {!isSidebarOpen && onToggleSidebar && (
                <button
                  type="button"
                  onClick={onToggleSidebar}
                  className="p-1 mr-1 rounded hover:bg-hover text-muted hover:text-primary transition-colors cursor-pointer shrink-0"
                  title="Expand sidebar"
                  aria-label="Expand sidebar"
                >
                  <PanelLeftOpen className="w-3.5 h-3.5 text-accent" />
                </button>
              )}
              {openTabs.map((tab) => {
                const isActive = tab.path === activeTabPath;
                return (
                  <div
                    key={tab.path}
                    onClick={() => setActiveTabPath(tab.path)}
                    onAuxClick={(e) => {
                      if (e.button === 1) handleCloseTab(e, tab);
                    }}
                    className={`group flex items-center gap-2 px-3 h-9 border-r border-divider cursor-pointer transition-colors max-w-[200px] ${isActive
                      ? 'bg-main text-primary font-medium border-t-2 border-t-accent'
                      : 'bg-sidebar text-muted hover:text-primary hover:bg-hover'
                      }`}
                  >
                    <FileCode className="w-3.5 h-3.5 shrink-0 text-accent" />
                    <span className="truncate text-[13px]">{tab.name}</span>
                    {tab.isDirty ? (
                      <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" title="Unsaved changes" />
                    ) : (
                      <button
                        onClick={(e) => handleCloseTab(e, tab)}
                        className="p-0.5 rounded-[4px] opacity-0 group-hover:opacity-100 hover:bg-hover text-muted hover:text-primary transition-opacity"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Breadcrumb bar below tabs */}
            {activeTab && (
              <div className="h-[26px] bg-main border-b border-divider/50 px-3 flex items-center text-[12px] text-muted shrink-0 select-none">
                <span className="truncate">
                  {activeTab.path
                    .replace(workspacePath || '', '')
                    .replace(/^[\\/]/, '')
                    .split(/[\\/]/)
                    .join(' > ')}
                </span>
              </div>
            )}

            {/* External conflict banner (D3) */}
            {activeTab?.hasDiskConflict && (
              <div className="bg-warning/10 border-b border-warning/20 px-3 py-1.5 flex items-center justify-between text-[12px] text-warning">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-warning" />
                  <span>File changed on disk.</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setOpenTabs((prev) =>
                        prev.map((t) =>
                          t.path === activeTab.path
                            ? { ...t, content: t.diskContent, isDirty: false, hasDiskConflict: false }
                            : t
                        )
                      );
                    }}
                    className="px-2 py-0.5 rounded-[6px] bg-warning/20 hover:bg-warning/30 text-[11px] font-medium"
                  >
                    Reload
                  </button>
                  <button
                    onClick={() => {
                      setOpenTabs((prev) =>
                        prev.map((t) => (t.path === activeTab.path ? { ...t, hasDiskConflict: false } : t))
                      );
                    }}
                    className="px-2 py-0.5 rounded-[6px] bg-elevated hover:bg-hover text-[11px]"
                  >
                    Keep mine
                  </button>
                  <button
                    onClick={() => {
                      setPendingDiffs([
                        {
                          path: activeTab.name,
                          before: activeTab.diskContent,
                          after: activeTab.content,
                          additions: 0,
                          deletions: 0,
                        },
                      ]);
                      setShowDiffModal(true);
                    }}
                    className="px-2 py-0.5 rounded-[6px] bg-accent text-primary hover:bg-accent-hover text-[11px]"
                  >
                    Compare
                  </button>
                </div>
              </div>
            )}

            {/* Monaco Editor Canvas */}
            <div className="flex-1 overflow-hidden relative bg-main">
              {activeTab ? (
                <Editor
                  key={activeTab.path}
                  height="100%"
                  path={activeTab.path}
                  language={getLanguageForFile(activeTab.path)}
                  value={activeTab.content}
                  theme={monacoTheme}
                  onChange={(val) => {
                    const editingPath = activeTab.path;
                    const newContent = val ?? '';
                    setOpenTabs((prev) =>
                      prev.map((t) =>
                        t.path === editingPath
                          ? { ...t, content: newContent, isDirty: newContent !== t.diskContent }
                          : t
                      )
                    );
                  }}
                  options={{
                    fontSize: 13,
                    fontFamily: '"JetBrains Mono", Consolas, Monaco, monospace',
                    minimap: { enabled: true },
                    scrollBeyondLastLine: false,
                    wordWrap: 'on',
                    automaticLayout: true,
                  }}
                />
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-muted select-none">
                  <FileCode className="w-10 h-10 mb-3 text-muted/40" />
                  <p className="text-[13px]">Select a file to view and edit</p>
                </div>
              )}
            </div>
          </div>

          {/* Right Pane Resize Handle */}
          <div
            onMouseDown={(e) => {
              e.preventDefault();
              const startX = e.clientX;
              const startWidth = rightWidth;
              let latestW = startWidth;
              const onMouseMove = (moveEvent: MouseEvent) => {
                latestW = Math.max(360, Math.min(800, startWidth - (moveEvent.clientX - startX)));
                setRightWidth(latestW);
              };
              const onMouseUp = () => {
                window.removeEventListener('mousemove', onMouseMove);
                window.removeEventListener('mouseup', onMouseUp);
                activeDragCleanupRef.current = null;
                localStorage.setItem('xlaude_ide_pane_right', String(latestW));
              };
              if (activeDragCleanupRef.current) activeDragCleanupRef.current();
              activeDragCleanupRef.current = () => {
                window.removeEventListener('mousemove', onMouseMove);
                window.removeEventListener('mouseup', onMouseUp);
              };
              window.addEventListener('mousemove', onMouseMove);
              window.addEventListener('mouseup', onMouseUp);
            }}
            className="w-1 hover:w-1.5 hover:bg-accent cursor-col-resize transition-all bg-divider shrink-0 z-10"
          />

          {/* Right Pane: Agent Log & Terminal */}
          <div style={{ width: `${rightWidth}px` }} className="shrink-0 h-full flex flex-col bg-sidebar border-l border-divider overflow-hidden">
            {/* Header tabs: Agent Log vs Terminal (aligned with 40px chrome height) */}
            <div className="h-10 border-b border-divider bg-sidebar flex items-center justify-between px-2 shrink-0">
              <div className="flex items-center gap-1 h-full">
                <button
                  onClick={() => setRightTab('agent')}
                  className={`h-full px-3 text-[13px] font-medium transition-colors flex items-center gap-1.5 border-b-2 cursor-pointer ${rightTab === 'agent'
                    ? 'border-accent text-primary'
                    : 'border-transparent text-muted hover:text-secondary'
                    }`}
                >
                  <Code2 className="w-3.5 h-3.5" /> Agent Log
                </button>
                <button
                  onClick={() => {
                    setHasOpenedTerminal(true);
                    setRightTab('terminal');
                  }}
                  className={`h-full px-3 text-[13px] font-medium transition-colors flex items-center gap-1.5 border-b-2 cursor-pointer ${rightTab === 'terminal'
                    ? 'border-accent text-primary'
                    : 'border-transparent text-muted hover:text-secondary'
                    }`}
                >
                  <TerminalIcon className="w-3.5 h-3.5" /> Terminal
                </button>
              </div>
            </div>

            {/* Right Pane Content */}
            {workspacePath && isWorkspaceReady ? (
              hasOpenedTerminal ? (
                <div className={rightTab === 'terminal' ? 'flex-1 overflow-hidden' : 'hidden'}>
                  <Suspense fallback={<div className="p-4 text-[12px] text-muted">Loading terminal...</div>}>
                    <TerminalView
                      workspacePath={workspacePath}
                      workspaceGeneration={workspaceGeneration}
                      isPanelVisible={rightTab === 'terminal' && mode === 'ide'}
                    />
                  </Suspense>
                </div>
              ) : null
            ) : rightTab === 'terminal' ? (
              <div className="flex-1 overflow-hidden">
                <div className="h-full flex items-center justify-center text-muted italic text-[12px]">
                  {isWorkspaceMissingOrInvalid ? 'Project folder unavailable' : 'Open a workspace to launch terminal'}
                </div>
              </div>
            ) : null}
            {rightTab !== 'terminal' && (
              <div
                className="flex-1 flex flex-col overflow-hidden relative"
                onDragEnter={(e) => {
                  e.preventDefault();
                  dragCounterRef.current += 1;
                  setIsDraggingFile(true);
                  e.dataTransfer.dropEffect = 'copy';
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'copy';
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
                  if (dragCounterRef.current === 0) setIsDraggingFile(false);
                }}
                onDrop={async (e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  dragCounterRef.current = 0;
                  setIsDraggingFile(false);

                  const xenideFile = e.dataTransfer.getData('application/x-xenide-file');
                  if (xenideFile && window.xlaude?.readFile) {
                    try {
                      const content = await window.xlaude.readFile(xenideFile);
                      const name = xenideFile.split(/[\\/]/).pop() || xenideFile;
                      setAttachments((prev) => [
                        ...prev,
                        {
                          id: makeShortId('att'),
                          name,
                          type: 'text',
                          size: content.length,
                          textContent: content,
                        },
                      ]);
                    } catch { /* ignore unreadable */ }
                    return;
                  }

                  if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                    handleFileAttach(e.dataTransfer.files);
                  } else if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
                    const dropped: File[] = [];
                    for (let i = 0; i < e.dataTransfer.items.length; i++) {
                      const item = e.dataTransfer.items[i];
                      if (item.kind === 'file') {
                        const f = item.getAsFile();
                        if (f) dropped.push(f);
                      }
                    }
                    if (dropped.length > 0) handleFileAttach(dropped);
                  }
                }}
              >
                {isDraggingFile && (
                  <div className="absolute inset-2 z-50 rounded-[12px] border-2 border-dashed border-accent bg-app/90 flex items-center justify-center pointer-events-none">
                    <span className="text-sm font-medium text-accent">Drop files to attach</span>
                  </div>
                )}
                {/* Todos Checklist Card (D11) */}
                {todos.length > 0 && (
                  <div className="p-3 border-b border-divider bg-app">
                    <div className="flex items-center gap-1.5 text-[12px] font-medium text-primary mb-2">
                      <ListTodo className="w-4 h-4 text-accent" />
                      <span>Tasks ({todos.filter((t) => t.status === 'completed').length}/{todos.length})</span>
                    </div>
                    <div className="space-y-1.5 max-h-32 overflow-y-auto">
                      {todos.map((todo, idx) => (
                        <div key={idx} className="flex items-center gap-2 text-[12px]">
                          {todo.status === 'completed' && <CheckCircle className="w-3.5 h-3.5 text-success shrink-0" />}
                          {todo.status === 'in_progress' && <Clock className="w-3.5 h-3.5 text-accent animate-spin shrink-0" />}
                          {todo.status === 'cancelled' && <X className="w-3.5 h-3.5 text-danger shrink-0" />}
                          {todo.status === 'pending' && <span className="w-3.5 h-3.5 rounded-full border border-divider shrink-0" />}
                          <span className={todo.status === 'completed' ? 'line-through text-muted' : 'text-primary'}>
                            {todo.task}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Log messages scroll area */}
                <div className="flex-1 overflow-y-auto p-[16px] flex flex-col gap-[12px] ide-log-list">
                  {logs.length === 0 ? null : (
                    logs.map((log, logIdx) => {
                      const prevLog = logIdx > 0 ? logs[logIdx - 1] : null;
                      if (log.type === 'user') {
                        return (
                          <UserMessage
                            key={log.id}
                            id={log.id}
                            content={log.content || ''}
                            compact
                            onCopy={(text) => handleCopyText(log.id, text)}
                            isCopied={copiedId === log.id}
                          />
                        );
                      }

                      if (log.type === 'message') {
                        const afterTool = prevLog?.type === 'tool';
                        const isNewLog = !seenLogIdsRef.current.has(log.id);
                        return (
                          <div key={log.id} className={`shrink-0${afterTool ? ' mt-[4px]' : ''}${isNewLog ? ' xenide-enter-message' : ''}`}>
                            <AssistantMessage
                              id={log.id}
                              content={log.content || ''}
                              compact
                              serif={Boolean(config?.serifAssistantText)}
                              onCopy={(text) => handleCopyText(log.id, text)}
                              isCopied={copiedId === log.id}
                            />
                          </div>
                        );
                      }

                      if (log.type === 'tool' && log.tool) {
                        const isExpanded = expandedToolIds.has(log.id);
                        const outputLines = (log.tool.output || '').split('\n');
                        const isLongOutput = outputLines.length > 12;
                        const filePath = log.tool.input?.path;
                        const toolCopyId = `tool-${log.id}`;
                        const isCopied = copiedId === toolCopyId;
                        const afterTool = prevLog?.type === 'tool';
                        const isNewLog = !seenLogIdsRef.current.has(log.id);

                        return (
                          <ErrorBoundary key={log.id} isCard fallbackTitle={`Tool card error: ${log.tool.name}`}>
                            <div className={`${afterTool ? '-mt-[4px] ' : ''}${isNewLog ? 'xenide-enter-card ' : ''}shrink-0 rounded-[8px] border border-divider bg-app text-[12px] overflow-hidden`}>
                              <div className="flex items-center justify-between px-3 py-2 bg-elevated/60 border-b border-divider">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-accent font-medium">{log.tool.name}</span>
                                  {filePath && (
                                    <button
                                      onClick={() => handleOpenFile(joinWorkspacePath(workspacePath, filePath))}
                                      className="px-1.5 py-0.5 rounded-[4px] bg-hover text-muted hover:text-primary text-[11px] font-mono flex items-center gap-1 cursor-pointer"
                                      aria-label={`Open file ${filePath}`}
                                    >
                                      <span>{filePath}</span>
                                      <ExternalLink className="w-2.5 h-2.5" />
                                    </button>
                                  )}
                                </div>
                                <div className="flex items-center gap-2">
                                  {log.tool.output && (
                                    <button
                                      onClick={() => handleCopyText(toolCopyId, log.tool?.output || '')}
                                      className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-elevated border border-divider text-[10px] text-muted hover:text-primary transition-colors cursor-pointer"
                                      title="Copy output"
                                      aria-label="Copy tool output"
                                    >
                                      {isCopied ? (
                                        <>
                                          <Check className="w-2.5 h-2.5 text-success" />
                                          <span className="text-success text-[10px]">Copied</span>
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="w-2.5 h-2.5" />
                                          <span>Copy</span>
                                        </>
                                      )}
                                    </button>
                                  )}
                                  <span className={`text-[11px] font-medium ${log.tool.status === 'running' ? 'text-accent' : log.tool.status === 'error' ? 'text-danger' : 'text-success'
                                    }`}>
                                    {log.tool.status === 'running' ? 'Running...' : log.tool.status === 'error' ? 'Error' : 'Done'}
                                  </span>
                                </div>
                              </div>

                              {log.tool.output && (
                                <div className="px-3 py-[10px] font-mono text-[12px] leading-[1.5] max-h-[240px] bg-[var(--bg-code)] overflow-auto text-primary tool-output select-text">
                                  <pre className="whitespace-pre-wrap select-text">
                                    {isLongOutput && !isExpanded
                                      ? outputLines.slice(0, 12).join('\n') + `\n... [${outputLines.length - 12} more lines]`
                                      : log.tool.output}
                                  </pre>
                                  {isLongOutput && (
                                    <button
                                      onClick={() => {
                                        setExpandedToolIds((prev) => {
                                          const next = new Set(prev);
                                          if (next.has(log.id)) next.delete(log.id);
                                          else next.add(log.id);
                                          return next;
                                        });
                                      }}
                                      className="mt-2 text-accent hover:underline text-[11px] cursor-pointer"
                                      aria-label="Toggle tool output expansion"
                                    >
                                      {isExpanded ? 'Collapse output' : `Show all ${outputLines.length} lines`}
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          </ErrorBoundary>
                        );
                      }

                      if (log.type === 'approval' && log.approval) {
                        const app = log.approval;
                        const isSecret = Boolean(app.isSecret);
                        const isCompound = Boolean(app.isCompound);
                        const isOutside = Boolean(app.isOutside);
                        const isMcp = Boolean(app.isMcp);
                        const hideRemember = isSecret || isCompound || isMcp || app.tool === 'install_skill';
                        const rememberChecked = Boolean(approvalRememberMap[log.id]);
                        const afterTool = prevLog?.type === 'tool';

                        return (
                          <div
                            key={log.id}
                            role="region"
                            aria-label="Action Approval Required"
                            tabIndex={-1}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape' && log.decision === 'pending') {
                                e.stopPropagation();
                                handleApproveAction(log.id, false, false);
                              }
                            }}
                            className={`${afterTool ? '-mt-[4px] ' : ''}shrink-0 px-[14px] py-[12px] bg-elevated border border-accent/40 rounded-[12px] flex flex-col gap-[10px]`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 text-accent font-semibold text-[12px]">
                                <ShieldAlert className="w-4 h-4" />
                                <span>Action Approval Required</span>
                              </div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {isSecret && (
                                  <span className="bg-warning-soft text-warning border border-warning/30 px-2 py-0.5 rounded text-[10px] font-semibold">
                                    Secret Path
                                  </span>
                                )}
                                {isCompound && (
                                  <span className="bg-warning-soft text-warning border border-warning/30 px-2 py-0.5 rounded text-[10px] font-semibold">
                                    Compound Command
                                  </span>
                                )}
                                {isOutside && (
                                  <span className="bg-danger-soft text-danger border border-danger/30 px-2 py-0.5 rounded text-[10px] font-semibold">
                                    Outside Workspace
                                  </span>
                                )}
                              </div>
                            </div>
                            <p className="text-[12px] text-primary">
                              Agent wants to run <span className="font-mono font-medium text-accent">{app.tool}</span>.
                            </p>
                            {app.reason && (
                              <p className="text-[11px] text-muted italic">
                                {app.reason}
                              </p>
                            )}
                            {isOutside && (
                              <p className="text-[11px] text-warning">
                                Approving grants read/scan access to the entire outside folder tree for this task.
                              </p>
                            )}
                            {app.preview?.command && (
                              <div className="max-h-36 overflow-auto bg-app/80 border border-divider rounded p-2 font-mono text-[11px] whitespace-pre-wrap break-all select-text">
                                {app.preview.command}
                              </div>
                            )}
                            {app.preview?.path && (
                              <div className="font-mono text-[11px] text-muted break-all">
                                Target: {app.preview.path}
                              </div>
                            )}
                            {app.preview?.url && (
                              <div className="font-mono text-[11px] text-muted break-all">
                                URL: {app.preview.url}
                              </div>
                            )}
                            {log.decision === 'pending' ? (
                              <div className="space-y-2 pt-1">
                                {!hideRemember && (
                                  <label className="flex items-center gap-1.5 text-[11px] text-muted cursor-pointer select-none">
                                    <input
                                      type="checkbox"
                                      checked={rememberChecked}
                                      onChange={(e) =>
                                        setApprovalRememberMap((prev) => ({
                                          ...prev,
                                          [log.id]: e.target.checked,
                                        }))
                                      }
                                      className="rounded border-divider bg-app text-accent focus:ring-0 cursor-pointer"
                                    />
                                    <span>Always allow this exact command</span>
                                  </label>
                                )}
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleApproveAction(log.id, true, rememberChecked)}
                                    className="px-3 py-1 bg-accent hover:bg-accent-hover text-primary rounded-[6px] text-[12px] font-medium transition-colors cursor-pointer"
                                  >
                                    Allow once
                                  </button>
                                  <button
                                    type="button"
                                    autoFocus
                                    onClick={() => handleApproveAction(log.id, false, false)}
                                    className="px-3 py-1 bg-app hover:bg-hover border border-divider rounded-[6px] text-[12px] text-primary transition-colors cursor-pointer"
                                  >
                                    Deny
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <span className="text-[12px] text-muted italic mt-[6px]">
                                Decision: {log.decision}
                              </span>
                            )}
                          </div>
                        );
                      }
                      return null;
                    })
                  )}
                  {finalStatus && (
                    <div className="mt-[4px] px-[14px] py-[10px] rounded-[8px] bg-elevated/40 border border-divider text-[12px] text-muted italic">
                      {finalStatus}
                    </div>
                  )}
                  <div ref={logsEndRef} />
                </div>

                {/* Redesigned Composer Card Component */}
                <AgentComposer
                  taskInput={taskInput}
                  setTaskInput={setTaskInput}
                  textareaRef={textareaRef}
                  handleInputChange={handleInputChange}
                  handleInputKeyDown={handleInputKeyDown}
                  attachments={attachments}
                  onRemoveAttachment={(id) => setAttachments((prev) => prev.filter((a) => a.id !== id))}
                  onAttachFiles={handleFileAttach}
                  isRunning={isRunning}
                  elapsedSecs={elapsedSecs}
                  activityState={activeActivityState}
                  planMode={planMode}
                  setPlanMode={setPlanMode}
                  hasPlan={hasPlan}
                  onExecutePlan={() => {
                    setPlanMode(false);
                    setTaskInput('');
                    handleRunAgentTask('Execute the plan above.', false);
                  }}
                  onRunTask={() => handleRunAgentTask()}
                  onQueueTask={handleQueueTask}
                  onStopTask={() => window.xlaude.stopAgentTask()}
                  permissionMode={permissionMode}
                  onChangePermissionMode={handlePermissionModeChange}
                  taskQueue={taskQueue}
                  onRemoveFromQueue={handleRemoveFromQueue}
                  onClearQueue={handleClearQueue}
                  onResumeQueue={handleResumeQueue}
                  isQueuePaused={isQueuePaused}
                  slashQuery={slashQuery}
                  setSlashQuery={setSlashQuery}
                  slashIdx={slashIdx}
                  setSlashIdx={setSlashIdx}
                  filteredCommands={filteredCommands}
                  onSelectSlashCommand={insertSlashCommand}
                  mentionQuery={mentionQuery}
                  setMentionQuery={setMentionQuery}
                  mentionFiles={mentionFiles}
                  mentionIdx={mentionIdx}
                  setMentionIdx={setMentionIdx}
                  onSelectMention={insertMention}
                  panelWidth={rightWidth}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Missing / Inaccessible Project Folder Bottom Status */}
      {isWorkspaceMissingOrInvalid && (
        <div
          role="status"
          data-testid="workspace-missing-status"
          className="bg-sidebar border-t border-divider px-4 py-2 flex items-center justify-between gap-3 text-[12px] shrink-0 select-none"
        >
          <div className="flex items-center gap-2 min-w-0 text-secondary">
            <AlertCircle className="w-3.5 h-3.5 text-warning shrink-0" />
            <span className="truncate">
              {workspaceValidation?.status === 'missing'
                ? 'Project folder missing — Possibly moved to a new location or deleted.'
                : workspaceValidation?.message || 'Project folder is inaccessible.'}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {workspaceValidation?.status === 'inaccessible' && onRetryValidateWorkspace && (
              <button
                type="button"
                onClick={onRetryValidateWorkspace}
                className="h-7 px-2.5 rounded-[6px] bg-app hover:bg-hover border border-divider text-secondary hover:text-primary text-[11px] font-medium transition-colors cursor-pointer"
              >
                Retry
              </button>
            )}
            <button
              type="button"
              onClick={onSelectWorkspace}
              className="h-7 px-3 rounded-[6px] bg-accent hover:bg-accent-hover text-primary text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              Open New Project
            </button>
          </div>
        </div>
      )}

      {/* Redesigned Bottom Status Bar: height 28px (h-7), text-xs, px-4, single row */}
      <div className="h-7 bg-app border-t border-divider text-[11px] text-muted flex items-center justify-between px-4 shrink-0 select-none flex-nowrap min-w-0 overflow-hidden">
        {/* Left: Watcher dot (green idle, amber syncing) + Folder icon + project name */}
        <div className="flex items-center gap-2 shrink-0 whitespace-nowrap min-w-0">
          <span
            className="flex items-center gap-1.5 shrink-0"
            title={
              !isWorkspaceReady
                ? 'File watcher: inactive'
                : isRunning
                ? 'File watcher: syncing changes'
                : 'File watcher: idle'
            }
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                !isWorkspaceReady
                  ? 'bg-muted'
                  : isRunning
                  ? 'bg-warning animate-pulse'
                  : 'bg-success'
              }`}
            />
          </span>

          <button
            type="button"
            onClick={onSelectWorkspace}
            className="flex items-center gap-1.5 text-secondary hover:text-primary transition-colors truncate max-w-[200px] cursor-pointer"
            title={workspacePath || 'No project opened'}
          >
            <Folder className="w-3.5 h-3.5 text-muted shrink-0" />
            <span className="truncate">
              {workspacePath ? workspacePath.split(/[\\/]/).pop() : 'No project'}
            </span>
          </button>
        </div>

        {/* Right: Thin dividers, each with icon + tooltip */}
        <div className="flex items-center text-muted min-w-0 shrink-0 whitespace-nowrap">
          {/* Terminal type: Terminal icon + 'pty' (hidden below 1024) */}
          <div
            className="hidden lg:flex items-center gap-1.5 shrink-0"
            title="Terminal mode: pty"
          >
            <TerminalIcon className="w-3 h-3 text-muted shrink-0" />
            <span>pty</span>
          </div>

          <span className="hidden lg:block h-3 w-px bg-divider mx-2 shrink-0" />

          {/* Permission mode: colored dot + label */}
          <div
            className="flex items-center gap-1.5 shrink-0"
            title={`Permission mode: ${permissionMode}`}
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                permissionMode === 'auto-all'
                  ? 'bg-warning animate-pulse'
                  : permissionMode === 'auto-edit'
                  ? 'bg-accent'
                  : 'bg-muted'
              }`}
            />
            <span>
              {permissionMode === 'auto-all'
                ? 'Auto-All'
                : permissionMode === 'auto-edit'
                ? 'Auto-Edit'
                : 'Ask'}
            </span>
          </div>

          <span className="h-3 w-px bg-divider mx-2 shrink-0" />

          {/* Model: Cpu icon + name (click opens picker) */}
          <button
            type="button"
            onClick={onOpenSettings}
            className="flex items-center gap-1.5 hover:text-primary transition-colors cursor-pointer shrink-0"
            title={`Active Model: ${displayModelName} (click to configure)`}
          >
            <Cpu className="w-3 h-3 text-accent shrink-0" />
            <span className="truncate max-w-[120px]">{displayModelName}</span>
          </button>

          <span className="hidden lg:block h-3 w-px bg-divider mx-2 shrink-0" />

          {/* Token estimate: Gauge icon + estimate string (hidden below 1024) */}
          <div
            className="hidden lg:flex items-center gap-1.5 shrink-0"
            title={`Estimated session context: ${sessionTokenEstimate}`}
          >
            <Gauge className="w-3 h-3 text-muted shrink-0" />
            <span>{sessionTokenEstimate}</span>
          </div>
        </div>
      </div>

      {/* Close Dirty Tab Modal */}
      {closePromptTab && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay backdrop-blur-[4px] p-4">
          <div className="bg-elevated border border-divider rounded-[16px] w-full max-w-sm p-5 shadow-md">
            <h3 className="text-[14px] font-semibold text-primary mb-2">Unsaved Changes</h3>
            <p className="text-[13px] text-muted mb-5 leading-relaxed">
              Do you want to save the changes you made to{' '}
              <span className="font-semibold text-primary">{closePromptTab.name}</span>?
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setClosePromptTab(null)}
                className="px-3 py-1.5 rounded-[8px] border border-divider hover:bg-hover text-[12px] text-primary transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  closeTabDirectly(closePromptTab.path);
                  setClosePromptTab(null);
                }}
                className="px-3 py-1.5 rounded-[8px] border border-danger/30 text-danger hover:bg-danger/10 text-[12px] transition-colors cursor-pointer"
              >
                Don't Save
              </button>
              <button
                onClick={async () => {
                  await handleSaveFile(closePromptTab);
                  closeTabDirectly(closePromptTab.path);
                  setClosePromptTab(null);
                }}
                className="px-3 py-1.5 rounded-[8px] bg-accent text-primary hover:bg-accent-hover text-[12px] font-medium transition-colors cursor-pointer"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Auto-All Warning Modal */}
      {showAutoAllConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay backdrop-blur-[4px] p-4">
          <div className="bg-elevated border border-divider rounded-[16px] w-full max-w-md p-6 shadow-md">
            <h3 className="text-[15px] font-semibold text-danger mb-2 flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-danger" />
              Enable Auto-All Mode?
            </h3>
            <p className="text-[13px] text-muted mb-6 leading-relaxed">
              Auto-All automatically runs file edits and non-compound shell commands without asking. Secret files (.env, keys), compound shell operators (&amp;&amp;, |, &gt;, ;), skill installs, and unapproved MCP tools will still ask for safety. Are you sure?
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => handleConfirmAutoAll(false)}
                className="px-4 py-2 rounded-[8px] border border-divider hover:bg-hover text-[13px] text-primary transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => handleConfirmAutoAll(true)}
                className="px-4 py-2 rounded-[8px] bg-danger hover:opacity-90 text-primary font-medium text-[13px] transition-opacity cursor-pointer shadow-sm"
              >
                Enable Auto-All
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Alert Modal */}
      {alertModalMessage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay backdrop-blur-[4px] p-4">
          <div className="bg-elevated border border-divider rounded-[16px] w-full max-w-sm p-5 shadow-md">
            <p className="text-[13px] text-primary mb-4 leading-relaxed">{alertModalMessage}</p>
            <div className="flex justify-end">
              <button
                onClick={() => setAlertModalMessage(null)}
                className="px-4 py-1.5 bg-accent text-primary rounded-[8px] text-[12px] font-medium hover:bg-accent-hover transition-colors cursor-pointer"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Review Changes Diff Modal (D4) */}
      {showDiffModal && (
        <Suspense fallback={null}>
          <DiffReviewModal
            diffs={pendingDiffs}
            onClose={() => setShowDiffModal(false)}
            onRevertFile={async (diff) => {
              if (workspacePath) {
                const full = joinWorkspacePath(workspacePath, diff.path);
                await window.xlaude.saveFile(full, diff.before);
                setOpenTabs((prev) =>
                  prev.map((t) =>
                    t.path === full
                      ? { ...t, content: diff.before, diskContent: diff.before, isDirty: false, hasDiskConflict: false }
                      : t
                  )
                );
                setPendingDiffs((prev) => prev.filter((d) => d.path !== diff.path));
                setTreeRefreshTrigger((p) => p + 1);
              }
            }}
            onRevertAll={async () => {
              if (workspacePath) {
                const revertedPaths = new Map<string, string>();
                for (const diff of pendingDiffs) {
                  const full = joinWorkspacePath(workspacePath, diff.path);
                  await window.xlaude.saveFile(full, diff.before);
                  revertedPaths.set(full, diff.before);
                }
                setOpenTabs((prev) =>
                  prev.map((t) =>
                    revertedPaths.has(t.path)
                      ? { ...t, content: revertedPaths.get(t.path)!, diskContent: revertedPaths.get(t.path)!, isDirty: false, hasDiskConflict: false }
                      : t
                  )
                );
                setPendingDiffs([]);
                setShowDiffModal(false);
                setTreeRefreshTrigger((p) => p + 1);
              }
            }}
            onAcceptAll={() => {
              setPendingDiffs([]);
              setShowDiffModal(false);
            }}
          />
        </Suspense>
      )}

      {/* Quick Open & Global Search Modal (D12) */}
      {workspacePath && (
        <QuickOpenModal
          workspacePath={workspacePath}
          isOpen={quickOpenState.isOpen}
          mode={quickOpenState.mode}
          onClose={() => setQuickOpenState({ isOpen: false, mode: 'file' })}
          onOpenFile={handleOpenFile}
        />
      )}
    </div>
  );
};
