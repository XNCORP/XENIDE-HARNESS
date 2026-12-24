// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Plus,
  Trash2,
  Sparkles,
  Loader2,
  Download,
  Search,
  ArrowDown,
  X,
  FileText,
  Image as ImageIcon,
  PanelLeftOpen,
  Settings,
  ChevronDown,
  Check,
  Eye,
  EyeOff,
  ShieldAlert,
} from 'lucide-react';
import { ChatMessage, ContentPart, AppConfig, ChatDeltaPayload, ChatStartedPayload, ChatApprovalRequestPayload, ThreadData, EffortMode, SkillItem } from '../../types';
import { UserMessage } from './UserMessage';
import { AssistantMessage } from './AssistantMessage';
import { ModeSwitcher } from '../layout/ModeSwitcher';
import { ModelEffortSelector } from './ModelEffortSelector';
import { SendStopButton } from '../common/SendStopButton';
import { copyTextToClipboard } from '../../lib/clipboard';

interface ChatModeProps {
  config: AppConfig | null;
  onOpenSettings: () => void;
  mode?: 'chat' | 'ide';
  onModeChange?: (mode: 'chat' | 'ide') => void;
  isSidebarOpen?: boolean;
  onToggleSidebar?: () => void;
  effortMode?: EffortMode;
  onSelectEffort?: (effort: EffortMode) => void;
  onSaveConfig?: (config: Partial<AppConfig>) => void;
  workspacePath?: string | null;
  onRegisterFlush?: (fn: () => Promise<void>) => () => void;
}

interface Thread {
  id: string;
  title: string;
  createdAt?: number;
  updatedAt: number;
  titleEdited?: boolean;
  projectPath?: string;
  projectName?: string;
  messages: ChatMessage[];
  messagesLoaded?: boolean;
}

interface PendingAttachment {
  id: string;
  name: string;
  type: 'image' | 'text';
  size: number;
  dataUrl?: string;
  textContent?: string;
  mimeType?: string;
}

function modelSupportsVision(modelName: string, forceToggle?: boolean): boolean {
  if (forceToggle === true || forceToggle === undefined) return true;
  const lower = (modelName || '').toLowerCase();
  return (
    lower.includes('vision') ||
    lower.includes('4o') ||
    lower.includes('claude') ||
    lower.includes('gemini') ||
    lower.includes('vl') ||
    lower.includes('pixtral') ||
    lower.includes('llava') ||
    lower.includes('nemotron') ||
    lower.includes('qwen') ||
    lower.includes('r1')
  );
}

export const ChatMode: React.FC<ChatModeProps> = ({
  config,
  onOpenSettings,
  mode = 'chat',
  onModeChange,
  isSidebarOpen = true,
  onToggleSidebar,
  effortMode = 'medium',
  onSelectEffort,
  onSaveConfig,
  workspacePath,
  onRegisterFlush,
}) => {
  const [setupDismissed, setSetupDismissed] = useState(false);
  const [setupProvider, setSetupProvider] = useState<'openrouter' | 'openai' | 'anthropic' | 'ollama'>('openrouter');
  const [setupMenuOpen, setSetupMenuOpen] = useState(false);
  const [setupApiKey, setSetupApiKey] = useState('');
  const [showSetupKey, setShowSetupKey] = useState(false);
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupStatus, setSetupStatus] = useState<string | null>(null);
  const setupMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!setupMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (setupMenuRef.current && !setupMenuRef.current.contains(e.target as Node)) {
        setSetupMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSetupMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [setupMenuOpen]);

  const needsFirstRunSetup = useMemo(() => {
    if (!config || setupDismissed || config.hasApiKey) return false;
    const url = (config.baseUrl || '').toLowerCase();
    return !/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])/.test(url);
  }, [config, setupDismissed]);

  const handleFirstRunSetup = async () => {
    const endpoints: Record<typeof setupProvider, { provider: string; baseUrl: string }> = {
      openrouter: { provider: 'openai', baseUrl: 'https://openrouter.ai/api/v1' },
      openai: { provider: 'openai', baseUrl: 'https://api.openai.com/v1' },
      anthropic: { provider: 'anthropic', baseUrl: 'https://api.anthropic.com/v1' },
      ollama: { provider: 'openai', baseUrl: 'http://localhost:11434/v1' },
    };
    const chosen = endpoints[setupProvider];
    if (setupProvider !== 'ollama' && !setupApiKey.trim()) {
      setSetupStatus('Paste an API key or choose Ollama (Local).');
      return;
    }
    setSetupBusy(true);
    setSetupStatus(null);
    try {
      const models = await window.xlaude?.fetchModels?.(chosen.baseUrl, setupApiKey.trim());
      await onSaveConfig?.({
        provider: chosen.provider,
        baseUrl: chosen.baseUrl,
        ...(setupApiKey.trim() ? { apiKey: setupApiKey.trim() } : {}),
        ...(Array.isArray(models) && models.length > 0 ? { availableModels: models, selectedModel: models[0] } : {}),
      });
      setSetupStatus('Connected and saved.');
    } catch (err: any) {
      const clean = String(err?.message || 'Connection failed')
        .replace(/^Error invoking remote method '[^']+':\s*/i, '')
        .replace(/^Error:\s*/i, '')
        .split(/\r?\n\s*at\s+/)[0]
        .trim();
      if (/401|unauthorized|invalid_api_key/i.test(clean)) {
        setSetupStatus('Key rejected (401). Check your API key.');
      } else if (/404|not found/i.test(clean)) {
        setSetupStatus('Endpoint not found (404). Check the Base URL.');
      } else if (/timeout|timed out|AbortError/i.test(clean)) {
        setSetupStatus('Connection timed out. Check network or server status.');
      } else if (/ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(clean)) {
        setSetupStatus('Host not found (DNS). Check the Base URL.');
      } else {
        setSetupStatus(clean || 'Connection failed');
      }
    } finally {
      setSetupBusy(false);
    }
  };

  const currentProfileName = config?.profileName || 'User';
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [tempProfileName, setTempProfileName] = useState(currentProfileName);

  useEffect(() => {
    setTempProfileName(config?.profileName || 'User');
  }, [config?.profileName]);

  const greetingText = useMemo(() => {
    const hour = new Date().getHours();
    const timeGreeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    return `${timeGreeting}, ${currentProfileName}`;
  }, [currentProfileName]);

  const handleSaveProfileName = () => {
    const trimmed = tempProfileName.trim();
    if (trimmed && trimmed !== currentProfileName) {
      onSaveConfig?.({ profileName: trimmed });
    } else {
      setTempProfileName(currentProfileName);
    }
    setIsEditingProfile(false);
  };

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [threads, setThreads] = useState<Thread[]>([
    {
      id: 'default',
      title: 'New Conversation',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
      messagesLoaded: true,
    },
  ]);

  const [activeThreadId, setActiveThreadId] = useState<string>('default');
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const saved = localStorage.getItem('xenide_chat_sidebar_width') ?? localStorage.getItem('xcode_chat_sidebar_width');
    if (saved && !localStorage.getItem('xenide_chat_sidebar_width')) {
      try {
        localStorage.setItem('xenide_chat_sidebar_width', saved);
      } catch {
        // ignore storage quota errors
      }
    }
    const parsed = saved ? parseInt(saved, 10) : 260;
    return isNaN(parsed) ? 260 : Math.max(220, Math.min(360, parsed));
  });
  const [input, setInput] = useState('');
  const [generatingStreams, setGeneratingStreams] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queueDequeueTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeDragCleanupRef = useRef<(() => void) | null>(null);

  // Slash commands
  const [slashQuery, setSlashQuery] = useState<string | null>(null);
  const [slashIdx, setSlashIdx] = useState(0);
  const [installedSkills, setInstalledSkills] = useState<SkillItem[]>([]);

  useEffect(() => {
    if (window.xlaude?.listSkills) {
      window.xlaude.listSkills().then((items) => {
        setInstalledSkills(items || []);
      }).catch(() => { });
    }
  }, []);

  const availableCommands = useMemo(() => {
    const builtins = [
      {
        id: 'new',
        name: '/new',
        label: 'new',
        description: 'Start a new conversation thread',
        icon: Plus,
      },
      {
        id: 'clear',
        name: '/clear',
        label: 'clear',
        description: 'Clear all messages in the current conversation',
        icon: Trash2,
      },
      {
        id: 'skills',
        name: '/skills',
        label: 'skills',
        description: 'List installed AI skills and instructions',
        icon: Sparkles,
      },
    ];

    const skillCommands = installedSkills.map((s) => ({
      id: `skill_${s.name}`,
      name: `/${s.name}`,
      label: s.name,
      description: s.description || `Specialized skill: ${s.name}`,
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

  const insertSlashCommand = (cmd: { name: string }) => {
    if (!inputRef.current) return;
    const cursor = inputRef.current.selectionStart || 0;
    const textBefore = input.slice(0, cursor);
    const textAfter = input.slice(cursor);
    const lastSlash = textBefore.lastIndexOf('/');
    if (lastSlash !== -1) {
      const updated = textBefore.slice(0, lastSlash) + `${cmd.name} ` + textAfter;
      setInput(updated);
      setSlashQuery(null);
      setTimeout(() => {
        if (inputRef.current) {
          inputRef.current.focus();
          const newPos = lastSlash + cmd.name.length + 1;
          inputRef.current.setSelectionRange(newPos, newPos);
        }
      }, 10);
    }
  };

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (queueDequeueTimerRef.current) clearTimeout(queueDequeueTimerRef.current);
      if (activeDragCleanupRef.current) activeDragCleanupRef.current();
      for (const timer of Object.values(debounceSaveTimersRef.current)) {
        clearTimeout(timer);
      }
      debounceSaveTimersRef.current = {};
    };
  }, []);
  const [searchQuery, setSearchQuery] = useState('');
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [editingThreadTitle, setEditingThreadTitle] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  // C6: Edit user message
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingMsgContent, setEditingMsgContent] = useState('');
  const [confirmDropCount, setConfirmDropCount] = useState<number | null>(null);
  const [pendingResendAction, setPendingResendAction] = useState<(() => void) | null>(null);

  // C8: Attachments
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [zoomedImage, setZoomedImage] = useState<string | null>(null);
  const [alertModal, setAlertModal] = useState<{ title: string; message: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const dragCounterRef = useRef(0);

  // C7: Auto-scroll
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [isNearBottom, setIsNearBottom] = useState(true);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  // C9: Selected model override
  const [selectedModel, setSelectedModel] = useState<string>(config?.selectedModel || '');
  const [expandedAllMessages, setExpandedAllMessages] = useState<Record<string, boolean>>({});

  // Message Queue
  const [chatQueue, setChatQueue] = useState<Array<{ id: string; text: string; attachments: PendingAttachment[] }>>([]);
  const chatQueueRef = useRef<Array<{ id: string; text: string; attachments: PendingAttachment[] }>>([]);
  chatQueueRef.current = chatQueue;

  const handleQueueChatMessage = (text: string, atts: PendingAttachment[]) => {
    const item = {
      id: `qmsg_${crypto.randomUUID()}`,
      text,
      attachments: [...atts],
    };
    const updated = [...chatQueueRef.current, item];
    chatQueueRef.current = updated;
    setChatQueue(updated);
    setInput('');
    setAttachments([]);
    if (inputRef.current) {
      inputRef.current.style.height = 'auto';
    }
  };

  const handleRemoveFromChatQueue = (id: string) => {
    const updated = chatQueueRef.current.filter((q) => q.id !== id);
    chatQueueRef.current = updated;
    setChatQueue(updated);
  };

  const handleClearChatQueue = () => {
    chatQueueRef.current = [];
    setChatQueue([]);
  };

  const displayModelName = useMemo(() => {
    const model = selectedModel || config?.selectedModel || 'Sonnet 3.5';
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
    return clean.length > 20 ? clean.slice(0, 18) + '…' : clean;
  }, [selectedModel, config?.selectedModel]);

  useEffect(() => {
    if (config?.selectedModel) {
      setSelectedModel(config.selectedModel);
    }
  }, [config?.selectedModel]);

  const streamRoutingRef = useRef<Record<string, { threadId: string; messageId: string }>>({});
  const pendingMessageByThreadRef = useRef<Record<string, string>>({});
  const isGeneratingRef = useRef<Record<string, boolean>>({});
  const pendingStopByThreadRef = useRef<Record<string, boolean>>({});
  const deltaQueueRef = useRef<ChatDeltaPayload[]>([]);
  const rafIdRef = useRef<number | null>(null);
  const [pendingApprovals, setPendingApprovals] = useState<Record<string, ChatApprovalRequestPayload>>({});

  // C5: Reasoning duration tracking
  const reasoningStartTimes = useRef<Record<string, number>>({});
  const reasoningElapsed = useRef<Record<string, number>>({});

  const threadsRef = useRef<Thread[]>(threads);
  threadsRef.current = threads;

  const dirtyThreadsRef = useRef<Set<string>>(new Set());
  const debounceSaveTimersRef = useRef<Record<string, NodeJS.Timeout>>({});
  const periodicSaveIntervalRef = useRef<NodeJS.Timeout | null>(null);

  const getMessageText = (content: string | ContentPart[] | undefined): string => {
    if (!content) return '';
    if (typeof content === 'string') return content;
    return content.map((p) => (p.type === 'text' ? p.text : '')).filter(Boolean).join('\n\n');
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && zoomedImage) {
        setZoomedImage(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [zoomedImage]);

  const persistThreadToDisk = (threadId: string): Promise<boolean> => {
    const t = threadsRef.current.find((th) => th.id === threadId);
    if (!t) return Promise.resolve(false);
    return window.xlaude.saveThread({
      id: t.id,
      title: t.title,
      createdAt: t.createdAt || Date.now(),
      updatedAt: t.updatedAt || Date.now(),
      ...(t.titleEdited !== undefined ? { titleEdited: t.titleEdited } : {}),
      ...(t.projectPath ? { projectPath: t.projectPath } : {}),
      ...(t.projectName ? { projectName: t.projectName } : {}),
      messages: t.messages,
    }).catch((err) => {
      console.error(`Failed to persist thread ${threadId}:`, err);
      return false;
    });
  };

  const scheduleDebouncedSave = (threadId: string) => {
    dirtyThreadsRef.current.add(threadId);
    if (generatingStreams[threadId]) {
      return;
    }
    if (debounceSaveTimersRef.current[threadId]) {
      clearTimeout(debounceSaveTimersRef.current[threadId]);
    }
    debounceSaveTimersRef.current[threadId] = setTimeout(() => {
      delete debounceSaveTimersRef.current[threadId];
      dirtyThreadsRef.current.delete(threadId);
      persistThreadToDisk(threadId);
    }, 500);
  };

  const flushThreadSave = (threadId: string) => {
    if (debounceSaveTimersRef.current[threadId]) {
      clearTimeout(debounceSaveTimersRef.current[threadId]);
      delete debounceSaveTimersRef.current[threadId];
    }
    dirtyThreadsRef.current.delete(threadId);
    persistThreadToDisk(threadId);
  };

  const flushAllSaves = (): Promise<boolean[]> => {
    const promises: Promise<boolean>[] = [];
    for (const threadId of Array.from(dirtyThreadsRef.current)) {
      if (debounceSaveTimersRef.current[threadId]) {
        clearTimeout(debounceSaveTimersRef.current[threadId]);
        delete debounceSaveTimersRef.current[threadId];
      }
      promises.push(persistThreadToDisk(threadId));
    }
    dirtyThreadsRef.current.clear();
    return Promise.all(promises);
  };

  useEffect(() => {
    const activeStreamThreadIds = Object.keys(generatingStreams);
    if (activeStreamThreadIds.length > 0) {
      if (!periodicSaveIntervalRef.current) {
        periodicSaveIntervalRef.current = setInterval(() => {
          for (const threadId of Object.keys(generatingStreams)) {
            persistThreadToDisk(threadId);
          }
        }, 10000);
      }
    } else {
      if (periodicSaveIntervalRef.current) {
        clearInterval(periodicSaveIntervalRef.current);
        periodicSaveIntervalRef.current = null;
      }
    }

    return () => {
      if (periodicSaveIntervalRef.current) {
        clearInterval(periodicSaveIntervalRef.current);
        periodicSaveIntervalRef.current = null;
      }
    };
  }, [generatingStreams]);

  const flushAllSavesRef = useRef(flushAllSaves);
  flushAllSavesRef.current = flushAllSaves;

  useEffect(() => {
    const handleBeforeUnload = () => {
      flushAllSavesRef.current();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    if (onRegisterFlush) {
      const unregister = onRegisterFlush(async () => {
        await flushAllSavesRef.current();
      });
      return () => {
        window.removeEventListener('beforeunload', handleBeforeUnload);
        unregister();
      };
    }

    const unsubFlush = window.xlaude?.onAppFlush?.(async () => {
      await flushAllSavesRef.current();
      window.xlaude.flushDone();
    });

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      unsubFlush?.();
    };
  }, [onRegisterFlush]);

  const handleCreateThreadRef = useRef<() => Promise<void>>(() => Promise.resolve());

  // C9: Global Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        handleCreateThreadRef.current();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const activeThread = threads.find((t) => t.id === activeThreadId) || threads[0];
  const isGenerating = Boolean(generatingStreams[activeThreadId]);

  // Load threads from disk & migrate from localStorage
  const loadThreadsFromDisk = async () => {
    try {
      let summaries = await window.xlaude.listThreads();
      const existingIds = new Set((summaries || []).map((s) => s.id));

      const saved = localStorage.getItem('xlaude_chat_threads');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const idRegex = /^[a-zA-Z0-9_-]{1,64}$/;
            const toImport = parsed.slice(0, 500);
            for (const item of toImport) {
              if (!item || typeof item !== 'object') continue;
              if (typeof item.id !== 'string' || !idRegex.test(item.id)) continue;
              if (existingIds.has(item.id)) continue;

              try {
                await window.xlaude.saveThread({
                  id: item.id,
                  title: typeof item.title === 'string' ? item.title : 'Untitled',
                  createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
                  updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : Date.now(),
                  ...(item.titleEdited !== undefined ? { titleEdited: Boolean(item.titleEdited) } : {}),
                  messages: Array.isArray(item.messages)
                    ? item.messages.map((m: any) => {
                      const { isStreaming, ...rest } = m;
                      return rest;
                    })
                    : [],
                });
                existingIds.add(item.id);
              } catch (saveErr) {
                console.error('Migration write failed for thread:', saveErr);
              }
            }
            localStorage.setItem('xlaude_chat_threads_backup', saved);
            localStorage.removeItem('xlaude_chat_threads');
          }
        } catch (mErr) {
          console.warn('Failed to parse localStorage threads during migration:', mErr);
        }
        summaries = await window.xlaude.listThreads();
      }

      if (!summaries || summaries.length === 0) {
        const defaultThread: Thread = {
          id: 'default',
          title: 'New Conversation',
          createdAt: Date.now(),
          updatedAt: Date.now(),
          messages: [],
          messagesLoaded: true,
        };
        await window.xlaude.saveThread(defaultThread as ThreadData);
        threadsRef.current = [defaultThread];
        setThreads([defaultThread]);
        setActiveThreadId('default');
        return;
      }

      const firstId = summaries[0].id;
      const fullFirst = await window.xlaude.getThread(firstId);

      const threadList: Thread[] = summaries.map((s, idx) => {
        if (idx === 0 && fullFirst) {
          return {
            id: fullFirst.id,
            title: fullFirst.title,
            titleEdited: fullFirst.titleEdited,
            createdAt: fullFirst.createdAt,
            updatedAt: fullFirst.updatedAt,
            projectPath: fullFirst.projectPath,
            projectName: fullFirst.projectName,
            messages: fullFirst.messages || [],
            messagesLoaded: true,
          };
        }
        return {
          id: s.id,
          title: s.title,
          titleEdited: s.titleEdited,
          createdAt: s.createdAt,
          updatedAt: s.updatedAt,
          projectPath: s.projectPath,
          projectName: s.projectName,
          messages: [],
          messagesLoaded: false,
        };
      });

      threadsRef.current = threadList;
      setThreads(threadList);
      setActiveThreadId(firstId);
    } catch (err) {
      console.error('Failed to load threads from disk:', err);
    }
  };

  useEffect(() => {
    loadThreadsFromDisk();
  }, []);

  const handleSelectThread = async (threadId: string) => {
    setActiveThreadId(threadId);
    const existing = threads.find((t) => t.id === threadId);
    if (existing && !existing.messagesLoaded) {
      try {
        const full = await window.xlaude.getThread(threadId);
        if (full) {
          setThreads((prev) => {
            const next = prev.map((t) =>
              t.id === threadId
                ? {
                  ...t,
                  title: full.title,
                  titleEdited: full.titleEdited,
                  createdAt: full.createdAt,
                  updatedAt: full.updatedAt,
                  projectPath: full.projectPath,
                  projectName: full.projectName,
                  messages: full.messages,
                  messagesLoaded: true,
                }
                : t
            );
            threadsRef.current = next;
            return next;
          });
        }
      } catch (err) {
        console.error('Failed to load thread messages:', err);
      }
    }
  };

  // C7: Auto-scroll within 80px
  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distanceToBottom <= 80;
    setIsNearBottom(near);
    setShowScrollBottom(!near && isGenerating);
  };

  const scrollToBottom = (smooth = true) => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (typeof el.scrollTo === 'function') {
      el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    } else {
      el.scrollTop = el.scrollHeight;
    }
  };

  useEffect(() => {
    if (isNearBottom) {
      scrollToBottom(!isGenerating);
    }
  }, [activeThread?.messages, isGenerating, isNearBottom]);

  // Flush queued stream deltas synchronously
  const flushDeltas = () => {
    rafIdRef.current = null;
    const queued = deltaQueueRef.current;
    if (queued.length === 0) return;
    deltaQueueRef.current = [];

    setThreads((prevThreads) => {
      const deltasByThread = new Map<string, ChatDeltaPayload[]>();
      for (const q of queued) {
        const list = deltasByThread.get(q.threadId);
        if (list) list.push(q);
        else deltasByThread.set(q.threadId, [q]);
      }

      let changed = false;
      const modifiedThreadIds = new Set<string>();
      const nextThreads = prevThreads.map((th) => {
        const deltasForThread = deltasByThread.get(th.id);
        if (!deltasForThread || deltasForThread.length === 0) return th;

        const msgs = [...th.messages];
        if (msgs.length === 0) return th;
        let threadChanged = false;

        for (const item of deltasForThread) {
          const route = streamRoutingRef.current[item.streamId];
          let targetIndex = -1;
          if (route?.messageId) {
            targetIndex = msgs.findIndex((m) => m.id === route.messageId);
          } else {
            for (let i = msgs.length - 1; i >= 0; i--) {
              if (msgs[i].role === 'assistant') {
                targetIndex = i;
                break;
              }
            }
          }

          if (targetIndex !== -1 && msgs[targetIndex].role === 'assistant') {
            const target = msgs[targetIndex];
            if (item.kind === 'reasoning') {
              if (!reasoningStartTimes.current[target.id]) {
                reasoningStartTimes.current[target.id] = Date.now();
              }
              msgs[targetIndex] = {
                ...target,
                reasoning: (target.reasoning || '') + item.delta,
              };
            } else {
              // Answer started: compute elapsed reasoning duration
              if (reasoningStartTimes.current[target.id] && !reasoningElapsed.current[target.id]) {
                reasoningElapsed.current[target.id] = Math.max(
                  1,
                  Math.round((Date.now() - reasoningStartTimes.current[target.id]) / 1000)
                );
              }
              msgs[targetIndex] = {
                ...target,
                content: (target.content || '') + item.delta,
              };
            }
            threadChanged = true;
            changed = true;
            modifiedThreadIds.add(th.id);
          }
        }
        return threadChanged ? { ...th, messages: msgs, updatedAt: Date.now() } : th;
      });

      if (changed) {
        threadsRef.current = nextThreads;
        for (const tId of modifiedThreadIds) {
          scheduleDebouncedSave(tId);
        }
        return nextThreads;
      }
      return prevThreads;
    });
  };

  const flushDeltasRef = useRef(flushDeltas);
  flushDeltasRef.current = flushDeltas;

  useEffect(() => {
    const unsubStarted = window.xlaude.onChatStarted((payload: ChatStartedPayload) => {
      if (pendingStopByThreadRef.current[payload.threadId]) {
        delete pendingStopByThreadRef.current[payload.threadId];
        window.xlaude.stopChatMessage(payload.streamId).catch(() => { });
        return;
      }

      const msgId = pendingMessageByThreadRef.current[payload.threadId];
      if (msgId) {
        streamRoutingRef.current[payload.streamId] = {
          threadId: payload.threadId,
          messageId: msgId,
        };
      }
      setGeneratingStreams((prev) => ({
        ...prev,
        [payload.threadId]: payload.streamId,
      }));
    });

    let hiddenTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubDelta = window.xlaude.onChatDelta((payload: ChatDeltaPayload) => {
      deltaQueueRef.current.push(payload);
      if (document.hidden) {
        if (hiddenTimer === null) {
          hiddenTimer = setTimeout(() => {
            hiddenTimer = null;
            flushDeltasRef.current();
          }, 100);
        }
      } else if (rafIdRef.current === null) {
        rafIdRef.current = requestAnimationFrame(() => flushDeltasRef.current());
      }
    });

    const handleVisibilityChange = () => {
      if (!document.hidden && deltaQueueRef.current.length > 0) {
        if (hiddenTimer !== null) {
          clearTimeout(hiddenTimer);
          hiddenTimer = null;
        }
        flushDeltasRef.current();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const unsubApproval = window.xlaude.onChatApprovalRequest?.((payload: ChatApprovalRequestPayload) => {
      setPendingApprovals((prev) => ({ ...prev, [payload.threadId]: payload }));
    });

    return () => {
      unsubStarted();
      unsubDelta();
      unsubApproval?.();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (hiddenTimer !== null) {
        clearTimeout(hiddenTimer);
        hiddenTimer = null;
      }
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  const handleCreateThread = async () => {
    const newThread: Thread = {
      id: `th_${crypto.randomUUID()}`,
      title: 'New Conversation',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
      messagesLoaded: true,
    };
    try {
      await window.xlaude.saveThread({
        id: newThread.id,
        title: newThread.title,
        createdAt: newThread.createdAt!,
        updatedAt: newThread.updatedAt,
        ...(newThread.projectPath ? { projectPath: newThread.projectPath } : {}),
        ...(newThread.projectName ? { projectName: newThread.projectName } : {}),
        messages: [],
      });
    } catch (err) {
      console.error('Failed to save new thread to disk:', err);
    }
    const nextThreads = [newThread, ...threads];
    threadsRef.current = nextThreads;
    setThreads(nextThreads);
    setActiveThreadId(newThread.id);
  };
  handleCreateThreadRef.current = handleCreateThread;

  const handleDeleteThread = async (e: React.MouseEvent, threadId: string) => {
    e.stopPropagation();
    dirtyThreadsRef.current.delete(threadId);
    if (debounceSaveTimersRef.current[threadId]) {
      clearTimeout(debounceSaveTimersRef.current[threadId]);
      delete debounceSaveTimersRef.current[threadId];
    }
    const streamId = generatingStreams[threadId];
    if (streamId && streamId !== 'pending') {
      window.xlaude.stopChatMessage(streamId).catch(() => { });
      delete streamRoutingRef.current[streamId];
    }
    delete pendingMessageByThreadRef.current[threadId];
    delete isGeneratingRef.current[threadId];
    delete pendingStopByThreadRef.current[threadId];

    try {
      await window.xlaude.deleteThread(threadId);
    } catch (err) {
      console.error('Failed to delete thread from disk:', err);
    }

    setGeneratingStreams((prev) => {
      const next = { ...prev };
      delete next[threadId];
      return next;
    });
    setPendingApprovals((prev) => {
      if (!prev[threadId]) return prev;
      const next = { ...prev };
      delete next[threadId];
      return next;
    });

    const remaining = threads.filter((t) => t.id !== threadId);
    if (remaining.length === 0) {
      const resetThread: Thread = {
        id: `th_${crypto.randomUUID()}`,
        title: 'New Conversation',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        messages: [],
        messagesLoaded: true,
      };
      await window.xlaude.saveThread({
        id: resetThread.id,
        title: resetThread.title,
        createdAt: resetThread.createdAt!,
        updatedAt: resetThread.updatedAt,
        messages: [],
      });
      threadsRef.current = [resetThread];
      setThreads([resetThread]);
      setActiveThreadId(resetThread.id);
    } else {
      threadsRef.current = remaining;
      setThreads(remaining);
      if (activeThreadId === threadId) {
        handleSelectThread(remaining[0].id);
      }
    }
  };

  // C6: Rename thread on double-click
  const handleSaveRename = (threadId: string) => {
    const clean = editingThreadTitle.trim();
    if (clean) {
      setThreads((prev) => {
        const next = prev.map((t) =>
          t.id === threadId ? { ...t, title: clean, titleEdited: true, updatedAt: Date.now() } : t
        );
        threadsRef.current = next;
        return next;
      });
      scheduleDebouncedSave(threadId);
    }
    setEditingThreadId(null);
  };

  // C6: Export thread to Markdown
  const handleExportMarkdown = async () => {
    if (!activeThread) return;
    const lines = [
      `# ${activeThread.title}`,
      `*Exported on ${new Date().toLocaleString()}*`,
      '',
    ];
    for (const m of activeThread.messages) {
      lines.push(`### ${m.role === 'user' ? 'User' : 'Assistant'}`);
      if (m.reasoning) {
        lines.push(`> **Thinking:**\n> ${m.reasoning.replace(/\n/g, '\n> ')}`);
        lines.push('');
      }
      lines.push(typeof m.content === 'string' ? (m.content || '') : getMessageText(m.content));
      lines.push('');
    }
    const md = lines.join('\n');
    await window.xlaude.exportThreadMarkdown(activeThread.title, md);
  };

  const handleStop = async (threadIdToStop: string) => {
    const streamId = generatingStreams[threadIdToStop];
    if (!streamId || streamId === 'pending') {
      pendingStopByThreadRef.current[threadIdToStop] = true;
    } else {
      try {
        await window.xlaude.stopChatMessage(streamId);
      } catch (err) {
        console.error('Failed to stop chat stream:', err);
      }
    }

    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
    }
    flushDeltas();

    isGeneratingRef.current[threadIdToStop] = false;

    setGeneratingStreams((prev) => {
      const next = { ...prev };
      delete next[threadIdToStop];
      return next;
    });
    setPendingApprovals((prev) => {
      if (!prev[threadIdToStop]) return prev;
      const next = { ...prev };
      delete next[threadIdToStop];
      return next;
    });

    const route = streamId && streamId !== 'pending' ? streamRoutingRef.current[streamId] : null;
    const targetMsgId = route?.messageId || pendingMessageByThreadRef.current[threadIdToStop];

    if (streamId && streamId !== 'pending') {
      delete streamRoutingRef.current[streamId];
    }
    delete pendingMessageByThreadRef.current[threadIdToStop];

    setThreads((prev) => {
      const updated = prev.map((t) => {
        if (t.id !== threadIdToStop) return t;
        const updatedMsgs = t.messages.map((m) =>
          m.id === targetMsgId || (m.role === 'assistant' && m.isStreaming)
            ? { ...m, isStreaming: false, isStopped: true }
            : m
        );
        window.xlaude.saveThread({
          id: t.id,
          title: t.title,
          createdAt: t.createdAt || Date.now(),
          updatedAt: Date.now(),
          messages: updatedMsgs,
        }).catch((e) => console.error('Failed to persist stopped thread:', e));

        return {
          ...t,
          messages: updatedMsgs,
        };
      });
      return updated;
    });
  };

  // C8: Attachment processing
  const handleFileAttach = (files: FileList | File[] | null) => {
    if (!files) return;
    const currentModel = selectedModel || config?.selectedModel || '';
    const visionAllowed = modelSupportsVision(currentModel, config?.supportsImages);

    Array.from(files).forEach((file) => {
      const isImg = file.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(file.name);
      if (isImg) {
        if (!visionAllowed) {
          setAlertModal({
            title: 'Vision Unsupported',
            message: `Image attachments disabled: current model "${currentModel}" does not support vision. You can enable vision in Settings > Model.`,
          });
          return;
        }
        if (file.size > 5 * 1024 * 1024) {
          setAlertModal({
            title: 'File Size Exceeded',
            message: `Image ${file.name} exceeds 5MB limit.`,
          });
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          setAttachments((prev) => [
            ...prev,
            {
              id: `att_${Date.now()}_${Math.random()}`,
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
          setAlertModal({
            title: 'File Size Exceeded',
            message: `Text file ${file.name} exceeds 200KB limit.`,
          });
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          setAttachments((prev) => [
            ...prev,
            {
              id: `att_${Date.now()}_${Math.random()}`,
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

  const handleSend = async (textOverride?: string, attachmentsOverride?: PendingAttachment[]) => {
    const rawInput = (typeof textOverride === 'string' ? textOverride : input).trim();
    const activeAttachments = attachmentsOverride ?? attachments;
    const currentThreadId = activeThreadId;

    if (rawInput === '/new') {
      setInput('');
      handleCreateThread();
      return;
    }
    if (rawInput === '/clear') {
      setInput('');
      setThreads((prev) => {
        const next = prev.map((t) => (t.id === currentThreadId ? { ...t, messages: [] } : t));
        threadsRef.current = next;
        return next;
      });
      window.xlaude.saveThread({
        id: currentThreadId,
        title: activeThread?.title || 'New Conversation',
        createdAt: activeThread?.createdAt || Date.now(),
        updatedAt: Date.now(),
        messages: [],
      }).catch(console.error);
      return;
    }

    if ((!rawInput && activeAttachments.length === 0)) {
      return;
    }

    if (isGenerating || isGeneratingRef.current[currentThreadId]) {
      handleQueueChatMessage(rawInput, activeAttachments);
      return;
    }

    if (!config?.baseUrl || !selectedModel) {
      onOpenSettings();
      return;
    }

    // Build message content with attachments
    let composedText = rawInput;
    const textAttachments = activeAttachments.filter((a) => a.type === 'text');
    for (const att of textAttachments) {
      const ext = att.name.split('.').pop() || '';
      composedText += `\n\n\`\`\`${ext} ${att.name}\n${att.textContent}\n\`\`\``;
    }

    const imageAttachments = activeAttachments.filter((a) => a.type === 'image');
    let messageContent: string | ContentPart[];

    if (imageAttachments.length > 0) {
      const parts: ContentPart[] = [];
      const trimmedText = composedText.trim();
      if (trimmedText) {
        parts.push({ type: 'text', text: trimmedText });
      }
      for (const img of imageAttachments) {
        let mediaType = img.mimeType || 'image/png';
        let base64Data = img.dataUrl || '';
        const commaIdx = base64Data.indexOf(',');
        if (commaIdx !== -1) {
          const header = base64Data.slice(0, commaIdx);
          const match = header.match(/data:([^;]+);base64/);
          if (match && match[1]) mediaType = match[1];
          base64Data = base64Data.slice(commaIdx + 1);
        }
        parts.push({
          type: 'image',
          mediaType,
          data: base64Data,
        });
      }
      messageContent = parts;
    } else {
      messageContent = composedText.trim();
    }

    isGeneratingRef.current[currentThreadId] = true;
    setGeneratingStreams((prev) => ({ ...prev, [currentThreadId]: 'pending' }));

    const userMessage: ChatMessage = {
      id: `msg_${crypto.randomUUID()}`,
      role: 'user',
      content: messageContent,
      timestamp: Date.now(),
    };

    const assistantMsgId = `msg_${crypto.randomUUID()}`;
    const assistantPlaceholder: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      timestamp: Date.now() + 1,
      isStreaming: true,
    };

    pendingMessageByThreadRef.current[currentThreadId] = assistantMsgId;

    const updatedMessages = [...activeThread.messages, userMessage];

    const userSummary = typeof messageContent === 'string'
      ? messageContent
      : messageContent.find((p) => p.type === 'text')?.text || 'Image attachment';

    const title =
      activeThread.messages.length === 0
        ? userSummary.slice(0, 30) + (userSummary.length > 30 ? '...' : '')
        : activeThread.title;

    setThreads((prev) => {
      const next = prev.map((t) =>
        t.id === currentThreadId
          ? {
            ...t,
            title,
            messages: [...updatedMessages, assistantPlaceholder],
            updatedAt: Date.now(),
          }
          : t
      );
      threadsRef.current = next;
      return next;
    });

    setInput('');
    setAttachments([]);
    persistThreadToDisk(currentThreadId);

    // C5: Exclude error and reasoning from API history
    const apiMessages = updatedMessages
      .filter((m) => {
        if (m.error) return false;
        if (typeof m.content === 'string') {
          if (m.role === 'assistant' && !m.content.trim()) return false;
          return Boolean(m.content.trim());
        }
        if (Array.isArray(m.content)) {
          return m.content.length > 0;
        }
        return false;
      })
      .map((m) => ({ role: m.role, content: m.content }));

    let sendRes: any = null;
    try {
      sendRes = await window.xlaude.sendChatMessage({
        threadId: currentThreadId,
        messages: apiMessages,
        model: selectedModel,
        effort: effortMode,
      });
    } catch (err: any) {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
      flushDeltas();

      let cleanMsg = err?.message || 'Chat generation failed';
      cleanMsg = cleanMsg.replace(/^Error invoking remote method '[^']+':\s*/i, '');
      cleanMsg = cleanMsg.replace(/^Error:\s*/i, '');

      if (!cleanMsg.includes('aborted') && !cleanMsg.includes('AbortError')) {
        setThreads((prev) => {
          const next = prev.map((t) => {
            if (t.id !== currentThreadId) return t;
            const msgs = t.messages.map((m) => {
              if (m.id === assistantMsgId) {
                return {
                  ...m,
                  error: cleanMsg,
                  isStreaming: false,
                };
              }
              return m;
            });
            return {
              ...t,
              messages: msgs,
            };
          });
          threadsRef.current = next;
          return next;
        });
        flushThreadSave(currentThreadId);
      }
    } finally {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
      flushDeltas();

      isGeneratingRef.current[currentThreadId] = false;
      delete pendingStopByThreadRef.current[currentThreadId];

      for (const [sId, route] of Object.entries(streamRoutingRef.current)) {
        if (route.threadId === currentThreadId) {
          delete streamRoutingRef.current[sId];
        }
      }
      delete pendingMessageByThreadRef.current[currentThreadId];

      setGeneratingStreams((prev) => {
        const next = { ...prev };
        delete next[currentThreadId];
        return next;
      });

      setThreads((prev) => {
        const next = prev.map((t) => {
          if (t.id !== currentThreadId) return t;
          const finalMsgs = t.messages.map((m) =>
            m.id === assistantMsgId ? { ...m, isStreaming: false, cutOff: Boolean(sendRes?.cutOff) } : m
          );
          return {
            ...t,
            messages: finalMsgs,
          };
        });
        threadsRef.current = next;
        return next;
      });
      flushThreadSave(currentThreadId);

      // Check queued messages
      if (chatQueueRef.current.length > 0) {
        const next = chatQueueRef.current[0];
        const remaining = chatQueueRef.current.slice(1);
        chatQueueRef.current = remaining;
        setChatQueue(remaining);

        if (queueDequeueTimerRef.current) clearTimeout(queueDequeueTimerRef.current);
        queueDequeueTimerRef.current = setTimeout(() => {
          queueDequeueTimerRef.current = null;
          setAttachments([]);
          handleSend(next.text, next.attachments);
        }, 150);
      }
    }
  };

  const handleRegenerate = async (targetMsgId?: string) => {
    if (!config?.baseUrl || !selectedModel) {
      onOpenSettings();
      return;
    }
    const currentThreadId = activeThreadId;
    const currentThread = threads.find((t) => t.id === currentThreadId);
    if (!currentThread || currentThread.messages.length === 0) return;

    if (isGeneratingRef.current[currentThreadId] || generatingStreams[currentThreadId]) {
      await handleStop(currentThreadId);
    }

    let targetIdx = -1;
    if (targetMsgId) {
      targetIdx = currentThread.messages.findIndex((m) => m.id === targetMsgId);
    } else {
      for (let i = currentThread.messages.length - 1; i >= 0; i--) {
        if (currentThread.messages[i].role === 'assistant') {
          targetIdx = i;
          break;
        }
      }
    }
    if (targetIdx === -1) return;

    const targetMsg = currentThread.messages[targetIdx];
    const historyBefore = currentThread.messages.slice(0, targetIdx);
    if (historyBefore.length === 0) return;

    const assistantMsgId = targetMsg.id;
    pendingMessageByThreadRef.current[currentThreadId] = assistantMsgId;
    isGeneratingRef.current[currentThreadId] = true;
    setGeneratingStreams((prev) => ({ ...prev, [currentThreadId]: 'pending' }));

    const updatedResetMsgs = [...currentThread.messages];
    updatedResetMsgs[targetIdx] = {
      ...targetMsg,
      content: '',
      reasoning: '',
      error: undefined,
      isStreaming: true,
      isStopped: false,
    };

    setThreads((prev) => {
      const next = prev.map((t) => {
        if (t.id !== currentThreadId) return t;
        return { ...t, messages: updatedResetMsgs, updatedAt: Date.now() };
      });
      threadsRef.current = next;
      return next;
    });

    persistThreadToDisk(currentThreadId);

    const apiMessages = historyBefore
      .filter((m) => {
        if (m.error) return false;
        if (typeof m.content === 'string') {
          if (m.role === 'assistant' && !m.content.trim()) return false;
          return Boolean(m.content.trim());
        }
        if (Array.isArray(m.content)) {
          return m.content.length > 0;
        }
        return false;
      })
      .map((m) => ({ role: m.role, content: m.content }));

    let sendRes: any = null;
    try {
      sendRes = await window.xlaude.sendChatMessage({
        threadId: currentThreadId,
        messages: apiMessages,
        model: selectedModel,
        effort: effortMode,
      });
    } catch (err: any) {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
      flushDeltas();

      let cleanMsg = err?.message || 'Chat generation failed';
      cleanMsg = cleanMsg.replace(/^Error invoking remote method '[^']+':\s*/i, '');
      cleanMsg = cleanMsg.replace(/^Error:\s*/i, '');

      if (!cleanMsg.includes('aborted') && !cleanMsg.includes('AbortError')) {
        setThreads((prev) => {
          const next = prev.map((t) => {
            if (t.id !== currentThreadId) return t;
            const msgs = t.messages.map((m) => {
              if (m.id === assistantMsgId) {
                return {
                  ...m,
                  error: cleanMsg,
                  isStreaming: false,
                };
              }
              return m;
            });
            return {
              ...t,
              messages: msgs,
            };
          });
          threadsRef.current = next;
          return next;
        });
        flushThreadSave(currentThreadId);
      }
    } finally {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
      flushDeltas();

      isGeneratingRef.current[currentThreadId] = false;
      delete pendingStopByThreadRef.current[currentThreadId];

      for (const [sId, route] of Object.entries(streamRoutingRef.current)) {
        if (route.threadId === currentThreadId) {
          delete streamRoutingRef.current[sId];
        }
      }
      delete pendingMessageByThreadRef.current[currentThreadId];

      setGeneratingStreams((prev) => {
        const next = { ...prev };
        delete next[currentThreadId];
        return next;
      });

      setThreads((prev) => {
        const next = prev.map((t) => {
          if (t.id !== currentThreadId) return t;
          const finalMsgs = t.messages.map((m) =>
            m.id === assistantMsgId ? { ...m, isStreaming: false, cutOff: Boolean(sendRes?.cutOff) } : m
          );
          return {
            ...t,
            messages: finalMsgs,
          };
        });
        threadsRef.current = next;
        return next;
      });
      flushThreadSave(currentThreadId);

      // Check queued messages
      if (chatQueueRef.current.length > 0) {
        const next = chatQueueRef.current[0];
        const remaining = chatQueueRef.current.slice(1);
        chatQueueRef.current = remaining;
        setChatQueue(remaining);

        if (queueDequeueTimerRef.current) clearTimeout(queueDequeueTimerRef.current);
        queueDequeueTimerRef.current = setTimeout(() => {
          queueDequeueTimerRef.current = null;
          setAttachments([]);
          handleSend(next.text, next.attachments);
        }, 150);
      }
    }
  };

  // C6: Edit user message & resend (confirm if >2 dropped)
  const handleEditResend = (msgIndex: number, newContent: string) => {
    const droppedCount = activeThread.messages.length - 1 - msgIndex;
    const execute = () => {
      const truncated = activeThread.messages.slice(0, msgIndex);
      setThreads((prev) => {
        const next = prev.map((t) => (t.id === activeThreadId ? { ...t, messages: truncated } : t));
        threadsRef.current = next;
        return next;
      });
      setEditingMsgId(null);
      handleSend(newContent, []);
    };

    if (droppedCount > 2) {
      setConfirmDropCount(droppedCount);
      setPendingResendAction(() => execute);
    } else {
      execute();
    }
  };

  const handleCopy = async (text: string, id: string) => {
    const success = await copyTextToClipboard(text);
    if (success) {
      setCopiedId(id);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedId(null), 2000);
    }
  };

  const handleRegenerateRef = React.useRef(handleRegenerate);
  handleRegenerateRef.current = handleRegenerate;
  const stableHandleRegenerate = React.useCallback((id?: string) => {
    void handleRegenerateRef.current(id);
  }, []);

  const handleCopyRef = React.useRef(handleCopy);
  handleCopyRef.current = handleCopy;
  const stableHandleCopy = React.useCallback((text: string, id: string) => {
    void handleCopyRef.current(text, id);
  }, []);

  const handleEditCancel = React.useCallback(() => {
    setEditingMsgId(null);
  }, []);

  const editingMsgContentRef = React.useRef(editingMsgContent);
  editingMsgContentRef.current = editingMsgContent;
  const handleEditResendRef = React.useRef(handleEditResend);
  handleEditResendRef.current = handleEditResend;
  const activeMessagesRef = React.useRef(activeThread.messages);
  activeMessagesRef.current = activeThread.messages;

  const stableHandleEditStart = React.useCallback((id?: string) => {
    if (!id) return;
    const msg = activeMessagesRef.current.find((m) => m.id === id);
    if (!msg) return;
    setEditingMsgId(id);
    setEditingMsgContent(typeof msg.content === 'string' ? msg.content : getMessageText(msg.content));
  }, []);

  const stableHandleEditSave = React.useCallback((id?: string) => {
    if (!id) return;
    const idx = activeMessagesRef.current.findIndex((m) => m.id === id);
    if (idx === -1) return;
    handleEditResendRef.current(idx, editingMsgContentRef.current);
  }, []);

  // Filtered threads by search query
  const filteredThreads = useMemo(() => {
    if (!searchQuery.trim()) return threads;
    const q = searchQuery.toLowerCase();
    return threads.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.messages.some((m) => getMessageText(m.content).toLowerCase().includes(q))
    );
  }, [threads, searchQuery]);

  const renderChatInput = () => {
    return (
      <div className="w-full rounded-[16px] bg-input p-[14px_16px] shadow-md border border-divider focus-within:border-accent/40 transition-colors flex flex-col justify-between min-h-[96px] relative">
        {/* /slash command autocomplete popover */}
        {slashQuery !== null && filteredCommands.length > 0 && (
          <div className="absolute bottom-full left-0 right-0 mb-2 bg-elevated border border-divider rounded-[12px] shadow-md p-1.5 max-h-64 overflow-y-auto z-30 select-none">
            <div className="px-2.5 py-1 text-[10px] uppercase tracking-wider text-muted font-semibold flex items-center justify-between border-b border-divider/50 pb-1 mb-1">
              <span>Commands {slashQuery ? `matching /${slashQuery}` : ''}</span>
            </div>
            <div className="flex flex-col gap-0.5">
              {filteredCommands.map((cmd, idx) => {
                const Icon = cmd.icon;
                const isSelected = idx === slashIdx;
                return (
                  <div
                    key={cmd.id}
                    onClick={() => insertSlashCommand(cmd)}
                    onMouseEnter={() => setSlashIdx(idx)}
                    className={`px-2.5 py-2 rounded-[8px] cursor-pointer text-[12px] flex items-center gap-2.5 transition-colors ${isSelected ? 'bg-active text-primary' : 'hover:bg-hover text-secondary hover:text-primary'
                      }`}
                  >
                    <div className="w-5 h-5 rounded-[6px] bg-app border border-divider flex items-center justify-center shrink-0">
                      <Icon className="w-3.5 h-3.5 text-accent" />
                    </div>
                    <span className="font-semibold text-primary">{cmd.name}</span>
                    <span className="text-[11px] text-muted truncate flex-1">{cmd.description}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Restricted File Access Approval Prompt */}
        {pendingApprovals[activeThreadId] && (() => {
          const pending = pendingApprovals[activeThreadId];
          const req = pending.request;
          const handleRespond = async (allow: boolean) => {
            setPendingApprovals((prev) => {
              const next = { ...prev };
              delete next[activeThreadId];
              return next;
            });
            try {
              await window.xlaude.approveChatAction(req.id, allow, false);
            } catch {
              // ignore if stream already aborted
            }
          };
          return (
            <div
              role="alertdialog"
              aria-label="File access permission required"
              className="mb-2.5 p-3 rounded-[10px] bg-elevated border border-border-strong space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <ShieldAlert className="w-4 h-4 text-accent shrink-0" />
                  <span className="text-[12.5px] font-semibold text-primary truncate">
                    Permission required: <span className="font-mono text-accent">{req.tool}</span>
                  </span>
                </div>
                <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-accent-soft text-accent font-medium shrink-0">
                  Restricted
                </span>
              </div>
              {(req.preview?.path || req.preview?.command || req.preview?.url) && (
                <div className="text-[12px] text-secondary font-mono break-all">
                  {[
                    req.preview.path ? `Path: ${req.preview.path}` : '',
                    req.preview.url ? `URL: ${req.preview.url}` : '',
                    req.preview.command || '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}
              {(req.preview?.newContent || req.preview?.target) && (
                <pre className="text-[11px] font-mono bg-app border border-divider rounded-[6px] p-2 max-h-24 overflow-y-auto text-secondary whitespace-pre-wrap break-all">
                  {req.preview.newContent
                    ? `+ ${req.preview.newContent}`
                    : `- ${req.preview.target}\n+ ${req.preview.replacement ?? ''}`}
                </pre>
              )}
              <div className="flex items-center justify-end gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => handleRespond(false)}
                  className="px-3 py-1 rounded-[6px] text-[12px] font-medium border border-border-strong text-secondary hover:text-primary hover:bg-hover transition-colors cursor-pointer"
                >
                  Deny
                </button>
                <button
                  type="button"
                  onClick={() => handleRespond(true)}
                  className="px-3 py-1 rounded-[6px] text-[12px] font-medium bg-accent hover:bg-accent-hover text-[var(--on-accent)] transition-colors cursor-pointer"
                >
                  Allow
                </button>
              </div>
            </div>
          );
        })()}

        {/* Queued Messages Preview */}
        {chatQueue.length > 0 && (
          <div className="mb-2 pb-2 border-b border-divider space-y-1">
            <div className="flex items-center justify-between text-[11px] text-muted">
              <span>Queued ({chatQueue.length})</span>
              <button
                type="button"
                onClick={handleClearChatQueue}
                className="text-muted hover:text-primary cursor-pointer"
              >
                Clear queue
              </button>
            </div>
            {chatQueue.map((q) => (
              <div key={q.id} className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-elevated text-xs text-secondary">
                <span className="truncate">{q.text || `${q.attachments.length} attachment(s)`}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveFromChatQueue(q.id)}
                  className="p-0.5 text-muted hover:text-primary cursor-pointer"
                  aria-label="Remove queued message"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Attachment Chips */}
        {attachments.length > 0 && (
          <div className="flex items-center gap-2 pb-2 mb-1 overflow-x-auto border-b border-divider">
            {attachments.map((att) => (
              <div
                key={att.id}
                className="flex items-center gap-1.5 px-2 py-0.5 rounded-[6px] bg-elevated border border-divider text-[11px] text-primary shrink-0"
              >
                {att.type === 'image' ? (
                  <ImageIcon className="w-3 h-3 text-accent" />
                ) : (
                  <FileText className="w-3 h-3 text-muted" />
                )}
                <span className="truncate max-w-[120px]">{att.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                  className="p-0.5 rounded hover:bg-hover text-muted hover:text-primary cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <textarea
          ref={inputRef}
          rows={2}
          value={input}
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
          }}
          onChange={(e) => {
            const val = e.target.value;
            setInput(val);
            e.target.style.height = 'auto';
            e.target.style.height = `${Math.min(e.target.scrollHeight, 240)}px`;

            const cursor = e.target.selectionStart || 0;
            const textBefore = val.slice(0, cursor);
            const slashMatch = textBefore.match(/(?:^|\s)\/([a-zA-Z0-9_-]*)$/);
            if (slashMatch) {
              setSlashQuery(slashMatch[1].toLowerCase());
              setSlashIdx(0);
            } else {
              setSlashQuery(null);
            }
          }}
          onPaste={(e) => {
            const files: File[] = [];
            if (e.clipboardData.files && e.clipboardData.files.length > 0) {
              for (let i = 0; i < e.clipboardData.files.length; i++) {
                files.push(e.clipboardData.files[i]);
              }
            }
            if (e.clipboardData.items && e.clipboardData.items.length > 0) {
              for (let i = 0; i < e.clipboardData.items.length; i++) {
                const item = e.clipboardData.items[i];
                if (item.kind === 'file') {
                  const f = item.getAsFile();
                  if (f && !files.some((x) => x.name === f.name && x.size === f.size)) {
                    files.push(f);
                  }
                }
              }
            }
            if (files.length > 0) {
              handleFileAttach(files as any);
            }
          }}
          onKeyDown={(e) => {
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
                if (filteredCommands[safeIdx]) {
                  insertSlashCommand(filteredCommands[safeIdx]);
                }
                return;
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                setSlashQuery(null);
                return;
              }
            }

            if (e.key === 'Escape' && isGenerating) {
              e.preventDefault();
              handleStop(activeThreadId);
              return;
            }
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSend();
            }
          }}
          placeholder="How can I help you today?"
          style={{ minHeight: '44px', maxHeight: '240px' }}
          className="w-full bg-transparent text-[14px] leading-[1.5] text-primary placeholder-muted focus:outline-none resize-none"
        />

        {/* Input toolbar row (inside box, bottom) */}
        <div className="flex items-center justify-between pt-2 gap-2 select-none">
          {/* Left: "+" attach icon button */}
          <div className="flex items-center">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,.png,.jpg,.jpeg,.gif,.webp,.svg,.txt,.md,.json,.js,.ts,.py"
              onChange={(e) => {
                handleFileAttach(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-8 h-8 flex items-center justify-center rounded-[8px] hover:bg-hover text-secondary hover:text-primary transition-colors cursor-pointer focus:outline-none focus-visible:outline-none focus:ring-0 focus-visible:ring-1 focus-visible:ring-accent/40 focus-visible:ring-offset-0 outline-none"
              title="Attach file or image"
              aria-label="Attach file"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {/* Right: model picker, send button */}
          <div className="flex items-center space-x-1 sm:space-x-1.5">
            <ModelEffortSelector
              config={config}
              selectedModel={selectedModel}
              onSelectModel={(newModel) => {
                setSelectedModel(newModel);
                onSaveConfig?.({ selectedModel: newModel });
              }}
              effortMode={effortMode}
              onSelectEffort={(newEffort) => {
                onSelectEffort?.(newEffort);
              }}
              onOpenSettings={onOpenSettings}
              displayModelName={displayModelName}
              variant="chat"
              onSaveConfig={onSaveConfig}
            />

            {/* Unified Send / Stop 32x32 button */}
            <SendStopButton
              isRunning={isGenerating}
              canSend={Boolean(input.trim()) || attachments.length > 0}
              onSend={() => handleSend()}
              onStop={() => handleStop(activeThreadId)}
            />
          </div>
        </div>
      </div>
    );
  };

  // Reset textarea height whenever input is cleared (e.g. after sending)
  useEffect(() => {
    if (!input && inputRef.current) {
      inputRef.current.style.height = 'auto';
    }
  }, [input]);

  const prevThreadIdRef = useRef<string | null>(null);
  const seenMsgIdsRef = useRef<Set<string>>(new Set());
  if (activeThreadId !== prevThreadIdRef.current) {
    prevThreadIdRef.current = activeThreadId;
    seenMsgIdsRef.current = new Set((activeThread?.messages || []).map((m) => m.id));
  }
  useEffect(() => {
    for (const m of activeThread?.messages || []) {
      seenMsgIdsRef.current.add(m.id);
    }
  }, [activeThread?.messages]);

  return (
    <div
      className="flex-1 flex overflow-hidden bg-main min-h-0 relative"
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
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        dragCounterRef.current = 0;
        setIsDraggingFile(false);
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
        <div className="absolute inset-3 z-50 rounded-[12px] border-2 border-dashed border-accent bg-app/90 flex items-center justify-center pointer-events-none">
          <span className="text-sm font-medium text-accent">Drop files to attach</span>
        </div>
      )}
      {/* Sidebar: Conversation history */}
      <aside
        style={{ width: isSidebarOpen ? `${sidebarWidth}px` : '0px' }}
        className={`bg-sidebar border-r border-divider flex flex-col shrink-0 select-none overflow-hidden z-20 transition-[width,opacity] duration-[240ms] ease-[var(--ease-smooth)] ${isSidebarOpen ? 'opacity-100' : 'opacity-0 border-r-0 pointer-events-none'
          }`}
      >
        {/* Sidebar Header: Mode Switcher, New Chat & Search with 12px vertical gaps */}
        <div className="p-[16px_12px] flex flex-col gap-3 shrink-0">
          {/* Mode Switcher segmented control */}
          <ModeSwitcher mode={mode} onModeChange={onModeChange} />

          {/* New Chat Button: sleek '+ New' button matching design */}
          <button
            onClick={handleCreateThread}
            className="w-full h-9 rounded-[8px] px-3 bg-elevated hover:bg-hover text-primary text-[13px] font-medium flex items-center gap-2 transition-colors cursor-pointer border-none"
            title="New chat"
            aria-label="New chat"
          >
            <Plus className="w-4 h-4 text-secondary shrink-0" />
            <span>New</span>
          </button>

          {/* Search chats: sleek 'Search' input matching design */}
          <div className="relative flex items-center h-8 px-2 text-muted focus-within:text-primary transition-colors">
            <Search className="w-4 h-4 text-muted shrink-0 mr-2" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search"
              className="w-full h-full bg-transparent border-none text-[13px] text-primary placeholder-muted focus:outline-none"
            />
          </div>
        </div>

        {/* Section title: aligned with thread item text below (container px-3 + item px-3 = pl-6) */}
        <div className="pt-3 pl-6 pr-3 pb-2 text-[11px] font-medium tracking-[0.06em] uppercase text-muted">
          CHATS AND TASKS
        </div>

        {/* Thread List: container padding 0 0 8px, row gap 2px */}
        <div className="flex-1 overflow-y-auto px-3 pb-2 flex flex-col gap-0.5">
          {filteredThreads.length === 0 ? (
            <div className="p-3 text-[12px] text-muted">No chats yet</div>
          ) : (
            filteredThreads.map((th) => {
              const isThreadActiveGenerating = Boolean(generatingStreams[th.id]);
              const isEditing = editingThreadId === th.id;

              return (
                <div
                  key={th.id}
                  onClick={() => handleSelectThread(th.id)}
                  onDoubleClick={() => {
                    setEditingThreadId(th.id);
                    setEditingThreadTitle(th.title);
                  }}
                  className={`group h-9 flex items-center justify-between px-3 rounded-[8px] cursor-pointer text-[13px] transition-colors border-none ${th.id === activeThreadId
                    ? 'bg-active text-primary font-medium'
                    : 'text-secondary hover:text-primary hover:bg-hover'
                    }`}
                >
                  {isEditing ? (
                    <input
                      type="text"
                      value={editingThreadTitle}
                      onChange={(e) => setEditingThreadTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveRename(th.id);
                        if (e.key === 'Escape') setEditingThreadId(null);
                      }}
                      onBlur={() => handleSaveRename(th.id)}
                      autoFocus
                      className="flex-1 bg-app border border-accent rounded px-2 py-0.5 text-[12px] text-primary focus:outline-none"
                    />
                  ) : (
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <span className="truncate" title="Double click to rename">
                        {th.title}
                      </span>
                    </div>
                  )}

                  {isThreadActiveGenerating ? (
                    <Loader2 className="w-3.5 h-3.5 text-accent animate-spin shrink-0 ml-1" />
                  ) : (
                    <div className="opacity-0 group-hover:opacity-100 flex items-center space-x-1 ml-1">
                      <button
                        onClick={(e) => handleDeleteThread(e, th.id)}
                        className="p-1 rounded hover:bg-hover text-muted hover:text-danger transition-colors cursor-pointer"
                        title="Delete Chat"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Sidebar Footer: Avatar 24px circle + name + download & settings icon buttons, padding 12px 16px, height 52px */}
        <div className="p-[12px_16px] h-[52px] border-t border-divider bg-sidebar flex items-center justify-between select-none shrink-0">
          {isEditingProfile ? (
            <div className="flex items-center space-x-1 flex-1 mr-2">
              <input
                type="text"
                value={tempProfileName}
                onChange={(e) => setTempProfileName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveProfileName();
                  if (e.key === 'Escape') {
                    setTempProfileName(currentProfileName);
                    setIsEditingProfile(false);
                  }
                }}
                onBlur={handleSaveProfileName}
                autoFocus
                maxLength={30}
                className="w-full bg-app border border-accent rounded-[6px] px-2 py-0.5 text-[12px] text-primary focus:outline-none"
                placeholder="Your name..."
              />
            </div>
          ) : (
            <div
              onClick={() => {
                setTempProfileName(currentProfileName);
                setIsEditingProfile(true);
              }}
              className="flex items-center space-x-2 truncate cursor-pointer group"
              title="Click to customize profile name"
            >
              <div className="w-6 h-6 rounded-full bg-elevated border border-divider text-secondary flex items-center justify-center text-[11px] font-medium shrink-0 uppercase group-hover:text-primary">
                {currentProfileName.charAt(0) || 'U'}
              </div>
              <span className="truncate text-[13px] font-medium text-primary">
                {currentProfileName}
              </span>
            </div>
          )}

          <div className="flex items-center space-x-1 shrink-0">
            <button
              type="button"
              onClick={handleExportMarkdown}
              className="w-8 h-8 flex items-center justify-center rounded-[8px] hover:bg-hover text-secondary hover:text-primary transition-colors cursor-pointer"
              title="Export thread as Markdown"
            >
              <Download className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="w-8 h-8 flex items-center justify-center rounded-[8px] hover:bg-hover text-secondary hover:text-primary transition-colors cursor-pointer"
              title="Settings"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Sidebar Resizer Handle */}
      {isSidebarOpen && (
        <div
          onMouseDown={(e) => {
            e.preventDefault();
            const startX = e.clientX;
            const startW = sidebarWidth;
            const onMouseMove = (moveEvent: MouseEvent) => {
              const newW = Math.max(220, Math.min(360, startW + (moveEvent.clientX - startX)));
              setSidebarWidth(newW);
              localStorage.setItem('xenide_chat_sidebar_width', String(newW));
            };
            const onMouseUp = () => {
              window.removeEventListener('mousemove', onMouseMove);
              window.removeEventListener('mouseup', onMouseUp);
              activeDragCleanupRef.current = null;
            };
            activeDragCleanupRef.current = onMouseUp;
            window.addEventListener('mousemove', onMouseMove);
            window.addEventListener('mouseup', onMouseUp);
          }}
          className="w-1 hover:w-1.5 hover:bg-accent cursor-col-resize transition-all bg-divider shrink-0 z-10"
        />
      )}

      {/* Main chat window */}
      <main className="flex-1 flex flex-col min-h-0 overflow-hidden relative">
        {!isSidebarOpen && onToggleSidebar && (
          <button
            onClick={onToggleSidebar}
            className="absolute top-2.5 left-2.5 p-1.5 rounded-lg bg-elevated hover:bg-hover border border-divider text-muted hover:text-primary transition-colors shadow-xs z-30 cursor-pointer"
            title="Expand sidebar"
            aria-label="Expand sidebar"
          >
            <PanelLeftOpen className="w-4 h-4 text-accent" />
          </button>
        )}
        {(!config?.baseUrl || !config?.selectedModel) ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center max-w-md mx-auto my-auto p-4 space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-accent-soft border border-accent/20 flex items-center justify-center shadow-lg text-accent">
              <Sparkles className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-primary">Welcome to XENIDE</h3>
              <p className="text-xs text-muted mt-1 leading-relaxed">
                To start chatting or running the IDE Agent, configure your AI model or select an API preset in Settings.
              </p>
            </div>
            <button
              onClick={onOpenSettings}
              className="mt-2 px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover text-xs font-medium text-primary transition-colors flex items-center gap-2 cursor-pointer"
              aria-label="Open Settings to configure API"
            >
              <Sparkles className="w-4 h-4" />
              Configure Model in Settings
            </button>
          </div>
        ) : activeThread.messages.length === 0 ? (
          /* Empty Chat View */
          <div className="flex-1 flex flex-col items-center justify-center px-6 w-full max-w-[760px] mx-auto my-auto transition-all">
            {/* Home greeting: centered, 30px, weight 500, text-primary at 90%, mb-[28px], fade-in 200ms */}
            <h2 className="text-[30px] font-medium text-primary/90 mb-[28px] animate-in fade-in duration-200 select-none text-center">
              {greetingText}
            </h2>

            {/* Input box */}
            <div className="w-full">
              {renderChatInput()}
            </div>

            {/* Suggestion chips below input */}
            <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
              {['Explain code', 'Fix a bug', 'Write a script', 'Review my project'].map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => {
                    setInput(chip);
                    inputRef.current?.focus();
                  }}
                  className="h-8 px-3 rounded-full bg-elevated text-secondary text-[12px] hover:bg-active hover:text-primary transition-colors cursor-pointer"
                >
                  {chip}
                </button>
              ))}
            </div>

            {needsFirstRunSetup && (
              <div
                data-testid="first-run-setup-panel"
                className="w-full mt-5 p-4 rounded-[12px] bg-sidebar border border-divider space-y-3 text-xs"
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[12px] font-medium text-primary tracking-[-0.01em]">
                    Quick Provider Setup
                  </span>
                  <button
                    type="button"
                    onClick={() => setSetupDismissed(true)}
                    className="px-2 py-1 -mr-1.5 rounded-[6px] text-[11px] font-medium text-muted hover:text-primary hover:bg-hover transition-colors cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <div ref={setupMenuRef} className="relative shrink-0">
                    <button
                      type="button"
                      data-testid="setup-provider-trigger"
                      aria-label="Provider preset"
                      aria-haspopup="listbox"
                      aria-expanded={setupMenuOpen}
                      onClick={() => setSetupMenuOpen((o) => !o)}
                      className="w-full sm:w-[152px] h-9 px-3 rounded-[8px] bg-app border border-border-strong hover:border-border-focus focus:outline-none focus:border-border-focus focus:ring-1 focus:ring-accent/30 text-[12.5px] font-medium text-primary flex items-center justify-between gap-2 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span>
                        {setupProvider === 'openrouter'
                          ? 'OpenRouter'
                          : setupProvider === 'openai'
                            ? 'OpenAI'
                            : setupProvider === 'anthropic'
                              ? 'Anthropic'
                              : 'Ollama (Local)'}
                      </span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 text-muted shrink-0 transition-transform duration-150 ${
                          setupMenuOpen ? 'rotate-180 text-secondary' : ''
                        }`}
                      />
                    </button>
                    {setupMenuOpen && (
                      <div
                        role="listbox"
                        aria-label="Provider options"
                        data-testid="setup-provider-menu"
                        className="absolute left-0 top-full mt-1.5 w-full min-w-[172px] p-1 rounded-[10px] bg-elevated border border-border-strong shadow-md z-50 flex flex-col gap-0.5"
                      >
                        {(
                          [
                            { id: 'openrouter', label: 'OpenRouter' },
                            { id: 'openai', label: 'OpenAI' },
                            { id: 'anthropic', label: 'Anthropic' },
                            { id: 'ollama', label: 'Ollama (Local)' },
                          ] as const
                        ).map((opt) => {
                          const isSelected = setupProvider === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              onClick={() => {
                                setSetupProvider(opt.id);
                                setSetupMenuOpen(false);
                              }}
                              className={`w-full px-2.5 py-1.5 rounded-[6px] text-left text-[12.5px] flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-active text-primary font-medium'
                                  : 'text-secondary hover:bg-hover hover:text-primary'
                              }`}
                            >
                              <span>{opt.label}</span>
                              {isSelected && <Check className="w-3.5 h-3.5 text-accent shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  {setupProvider !== 'ollama' && (
                    <div className="relative flex-1 min-w-[200px]">
                      <input
                        type={showSetupKey ? 'text' : 'password'}
                        aria-label="API Key"
                        value={setupApiKey}
                        onChange={(e) => setSetupApiKey(e.target.value)}
                        placeholder="Paste API key..."
                        className="w-full h-9 pl-3 pr-9 rounded-[8px] bg-app border border-border-strong hover:border-border-focus focus:outline-none focus:border-border-focus focus:ring-1 focus:ring-accent/30 text-[12.5px] text-primary placeholder:text-muted leading-normal transition-colors"
                      />
                      <button
                        type="button"
                        aria-label={showSetupKey ? 'Hide API key' : 'Show API key'}
                        onClick={() => setShowSetupKey((v) => !v)}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-[5px] flex items-center justify-center text-muted hover:text-primary hover:bg-hover transition-colors cursor-pointer"
                      >
                        {showSetupKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={setupBusy}
                    onClick={() => void handleFirstRunSetup()}
                    className="h-9 px-4 rounded-[8px] bg-accent hover:bg-accent-hover active:scale-[0.98] text-[var(--on-accent)] font-semibold text-[12.5px] tracking-[-0.01em] transition-all disabled:opacity-50 disabled:pointer-events-none cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    {setupBusy ? 'Testing...' : 'Test & Save'}
                  </button>
                </div>
                {setupStatus && <p className="text-[11.5px] text-secondary leading-normal">{setupStatus}</p>}
              </div>
            )}
          </div>
        ) : (
          /* Active Chat: Messages list and docked bottom input */
          <>
            <div
              ref={scrollContainerRef}
              onScroll={handleScroll}
              className="flex-1 min-h-0 overflow-y-auto py-6"
            >
              <div className="w-full max-w-[760px] mx-auto px-4 chat-msg-list">
                {activeThread.messages.length > 200 && !expandedAllMessages[activeThread.id] && (
                  <div className="text-center py-2">
                    <button
                      onClick={() => setExpandedAllMessages((prev) => ({ ...prev, [activeThread.id]: true }))}
                      className="px-3 py-1.5 rounded-full bg-elevated hover:bg-active border border-divider text-xs text-muted hover:text-primary transition-colors"
                      aria-label="Load earlier messages"
                    >
                      Load earlier messages ({activeThread.messages.length - 100} hidden)
                    </button>
                  </div>
                )}
                {(() => {
                  const isSliced = activeThread.messages.length > 200 && !expandedAllMessages[activeThread.id];
                  const sliceStart = isSliced ? activeThread.messages.length - 100 : 0;
                  const visibleMessages = isSliced ? activeThread.messages.slice(sliceStart) : activeThread.messages;
                  return visibleMessages.map((msg) => {
                    const isEditing = editingMsgId === msg.id;
                    const isNewMsg = !seenMsgIdsRef.current.has(msg.id);

                    if (msg.role === 'user') {
                      return (
                        <div key={msg.id} className={isNewMsg ? 'xenide-enter-message' : undefined}>
                          <UserMessage
                            id={msg.id}
                            content={msg.content}
                            isEditing={isEditing}
                            editingContent={isEditing ? editingMsgContent : ''}
                            onEditChange={setEditingMsgContent}
                            onEditCancel={handleEditCancel}
                            onEditSave={stableHandleEditSave}
                            onEditStart={stableHandleEditStart}
                            onCopy={stableHandleCopy}
                            isCopied={copiedId === msg.id}
                            onZoomImage={setZoomedImage}
                          />
                        </div>
                      );
                    }

                    return (
                      <div key={msg.id} className={isNewMsg ? 'xenide-enter-message' : undefined}>
                        <AssistantMessage
                          id={msg.id}
                          content={msg.content}
                          reasoning={msg.reasoning}
                          isStreaming={Boolean(msg.isStreaming)}
                          isStopped={Boolean(msg.isStopped)}
                          cutOff={Boolean(msg.cutOff)}
                          error={msg.error}
                          reasoningElapsed={reasoningElapsed.current[msg.id]}
                          serif={Boolean(config?.serifAssistantText)}
                          onRegenerate={stableHandleRegenerate}
                          onCopy={stableHandleCopy}
                          isCopied={copiedId === msg.id}
                        />
                      </div>
                    );
                  });
                })()}
                <div ref={messagesEndRef} />
              </div>
            </div>

            {/* C7: Floating Jump to latest button */}
            {showScrollBottom && (
              <button
                onClick={() => scrollToBottom()}
                className="absolute right-8 bottom-32 p-2 rounded-full bg-elevated border border-divider text-primary hover:bg-hover shadow-lg transition-all"
                title="Jump to latest message"
              >
                <ArrowDown className="w-4 h-4 text-accent" />
              </button>
            )}

            {/* Input bar docked at bottom */}
            <div className="w-full max-w-[760px] mx-auto px-4 pb-4 pt-1 shrink-0">
              {renderChatInput()}
            </div>
          </>
        )}

        {/* Confirmation modal for message drop >2 */}
        {confirmDropCount !== null && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4">
            <div className="bg-sidebar border border-warning/40 rounded-xl p-5 max-w-sm w-full shadow-modal">
              <h4 className="text-sm font-semibold text-warning mb-2">Truncate Conversation?</h4>
              <p className="text-xs text-primary mb-4 leading-relaxed">
                Resending from this message will drop {confirmDropCount} subsequent message(s). Are you sure?
              </p>
              <div className="flex justify-end space-x-2">
                <button
                  onClick={() => {
                    setConfirmDropCount(null);
                    setPendingResendAction(null);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs text-muted hover:text-primary cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    const action = pendingResendAction;
                    setConfirmDropCount(null);
                    setPendingResendAction(null);
                    action?.();
                  }}
                  className="px-3 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-xs font-medium text-[var(--on-accent)] cursor-pointer"
                >
                  Continue
                </button>
              </div>
            </div>
          </div>
        )}

        {/* In-app Alert Modal */}
        {alertModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4">
            <div className="bg-sidebar border border-warning/40 rounded-xl p-5 max-w-sm w-full shadow-modal">
              <h4 className="text-sm font-semibold text-warning mb-2">{alertModal.title}</h4>
              <p className="text-xs text-primary mb-4 leading-relaxed">{alertModal.message}</p>
              <div className="flex justify-end">
                <button
                  onClick={() => setAlertModal(null)}
                  className="px-3 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-xs font-medium text-[var(--on-accent)] transition-opacity cursor-pointer"
                >
                  OK
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Click-to-zoom modal for image attachments */}
        {zoomedImage && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-overlay backdrop-blur-sm p-4"
            onClick={() => setZoomedImage(null)}
          >
            <div className="relative max-w-4xl max-h-[90vh] flex flex-col items-center" onClick={(e) => e.stopPropagation()}>
              <button
                onClick={() => setZoomedImage(null)}
                className="absolute -top-10 right-0 p-1.5 rounded-full bg-elevated text-muted hover:text-primary hover:bg-sidebar border border-divider transition-colors cursor-pointer"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>
              <img
                src={zoomedImage}
                alt="Enlarged attachment"
                className="max-h-[85vh] max-w-full rounded-lg object-contain border border-divider shadow-2xl"
              />
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
