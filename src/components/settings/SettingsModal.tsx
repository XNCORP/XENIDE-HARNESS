// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  AlertCircle,
  Terminal,
  Copy,
  Check,
  Trash2,
  Database,
} from 'lucide-react';
import {
  AppConfig,
  PermissionMode,
  McpServerConfig,
  McpServerStatus,
  SkillItem,
  StoragePathsInfo,
  IdeProjectSummary,
  ThemeId,
  UpdateState,
} from '../../types';
import { Checkbox } from '../common/Checkbox';
import { useThemedLogo } from '../../lib/useThemedLogo';
import { copyTextToClipboard } from '../../lib/clipboard';
import {
  ModalShell,
  Header,
  TabList,
  Button,
  InfoBox,
  xsOutlineBtnClass,
  xsPrimaryBtnClass,
} from './SettingsPrimitives';
import { ProviderTab } from './tabs/ProviderTab';
import { ModelTab } from './tabs/ModelTab';
import { AgentTab } from './tabs/AgentTab';
import { SkillsTab } from './tabs/SkillsTab';
import { McpTab } from './tabs/McpTab';
import { StorageTab } from './tabs/StorageTab';
import { AppearanceTab } from './tabs/AppearanceTab';
import { AboutTab } from './tabs/AboutTab';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: AppConfig | null;
  onSave: (config: Partial<AppConfig> & { clearApiKey?: boolean }) => Promise<void>;
  onPreviewTheme?: (theme: ThemeId | null) => void;
  workspacePath?: string | null;
  updateState?: UpdateState | null;
  onCheckForUpdates?: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  config,
  onSave,
  onPreviewTheme,
  workspacePath,
  updateState,
  onCheckForUpdates,
}) => {
  const [activeTab, setActiveTab] = useState<'provider' | 'model' | 'agent' | 'skills' | 'mcp' | 'storage' | 'appearance' | 'about'>('provider');
  const logoUrl = useThemedLogo();

  // History & Storage state
  const [storagePaths, setStoragePaths] = useState<StoragePathsInfo | null>(null);
  const [ideProjectsList, setIdeProjectsList] = useState<IdeProjectSummary[]>([]);
  const [storageLoading, setStorageLoading] = useState(false);
  const [storageStatusMsg, setStorageStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [confirmMigrateModal, setConfirmMigrateModal] = useState<{
    target: 'chat' | 'ide';
    newPath: string;
    itemCount: number;
    isRestore?: boolean;
  } | null>(null);
  const [confirmClearProject, setConfirmClearProject] = useState<{
    path: string;
    name: string;
  } | null>(null);
  const [migrateChecked, setMigrateChecked] = useState(true);
  const [copiedStorageKey, setCopiedStorageKey] = useState<string | null>(null);
  const [confirmResetModal, setConfirmResetModal] = useState(false);
  const [confirmUnsavedModal, setConfirmUnsavedModal] = useState(false);

  // Provider
  const [provider, setProvider] = useState<string>('openai');
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [profileName, setProfileName] = useState('User');
  const [clearKeyPending, setClearKeyPending] = useState(false);
  const [testStatus, setTestStatus] = useState<string | null>(null);
  const [testLatency, setTestLatency] = useState<number | null>(null);
  const [testingConnection, setTestingConnection] = useState(false);

  // Model
  const [selectedModel, setSelectedModel] = useState('');
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [modelTierFilter, setModelTierFilter] = useState<'all' | 'free' | 'paid'>('all');
  const [temperature, setTemperature] = useState(0.7);
  const [maxTokens, setMaxTokens] = useState<number | ''>('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [supportsImages, setSupportsImages] = useState(false);
  const [keepImagesInHistory, setKeepImagesInHistory] = useState(false);
  const [serifAssistantText, setSerifAssistantText] = useState(false);
  const [chatMcpEnabled, setChatMcpEnabled] = useState(false);
  const [chatMcpAccessMode, setChatMcpAccessMode] = useState<'restricted' | 'unrestricted'>('restricted');
  const [chatFileAccessEnabled, setChatFileAccessEnabled] = useState(false);
  const [chatFileAccessMode, setChatFileAccessMode] = useState<'restricted' | 'unrestricted'>('restricted');

  // Agent
  const [permissionMode, setPermissionMode] = useState<PermissionMode>('ask');
  const [contextLimit, setContextLimit] = useState<number>(100000);
  const [commandTimeout, setCommandTimeout] = useState<number>(120);
  const [maxTurns, setMaxTurns] = useState<number>(25);
  const [theme, setTheme] = useState<ThemeId>('system');
  const [showAutoAllConfirm, setShowAutoAllConfirm] = useState(false);

  // MCP Servers
  const [mcpServers, setMcpServers] = useState<Record<string, McpServerConfig>>({});
  const [mcpStatuses, setMcpStatuses] = useState<Record<string, McpServerStatus>>({});
  const [restartingServer, setRestartingServer] = useState<string | null>(null);
  const [viewingStderrServer, setViewingStderrServer] = useState<string | null>(null);
  const [copiedStderr, setCopiedStderr] = useState(false);
  const [newMcpName, setNewMcpName] = useState('');
  const [newMcpCommand, setNewMcpCommand] = useState('');
  const [newMcpArgs, setNewMcpArgs] = useState('');

  // Skills
  const [skills, setSkills] = useState<SkillItem[]>([]);
  const [skillUrlInput, setSkillUrlInput] = useState('');
  const [isInstallingSkill, setIsInstallingSkill] = useState(false);
  const [skillMessage, setSkillMessage] = useState<string | null>(null);
  const [skillError, setSkillError] = useState<string | null>(null);

  // General state
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [fetchSuccess, setFetchSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const prevIsOpenRef = useRef(false);
  const openerRef = useRef<HTMLElement | null>(null);
  const modalRef = useRef<HTMLDivElement | null>(null);
  const initialSnapshotRef = useRef<string>('');
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const justOpened = isOpen && !prevIsOpenRef.current;
    const justClosed = !isOpen && prevIsOpenRef.current;
    prevIsOpenRef.current = isOpen;
    if (justClosed) {
      openerRef.current?.focus?.();
      openerRef.current = null;
      return;
    }
    if (!isOpen) return;
    if (justOpened) {
      openerRef.current = document.activeElement as HTMLElement | null;
      setConfirmUnsavedModal(false);
      setFetchError(null);
      setFetchSuccess(null);
      setSkillError(null);
      setSkillMessage(null);
      setStorageStatusMsg(null);
    }
    if (justOpened && config) {
      setProvider(config.provider || 'openai');
      setBaseUrl(config.baseUrl || 'https://api.openai.com/v1');
      setApiKey('');
      setProfileName(config.profileName || 'User');
      setClearKeyPending(false);
      setSelectedModel(config.selectedModel || '');
      setAvailableModels(config.availableModels || []);
      setModelTierFilter(config.modelTierFilter || 'all');
      setTemperature(config.temperature ?? 0.7);
      setMaxTokens(config.maxTokens ?? '');
      setSystemPrompt(config.systemPrompt || 'You are XENIDE, an expert AI software engineer and assistant.');
      setSupportsImages(config.supportsImages ?? false);
      setKeepImagesInHistory(config.keepImagesInHistory ?? false);
      setSerifAssistantText(config.serifAssistantText ?? false);
      setChatMcpEnabled(config.chatMcpEnabled ?? false);
      setChatMcpAccessMode(config.chatMcpAccessMode === 'unrestricted' ? 'unrestricted' : 'restricted');
      setChatFileAccessEnabled(config.chatFileAccessEnabled ?? false);
      setChatFileAccessMode(config.chatFileAccessMode === 'unrestricted' ? 'unrestricted' : 'restricted');
      setPermissionMode(config.permissionMode || 'ask');
      setContextLimit(config.contextLimit ?? 100000);
      setCommandTimeout(config.commandTimeout ?? 120);
      setMaxTurns(config.maxTurns ?? 25);
      setTheme(config.theme ?? 'system');
      setMcpServers(config.mcpServers || {});
      setTestStatus(null);
      setTestLatency(null);
      initialSnapshotRef.current = JSON.stringify({
        provider: config.provider || 'openai',
        baseUrl: config.baseUrl || 'https://api.openai.com/v1',
        apiKey: '',
        profileName: config.profileName || 'User',
        clearKeyPending: false,
        selectedModel: config.selectedModel || '',
        modelTierFilter: config.modelTierFilter || 'all',
        temperature: config.temperature ?? 0.7,
        maxTokens: config.maxTokens ?? '',
        systemPrompt: config.systemPrompt || 'You are XENIDE, an expert AI software engineer and assistant.',
        supportsImages: config.supportsImages ?? false,
        keepImagesInHistory: config.keepImagesInHistory ?? false,
        serifAssistantText: config.serifAssistantText ?? false,
        chatMcpEnabled: config.chatMcpEnabled ?? false,
        chatMcpAccessMode: config.chatMcpAccessMode === 'unrestricted' ? 'unrestricted' : 'restricted',
        chatFileAccessEnabled: config.chatFileAccessEnabled ?? false,
        chatFileAccessMode: config.chatFileAccessMode === 'unrestricted' ? 'unrestricted' : 'restricted',
        permissionMode: config.permissionMode || 'ask',
        contextLimit: config.contextLimit ?? 100000,
        commandTimeout: config.commandTimeout ?? 120,
        maxTurns: config.maxTurns ?? 25,
        theme: config.theme ?? 'system',
        mcpServers: config.mcpServers || {},
      });
    }
  }, [config, isOpen]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'mcp' || !window.xlaude?.getMcpStatus) return;
    let cancelled = false;
    window.xlaude.getMcpStatus().then((s) => {
      if (!cancelled) setMcpStatuses(s);
    }).catch(console.error);
    return () => { cancelled = true; };
  }, [isOpen, activeTab]);

  const loadStorageInfo = async (isCancelled?: () => boolean) => {
    if (!window.xlaude?.getStoragePaths) return;
    try {
      setStorageLoading(true);
      const paths = await window.xlaude.getStoragePaths();
      if (isCancelled?.()) return;
      setStoragePaths(paths);
      if (window.xlaude.listIdeProjects) {
        const projs = await window.xlaude.listIdeProjects();
        if (!isCancelled?.()) setIdeProjectsList(projs);
      }
    } catch (err: any) {
      console.warn('Failed to load storage info:', err);
    } finally {
      if (!isCancelled?.()) setStorageLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen || activeTab !== 'storage') return;
    let cancelled = false;
    loadStorageInfo(() => cancelled);
    return () => { cancelled = true; };
  }, [isOpen, activeTab]);

  const handleBrowseStoragePath = async (target: 'chat' | 'ide') => {
    if (!window.xlaude?.selectStorageDirectory) return;
    const selected = await window.xlaude.selectStorageDirectory();
    if (!selected) return;

    const count = target === 'chat'
      ? (storagePaths?.chatThreadsCount ?? 0)
      : (storagePaths?.ideProjectsCount ?? 0);

    setConfirmMigrateModal({
      target,
      newPath: selected,
      itemCount: count,
      isRestore: false,
    });
    setMigrateChecked(true);
  };

  const handleRequestRestoreDefault = (target: 'chat' | 'ide') => {
    const defaultPath = target === 'chat'
      ? storagePaths?.defaultChatHistoryPath
      : storagePaths?.defaultIdeHistoryPath;
    if (!defaultPath) return;

    const count = target === 'chat'
      ? (storagePaths?.chatThreadsCount ?? 0)
      : (storagePaths?.ideProjectsCount ?? 0);

    setConfirmMigrateModal({
      target,
      newPath: defaultPath,
      itemCount: count,
      isRestore: true,
    });
    setMigrateChecked(true);
  };

  const handleExecutePathChange = async () => {
    if (!confirmMigrateModal) return;
    const { target, newPath } = confirmMigrateModal;
    setStorageLoading(true);
    setStorageStatusMsg(null);
    try {
      if (target === 'chat') {
        const res = await window.xlaude.setChatStoragePath({ newPath, migrate: migrateChecked });
        if (res.success) {
          setStorageStatusMsg({
            type: 'success',
            text: `Chat history location updated to ${newPath}${res.count ? ` (${res.count} threads copied)` : ''}.`,
          });
        } else {
          setStorageStatusMsg({ type: 'error', text: res.error || 'Failed to update chat history location.' });
        }
      } else {
        const res = await window.xlaude.setIdeStoragePath({ newPath, migrate: migrateChecked });
        if (res.success) {
          setStorageStatusMsg({
            type: 'success',
            text: `IDE history location updated to ${newPath}${res.count ? ` (${res.count} project histories copied)` : ''}.`,
          });
        } else {
          setStorageStatusMsg({ type: 'error', text: res.error || 'Failed to update IDE history location.' });
        }
      }
      await loadStorageInfo();
    } catch (err: any) {
      setStorageStatusMsg({ type: 'error', text: err.message || 'Error updating storage location.' });
    } finally {
      setStorageLoading(false);
      setConfirmMigrateModal(null);
    }
  };

  const handleClearProjectHistory = (workspacePath: string, projName: string) => {
    setConfirmClearProject({ path: workspacePath, name: projName });
  };

  const executeClearProjectHistory = async () => {
    if (!confirmClearProject) return;
    const { path: wsPath, name: projName } = confirmClearProject;
    setConfirmClearProject(null);
    try {
      await window.xlaude.clearIdeHistory(wsPath);
      setStorageStatusMsg({ type: 'success', text: `History cleared for "${projName}".` });
      await loadStorageInfo();
    } catch (err: any) {
      setStorageStatusMsg({ type: 'error', text: err.message || 'Failed to clear project history.' });
    }
  };

  const currentSnapshot = JSON.stringify({
    provider,
    baseUrl,
    apiKey,
    profileName,
    clearKeyPending,
    selectedModel,
    modelTierFilter,
    temperature,
    maxTokens,
    systemPrompt,
    supportsImages,
    keepImagesInHistory,
    serifAssistantText,
    chatMcpEnabled,
    chatMcpAccessMode,
    chatFileAccessEnabled,
    chatFileAccessMode,
    permissionMode,
    contextLimit,
    commandTimeout,
    maxTurns,
    theme,
    mcpServers,
  });

  const handleRequestClose = React.useCallback(() => {
    if (initialSnapshotRef.current && currentSnapshot !== initialSnapshotRef.current) {
      setConfirmUnsavedModal(true);
      return;
    }
    onPreviewTheme?.(null);
    onClose();
  }, [currentSnapshot, onClose, onPreviewTheme]);

  // C10: Esc closes top-most open dialog first + Tab focus trap
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (viewingStderrServer) {
          setViewingStderrServer(null);
        } else if (confirmMigrateModal) {
          setConfirmMigrateModal(null);
        } else if (confirmClearProject) {
          setConfirmClearProject(null);
        } else if (confirmResetModal) {
          setConfirmResetModal(false);
        } else if (confirmUnsavedModal) {
          setConfirmUnsavedModal(false);
        } else if (showAutoAllConfirm) {
          setShowAutoAllConfirm(false);
        } else {
          onClose();
        }
        return;
      }

      if (e.key === 'Tab' && modalRef.current) {
        const focusables = Array.from(
          modalRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isOpen,
    onClose,
    handleRequestClose,
    viewingStderrServer,
    confirmMigrateModal,
    confirmClearProject,
    confirmResetModal,
    confirmUnsavedModal,
    showAutoAllConfirm,
  ]);

  const loadSkills = React.useCallback(async (isCancelled?: () => boolean) => {
    try {
      if (window.xlaude?.listSkills) {
        const list = await window.xlaude.listSkills(workspacePath || undefined);
        if (!isCancelled?.()) setSkills(list || []);
      }
    } catch (e: any) {
      if (!isCancelled?.()) setSkillError(e.message || 'Failed to list skills');
    }
  }, [workspacePath]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'skills') return;
    let cancelled = false;
    loadSkills(() => cancelled);
    return () => { cancelled = true; };
  }, [isOpen, activeTab, loadSkills]);

  const handleInstallSkill = async (global = false) => {
    if (!skillUrlInput.trim()) return;
    setIsInstallingSkill(true);
    setSkillError(null);
    setSkillMessage(null);
    try {
      const res = await window.xlaude.installSkill({
        url: skillUrlInput.trim(),
        global,
        workspacePath: workspacePath || undefined,
      });
      setSkillMessage(res.message);
      setSkillUrlInput('');
      await loadSkills();
    } catch (err: any) {
      setSkillError(err.message || 'Failed to install skill');
    } finally {
      setIsInstallingSkill(false);
    }
  };

  const handleDeleteSkill = async (name: string, global = false) => {
    try {
      await window.xlaude.deleteSkill({
        name,
        global,
        workspacePath: workspacePath || undefined,
      });
      await loadSkills();
    } catch (err: any) {
      setSkillError(err.message || 'Failed to delete skill');
    }
  };

  if (!isOpen) return null;

  const handleSelectPermissionMode = (mode: PermissionMode) => {
    if (mode === 'auto-all') {
      setShowAutoAllConfirm(true);
      return;
    }
    setPermissionMode(mode);
  };

  const handleConfirmAutoAll = (confirmed: boolean) => {
    setShowAutoAllConfirm(false);
    if (confirmed) {
      setPermissionMode('auto-all');
    }
  };

  const handleFetchModels = async () => {
    if (!baseUrl) {
      setFetchError('Please provide a Base URL first');
      return;
    }
    setFetching(true);
    setFetchError(null);
    setFetchSuccess(null);

    try {
      const models = await window.xlaude.fetchModels(baseUrl, apiKey);
      setAvailableModels(models);
      setFetchSuccess(`Fetched ${models.length} model(s) successfully!`);
      if (models.length > 0 && (!selectedModel || !models.includes(selectedModel))) {
        setSelectedModel(models[0]);
      }
    } catch (err: any) {
      setFetchError(err.message || 'Failed to connect and fetch models');
    } finally {
      setFetching(false);
    }
  };

  // C10: Test connection button reporting latency
  const handleTestConnection = async () => {
    if (!baseUrl) {
      setTestStatus('Base URL required');
      return;
    }
    setTestingConnection(true);
    setTestStatus(null);
    setTestLatency(null);
    const start = performance.now();
    try {
      const models = await window.xlaude.fetchModels(baseUrl, apiKey);
      const latency = Math.round(performance.now() - start);
      setTestLatency(latency);
      setTestStatus(`Connected! ${models.length} model(s) available.`);
    } catch (err: any) {
      setTestStatus(`Failed: ${err.message}`);
    } finally {
      setTestingConnection(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload: Partial<AppConfig> & { clearApiKey?: boolean } = {
        baseUrl,
        selectedModel,
        availableModels,
        temperature,
        systemPrompt,
        permissionMode,
        contextLimit,
        commandTimeout,
        maxTurns,
        supportsImages,
        keepImagesInHistory,
        serifAssistantText,
        chatMcpEnabled,
        chatMcpAccessMode,
        chatFileAccessEnabled,
        chatFileAccessMode,
        provider,
        mcpServers,
        profileName: profileName.trim() || config?.defaultProfileName || '',
        modelTierFilter,
        theme,
      };
      if (maxTokens !== '' && !isNaN(Number(maxTokens))) {
        payload.maxTokens = Number(maxTokens);
      }
      if (clearKeyPending) {
        payload.clearApiKey = true;
      } else if (apiKey.trim()) {
        payload.apiKey = apiKey.trim();
      }
      await onSave(payload);
      onClose();
    } catch (err: any) {
      setFetchError(err.message || 'Failed to save configuration');
    } finally {
      setSaving(false);
    }
  };

  const SETTINGS_TABS = [
    { id: 'provider', label: 'Provider' },
    { id: 'model', label: 'Model' },
    { id: 'agent', label: 'Agent' },
    { id: 'skills', label: 'Skills' },
    { id: 'mcp', label: 'MCP' },
    { id: 'storage', label: 'Storage' },
    { id: 'appearance', label: 'Appearance' },
    { id: 'about', label: 'About' },
  ] as const;

  return (
    <ModalShell ariaLabelledBy="settings-modal-title" modalRef={modalRef}>
      <Header
        titleId="settings-modal-title"
        title="Settings"
        subtitle="Preferences, API credentials & runtime controls"
        onClose={handleRequestClose}
      />

      <TabList
        tabs={SETTINGS_TABS}
        activeTab={activeTab}
        onSelect={setActiveTab}
        idPrefix="settings"
      />

      {/* Tab Body */}
      <div
        role="tabpanel"
        id={`settings-panel-${activeTab}`}
        aria-labelledby={`settings-tab-${activeTab}`}
        className="flex-1 overflow-y-auto xenide-settings-scrollbar p-5 space-y-5 text-[13px]"
      >
        {fetchError && activeTab !== 'provider' && (
          <InfoBox tone="danger" icon={<AlertCircle className="w-4 h-4" />}>
            {fetchError}
          </InfoBox>
        )}

          {activeTab === 'provider' && (
            <ProviderTab
              config={config}
              profileName={profileName}
              onProfileNameChange={setProfileName}
              provider={provider}
              baseUrl={baseUrl}
              onBaseUrlChange={setBaseUrl}
              onSelectPreset={(preset) => {
                if (preset.url) setBaseUrl(preset.url);
                setProvider(preset.provider);
                if (preset.defaultModel) setSelectedModel(preset.defaultModel);
              }}
              apiKey={apiKey}
              onApiKeyChange={setApiKey}
              clearKeyPending={clearKeyPending}
              onRequestClearKey={() => {
                setClearKeyPending(true);
                setApiKey('');
              }}
              testingConnection={testingConnection}
              testStatus={testStatus}
              testLatency={testLatency}
              onTestConnection={handleTestConnection}
            />
          )}

          {activeTab === 'model' && (
            <ModelTab
              availableModels={availableModels}
              selectedModel={selectedModel}
              onSelectedModelChange={setSelectedModel}
              modelTierFilter={modelTierFilter}
              onModelTierFilterChange={setModelTierFilter}
              fetching={fetching}
              fetchSuccess={fetchSuccess}
              fetchError={fetchError}
              onFetchModels={handleFetchModels}
              temperature={temperature}
              onTemperatureChange={setTemperature}
              maxTokens={maxTokens}
              onMaxTokensChange={setMaxTokens}
              supportsImages={supportsImages}
              onSupportsImagesChange={setSupportsImages}
              keepImagesInHistory={keepImagesInHistory}
              onKeepImagesInHistoryChange={setKeepImagesInHistory}
              serifAssistantText={serifAssistantText}
              onSerifAssistantTextChange={setSerifAssistantText}
              chatMcpEnabled={chatMcpEnabled}
              onChatMcpEnabledChange={setChatMcpEnabled}
              chatMcpAccessMode={chatMcpAccessMode}
              onChatMcpAccessModeChange={setChatMcpAccessMode}
              chatFileAccessEnabled={chatFileAccessEnabled}
              onChatFileAccessEnabledChange={setChatFileAccessEnabled}
              chatFileAccessMode={chatFileAccessMode}
              onChatFileAccessModeChange={setChatFileAccessMode}
              systemPrompt={systemPrompt}
              onSystemPromptChange={setSystemPrompt}
            />
          )}

          {activeTab === 'agent' && (
            <AgentTab
              permissionMode={permissionMode}
              onSelectPermissionMode={handleSelectPermissionMode}
              showAutoAllConfirm={showAutoAllConfirm}
              onConfirmAutoAll={handleConfirmAutoAll}
              contextLimit={contextLimit}
              onContextLimitChange={setContextLimit}
              commandTimeout={commandTimeout}
              onCommandTimeoutChange={setCommandTimeout}
              maxTurns={maxTurns}
              onMaxTurnsChange={setMaxTurns}
            />
          )}

          {activeTab === 'skills' && (
            <SkillsTab
              skills={skills}
              skillUrlInput={skillUrlInput}
              onSkillUrlInputChange={setSkillUrlInput}
              isInstallingSkill={isInstallingSkill}
              skillMessage={skillMessage}
              skillError={skillError}
              onInstallSkill={handleInstallSkill}
              onDeleteSkill={handleDeleteSkill}
            />
          )}

          {activeTab === 'mcp' && (
            <McpTab
              mcpServers={mcpServers}
              setMcpServers={setMcpServers}
              mcpStatuses={mcpStatuses}
              setMcpStatuses={setMcpStatuses}
              restartingServer={restartingServer}
              setRestartingServer={setRestartingServer}
              setViewingStderrServer={setViewingStderrServer}
              setCopiedStderr={setCopiedStderr}
              setFetchError={setFetchError}
              newMcpName={newMcpName}
              setNewMcpName={setNewMcpName}
              newMcpCommand={newMcpCommand}
              setNewMcpCommand={setNewMcpCommand}
              newMcpArgs={newMcpArgs}
              setNewMcpArgs={setNewMcpArgs}
            />
          )}

          {activeTab === 'storage' && (
            <StorageTab
              storagePaths={storagePaths}
              ideProjectsList={ideProjectsList}
              storageLoading={storageLoading}
              storageStatusMsg={storageStatusMsg}
              copiedStorageKey={copiedStorageKey}
              onCopyPath={async (key, value) => {
                const ok = await copyTextToClipboard(value);
                if (ok) {
                  setCopiedStorageKey(key);
                  if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
                  copyTimerRef.current = setTimeout(() => setCopiedStorageKey(null), 2000);
                }
              }}
              onBrowseStoragePath={handleBrowseStoragePath}
              onRequestRestoreDefault={handleRequestRestoreDefault}
              onRefreshStorage={() => loadStorageInfo()}
              onClearProjectHistory={handleClearProjectHistory}
            />
          )}

          {activeTab === 'appearance' && (
            <AppearanceTab
              theme={theme}
              onThemeChange={(nextTheme) => {
                setTheme(nextTheme);
                onPreviewTheme?.(nextTheme);
              }}
            />
          )}

          {activeTab === 'about' && (
            <AboutTab
              logoNode={
                <img
                  src={logoUrl}
                  alt="XENIDE"
                  className="w-12 h-12 block shrink-0 flex-shrink-0 rounded-lg object-contain"
                />
              }
              updateState={updateState}
              onCheckForUpdates={onCheckForUpdates}
            />
          )}
      </div>

      {/* Footer */}
      <div className="h-[60px] flex items-center justify-between px-5 border-t border-divider bg-sidebar shrink-0">
        <Button variant="secondary" onClick={() => setConfirmResetModal(true)}>
          Reset to defaults
        </Button>
        <div className="flex items-center gap-3">
          <Button variant="secondary" onClick={handleRequestClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Save & Apply'}
          </Button>
        </div>
      </div>

      {confirmUnsavedModal && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-overlay backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Discard unsaved changes"
        >
          <div className="bg-sidebar border border-border-strong rounded-[16px] shadow-modal w-full max-w-sm p-5 space-y-4">
            <h3 className="text-[14px] font-semibold text-primary">Discard unsaved changes?</h3>
            <p className="text-[12px] text-secondary leading-relaxed">
              You have modified settings that have not been saved. Leaving now will discard those changes.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" autoFocus onClick={() => setConfirmUnsavedModal(false)}>
                Keep editing
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  setConfirmUnsavedModal(false);
                  onPreviewTheme?.(null);
                  onClose();
                }}
              >
                Discard
              </Button>
            </div>
          </div>
        </div>
      )}

      {confirmResetModal && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-overlay backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Reset settings to defaults"
        >
          <div className="bg-sidebar border border-border-strong rounded-xl shadow-modal w-full max-w-sm p-5 space-y-4">
            <h3 className="text-[14px] font-semibold text-primary">Reset settings to defaults?</h3>
            <p className="text-[12px] text-secondary leading-relaxed">
              This restores default provider URL, model, prompt, temperature, and permission mode (Ask). Your API key is not cleared unless you click Remove key.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmResetModal(false)}
                className={xsOutlineBtnClass}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setProvider('openai');
                  setBaseUrl('https://openrouter.ai/api/v1');
                  setSelectedModel('anthropic/claude-sonnet-4');
                  setSystemPrompt('You are XENIDE, an expert AI software engineer and assistant.');
                  setTemperature(0.7);
                  setPermissionMode('ask');
                  setMaxTurns(50);
                  setProfileName(config?.defaultProfileName || '');
                  setTheme('system');
                  setChatMcpAccessMode('restricted');
                  setChatFileAccessEnabled(false);
                  setChatFileAccessMode('restricted');
                  onPreviewTheme?.('system');
                  setConfirmResetModal(false);
                }}
                className="h-9 px-3.5 rounded-md text-[13px] font-semibold bg-danger hover:bg-danger-hover text-app cursor-pointer"
              >
                Reset
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Storage Migration Confirmation Dialog */}
      {confirmMigrateModal && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-overlay backdrop-blur-[2px] p-4">
          <div className="bg-sidebar border border-border-strong rounded-xl shadow-modal w-full max-w-md p-5 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-accent-soft border border-accent flex items-center justify-center text-accent shrink-0">
                <Database className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-[14px] font-semibold text-primary">
                  {confirmMigrateModal.isRestore ? 'Restore Default Storage' : 'Change Storage Location'}
                </h3>
                <p className="text-[12px] text-secondary">
                  {confirmMigrateModal.target === 'chat' ? 'Chat History' : 'IDE Project History'}
                </p>
              </div>
            </div>

            <div className="space-y-1.5 text-[12px]">
              <p className="text-secondary font-medium">New destination folder:</p>
              <div className="p-2.5 rounded-md bg-app border border-border-strong font-mono text-[11px] text-primary break-all select-all">
                {confirmMigrateModal.newPath}
              </div>
            </div>

            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-main border border-border-strong">
              <Checkbox
                checked={migrateChecked}
                onChange={setMigrateChecked}
                id="migrate-files-checkbox"
                aria-label="Migrate existing files"
              />
              <label htmlFor="migrate-files-checkbox" className="text-[12px] text-primary cursor-pointer select-none">
                <span className="font-medium">Safely copy existing data</span>
                <span className="block text-[11px] text-secondary mt-0.5">
                  Copies existing {confirmMigrateModal.target === 'chat' ? 'conversation threads' : 'project histories'} ({confirmMigrateModal.itemCount} items) to the new location. Original files will not be deleted.
                </span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border-strong">
              <button
                type="button"
                onClick={() => setConfirmMigrateModal(null)}
                className={xsOutlineBtnClass}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecutePathChange}
                disabled={storageLoading}
                className={xsPrimaryBtnClass}
              >
                {storageLoading ? 'Applying...' : 'Apply Location'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clear Project History Confirmation Dialog */}
      {confirmClearProject && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-overlay backdrop-blur-[2px] p-4">
          <div className="bg-sidebar border border-border-strong rounded-xl shadow-modal w-full max-w-md p-5 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-danger-soft border border-danger flex items-center justify-center text-danger shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[14px] font-semibold text-primary">Clear Project History?</h3>
                <p className="text-[12px] text-secondary truncate">{confirmClearProject.name}</p>
              </div>
            </div>

            <p className="text-[12px] text-secondary leading-relaxed">
              This will remove stored agent timeline logs, checkpoints, todos, and session context for this folder. Workspace files will not be touched.
            </p>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border-strong">
              <button
                type="button"
                onClick={() => setConfirmClearProject(null)}
                className={xsOutlineBtnClass}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeClearProjectHistory}
                className="h-9 px-4 rounded-md text-[13px] font-semibold bg-danger hover:bg-danger-hover text-app transition-colors cursor-pointer"
              >
                Clear History
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stderr Viewer Modal */}
      {viewingStderrServer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4">
          <div className="bg-sidebar border border-border-strong rounded-xl p-5 max-w-lg w-full shadow-modal space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-[14px] font-semibold text-primary flex items-center gap-2">
                <Terminal className="w-4 h-4 text-accent" />
                <span>Stderr: {viewingStderrServer}</span>
              </h4>
              <button
                type="button"
                onClick={() => setViewingStderrServer(null)}
                aria-label="Close stderr viewer"
                className="p-1 rounded text-secondary hover:text-primary"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="bg-app p-3 rounded-md font-mono text-[12px] text-secondary max-h-60 overflow-y-auto whitespace-pre-wrap select-text border border-border-strong">
              {mcpStatuses[viewingStderrServer]?.stderr?.length
                ? mcpStatuses[viewingStderrServer].stderr.join('\n')
                : '(No stderr logged)'}
            </pre>
            <div className="flex justify-between items-center">
              <button
                type="button"
                onClick={async () => {
                  const text = mcpStatuses[viewingStderrServer]?.stderr?.join('\n') || '';
                  const ok = await copyTextToClipboard(text);
                  if (ok) {
                    setCopiedStderr(true);
                    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
                    copyTimerRef.current = setTimeout(() => setCopiedStderr(false), 2000);
                  }
                }}
                className={xsOutlineBtnClass}
              >
                {copiedStderr ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedStderr ? 'Copied' : 'Copy Stderr'}</span>
              </button>
              <button
                type="button"
                onClick={() => setViewingStderrServer(null)}
                className={xsPrimaryBtnClass}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </ModalShell>
  );
};
