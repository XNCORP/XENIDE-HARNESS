// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Folder,
  FolderOpen,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { IdeProjectSummary, StoragePathsInfo } from '../../../types';
import {
  Button,
  Card,
  InfoBox,
  Pill,
  Row,
  Section,
  TextInput,
} from '../SettingsPrimitives';

interface StorageTabProps {
  storagePaths: StoragePathsInfo | null;
  ideProjectsList: IdeProjectSummary[];
  storageLoading: boolean;
  storageStatusMsg: { type: 'success' | 'error'; text: string } | null;
  copiedStorageKey: string | null;
  onCopyPath: (key: string, value: string) => void;
  onBrowseStoragePath: (target: 'chat' | 'ide') => void;
  onRequestRestoreDefault: (target: 'chat' | 'ide') => void;
  onRefreshStorage: () => void;
  onClearProjectHistory: (workspacePath: string, projName: string) => void;
}

export const StorageTab: React.FC<StorageTabProps> = ({
  storagePaths,
  ideProjectsList,
  storageLoading,
  storageStatusMsg,
  copiedStorageKey,
  onCopyPath,
  onBrowseStoragePath,
  onRequestRestoreDefault,
  onRefreshStorage,
  onClearProjectHistory,
}) => {
  return (
    <div className="space-y-6">
      <Section
        title="Local Storage Paths"
        description="Configure where conversation threads and IDE project histories are persisted on disk."
      />

      {storageStatusMsg && (
        <InfoBox
          tone={storageStatusMsg.type === 'success' ? 'success' : 'danger'}
          icon={
            storageStatusMsg.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <AlertCircle className="w-4 h-4" />
            )
          }
        >
          {storageStatusMsg.text}
        </InfoBox>
      )}

      {/* Storage Paths Cards */}
      <div className="space-y-3">
        {/* Chat History Path */}
        <Card className="space-y-3">
          <Row>
            <div className="min-w-0">
              <h4 className="text-[14px] font-semibold text-primary">Chat History Location</h4>
              <p className="text-[12px] text-muted">
                Stores standalone Chat Mode conversation threads (JSON)
              </p>
            </div>
            <Pill className="shrink-0">{storagePaths?.chatThreadsCount ?? 0} threads</Pill>
          </Row>

          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0">
              <TextInput
                readOnly
                mono
                aria-label="Chat History Location"
                value={storagePaths?.chatHistoryPath || 'Loading...'}
                title={storagePaths?.chatHistoryPath || ''}
                trailingAction={
                  storagePaths?.chatHistoryPath ? (
                    <Button
                      variant="icon"
                      className="w-7 h-7"
                      onClick={() => onCopyPath('chat', storagePaths.chatHistoryPath)}
                      title="Copy path"
                      aria-label="Copy chat history path"
                    >
                      {copiedStorageKey === 'chat' ? (
                        <Check className="w-3.5 h-3.5 text-success" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </Button>
                  ) : null
                }
              />
            </div>
            <Button
              variant="secondary"
              onClick={() => onBrowseStoragePath('chat')}
              disabled={storageLoading}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Browse...</span>
            </Button>
          </div>

          <Row>
            <span
              className="text-[12px] text-muted truncate font-mono"
              title={storagePaths?.defaultChatHistoryPath || ''}
            >
              Default: {storagePaths?.defaultChatHistoryPath || '...'}
            </span>
            {storagePaths?.chatHistoryPath !== storagePaths?.defaultChatHistoryPath && (
              <button
                type="button"
                onClick={() => onRequestRestoreDefault('chat')}
                disabled={storageLoading}
                className="text-[12px] text-accent hover:underline flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Restore Default</span>
              </button>
            )}
          </Row>
        </Card>

        {/* IDE Project History Path */}
        <Card className="space-y-3">
          <Row>
            <div className="min-w-0">
              <h4 className="text-[14px] font-semibold text-primary">IDE Project History Location</h4>
              <p className="text-[12px] text-muted">
                Stores per-workspace agent timelines, todos, and context snapshots
              </p>
            </div>
            <Pill className="shrink-0">{storagePaths?.ideProjectsCount ?? 0} projects</Pill>
          </Row>

          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0">
              <TextInput
                readOnly
                mono
                aria-label="IDE Project History Location"
                value={storagePaths?.ideHistoryPath || 'Loading...'}
                title={storagePaths?.ideHistoryPath || ''}
                trailingAction={
                  storagePaths?.ideHistoryPath ? (
                    <Button
                      variant="icon"
                      className="w-7 h-7"
                      onClick={() => onCopyPath('ide', storagePaths.ideHistoryPath)}
                      title="Copy path"
                      aria-label="Copy IDE history path"
                    >
                      {copiedStorageKey === 'ide' ? (
                        <Check className="w-3.5 h-3.5 text-success" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </Button>
                  ) : null
                }
              />
            </div>
            <Button
              variant="secondary"
              onClick={() => onBrowseStoragePath('ide')}
              disabled={storageLoading}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Browse...</span>
            </Button>
          </div>

          <Row>
            <span
              className="text-[12px] text-muted truncate font-mono"
              title={storagePaths?.defaultIdeHistoryPath || ''}
            >
              Default: {storagePaths?.defaultIdeHistoryPath || '...'}
            </span>
            {storagePaths?.ideHistoryPath !== storagePaths?.defaultIdeHistoryPath && (
              <button
                type="button"
                onClick={() => onRequestRestoreDefault('ide')}
                disabled={storageLoading}
                className="text-[12px] text-accent hover:underline flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Restore Default</span>
              </button>
            )}
          </Row>
        </Card>
      </div>

      {/* Recognized Project Folders */}
      <Card className="space-y-3">
        <Row>
          <div className="min-w-0">
            <h4 className="text-[14px] font-semibold text-primary">Recognized Project Folders</h4>
            <p className="text-[12px] text-muted">
              IDE mode isolates histories per project and restores context when reopened.
            </p>
          </div>
          <Button
            variant="icon"
            onClick={onRefreshStorage}
            title="Refresh project list"
            aria-label="Refresh project list"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${storageLoading ? 'animate-spin' : ''}`} />
          </Button>
        </Row>

        <div className="max-h-56 overflow-y-auto xenide-settings-scrollbar space-y-2 pr-1">
          {ideProjectsList.length === 0 ? (
            <div className="p-5 text-center text-[13px] text-muted rounded-[8px] bg-app border border-border-strong">
              No project histories indexed yet.
            </div>
          ) : (
            ideProjectsList.map((p) => (
              <div
                key={p.projectId}
                className="p-3 rounded-[8px] bg-app border border-border-strong flex items-center justify-between gap-3 hover:bg-hover transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Folder className="w-3.5 h-3.5 text-secondary shrink-0" />
                    <span className="text-[13px] font-semibold text-primary truncate">
                      {p.projectName}
                    </span>
                    <span className="text-[11px] text-muted font-mono shrink-0">
                      {p.taskCount || 0} tasks &bull; {p.todoCount || 0} todos
                    </span>
                  </div>
                  <div className="text-[12px] font-mono text-secondary truncate mt-0.5 pl-5" title={p.projectPath}>
                    {p.projectPath}
                  </div>
                  <div className="text-[11px] text-muted mt-0.5 pl-5">
                    Last active: {new Date(p.updatedAt).toLocaleString()}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  className="h-7 px-2.5 text-[12px] text-muted hover:text-danger hover:bg-danger-soft shrink-0"
                  onClick={() => onClearProjectHistory(p.projectPath, p.projectName)}
                  title="Clear history for this project"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Clear</span>
                </Button>
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
};
