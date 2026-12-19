// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Plus,
  Compass,
  Zap,
  FileCode,
  Image as ImageIcon,
  AtSign,
  File as FileIcon,
  X,
  ChevronDown,
  Check,
  Loader2,
  Clock,
} from 'lucide-react';
import { PermissionMode } from '../../types';
import { PermissionDropdown } from './PermissionDropdown';
import { SendStopButton } from '../common/SendStopButton';
import { useAnimatedPresence } from '../../hooks/useAnimatedPresence';

export interface IdeAttachment {
  id: string;
  name: string;
  type: 'image' | 'text';
  size: number;
  dataUrl?: string;
  textContent?: string;
  mimeType?: string;
}

function extractDroppedFiles(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  if (dt.files && dt.files.length > 0) {
    return Array.from(dt.files);
  }
  if (dt.items && dt.items.length > 0) {
    const out: File[] = [];
    for (let i = 0; i < dt.items.length; i++) {
      const item = dt.items[i];
      if (item.kind === 'file') {
        const file = item.getAsFile();
        if (file) out.push(file);
      }
    }
    return out;
  }
  return [];
}

export interface SlashCommandItem {
  id: string;
  name: string;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}

export interface TaskQueueItem {
  id: string;
  prompt: string;
  planMode?: boolean;
}

interface AgentComposerProps {
  taskInput: string;
  setTaskInput: (val: string) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  handleInputChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
  handleInputKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  attachments: IdeAttachment[];
  onRemoveAttachment: (id: string) => void;
  onAttachFiles: (files: FileList | File[]) => void;
  isRunning: boolean;
  elapsedSecs: number;
  planMode: boolean;
  setPlanMode: (mode: boolean) => void;
  hasPlan: boolean;
  onExecutePlan: () => void;
  onRunTask: () => void;
  onQueueTask: () => void;
  onStopTask: () => void;
  permissionMode: PermissionMode;
  onChangePermissionMode: (mode: PermissionMode) => void;
  displayModelName?: string;
  onOpenSettings?: () => void;
  taskQueue: TaskQueueItem[];
  onRemoveFromQueue: (id: string) => void;
  onClearQueue: () => void;
  onResumeQueue: () => void;
  isQueuePaused: boolean;
  slashQuery: string | null;
  setSlashQuery: (q: string | null) => void;
  slashIdx: number;
  setSlashIdx: React.Dispatch<React.SetStateAction<number>>;
  filteredCommands: SlashCommandItem[];
  onSelectSlashCommand: (cmd: SlashCommandItem) => void;
  mentionQuery: string | null;
  setMentionQuery: (q: string | null) => void;
  mentionFiles: string[];
  mentionIdx: number;
  setMentionIdx: React.Dispatch<React.SetStateAction<number>>;
  onSelectMention: (file: string) => void;
  panelWidth?: number;
}

export const AgentComposer: React.FC<AgentComposerProps> = ({
  taskInput,
  setTaskInput,
  textareaRef,
  handleInputChange,
  handleInputKeyDown,
  attachments,
  onRemoveAttachment,
  onAttachFiles,
  isRunning,
  elapsedSecs,
  planMode,
  setPlanMode,
  hasPlan,
  onExecutePlan,
  onRunTask,
  onStopTask,
  permissionMode,
  onChangePermissionMode,
  taskQueue,
  onRemoveFromQueue,
  onClearQueue,
  onResumeQueue,
  isQueuePaused,
  slashQuery,
  slashIdx,
  filteredCommands,
  onSelectSlashCommand,
  mentionQuery,
  setMentionQuery,
  mentionFiles,
  mentionIdx,
  onSelectMention,
  panelWidth = 420,
}) => {
  const isCompact = panelWidth < 400;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  // Plus menu dropdown state
  const [isPlusMenuOpen, setIsPlusMenuOpen] = useState(false);
  const { shouldRender: shouldRenderPlusMenu, isVisible: isPlusMenuVisible } = useAnimatedPresence(isPlusMenuOpen, 150);
  const plusMenuRef = useRef<HTMLDivElement>(null);

  // Mode dropdown state (Act vs Plan)
  const [isModeMenuOpen, setIsModeMenuOpen] = useState(false);
  const { shouldRender: shouldRenderModeMenu, isVisible: isModeMenuVisible } = useAnimatedPresence(isModeMenuOpen, 150);
  const modeContainerRef = useRef<HTMLDivElement>(null);
  const modeMenuRef = useRef<HTMLDivElement>(null);
  const modeTriggerRef = useRef<HTMLButtonElement>(null);
  const [modeMenuStyle, setModeMenuStyle] = useState<React.CSSProperties>({});

  // Close menus on outside click or Escape
  useEffect(() => {
    if (!isPlusMenuOpen && !isModeMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (plusMenuRef.current && !plusMenuRef.current.contains(e.target as Node)) {
        setIsPlusMenuOpen(false);
      }
      if (modeContainerRef.current && !modeContainerRef.current.contains(e.target as Node)) {
        setIsModeMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsPlusMenuOpen(false);
        setIsModeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isPlusMenuOpen, isModeMenuOpen]);

  // Measure Mode menu position to prevent overflow (collisionPadding 16)
  useEffect(() => {
    if (!isModeMenuOpen || !modeTriggerRef.current) return;
    const triggerRect = modeTriggerRef.current.getBoundingClientRect();
    const menuWidth = 300;
    const padding = 16;
    let leftOffset = 0;

    if (triggerRect.left + menuWidth > window.innerWidth - padding) {
      leftOffset = (window.innerWidth - padding) - (triggerRect.left + menuWidth);
    }
    if (triggerRect.left + leftOffset < padding) {
      leftOffset = padding - triggerRect.left;
    }

    setModeMenuStyle({
      left: `${leftOffset}px`,
      width: '300px',
      minWidth: '260px',
      maxWidth: 'calc(100vw - 32px)',
    });
  }, [isModeMenuOpen]);

  // Token estimate: only above 1k
  const tokenEstimate = useMemo(() => {
    const tokens = Math.ceil(taskInput.length / 4);
    if (tokens >= 1000) {
      return `~${(tokens / 1000).toFixed(1)}k tokens`;
    }
    return null;
  }, [taskInput]);

  return (
    <div
      className="p-3 border-t border-divider bg-sidebar relative select-none"
      onDragEnter={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const files = extractDroppedFiles(e.dataTransfer);
        if (files.length > 0) {
          onAttachFiles(files);
        }
      }}
    >
      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        onChange={(e) => {
          if (e.target.files) onAttachFiles(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={imageInputRef}
        type="file"
        multiple
        accept="image/*,.png,.jpg,.jpeg,.gif,.webp,.svg"
        onChange={(e) => {
          if (e.target.files) onAttachFiles(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Slash command popover (opened above composer) */}
      {slashQuery !== null && filteredCommands.length > 0 && (
        <div
          role="menu"
          aria-label="Slash commands"
          className="absolute bottom-full left-3 right-3 mb-2 bg-elevated border border-divider rounded-[12px] shadow-2xl p-1.5 max-h-56 overflow-y-auto z-40 select-none transition-[opacity,transform] duration-150 ease-smooth"
        >
          <div className="px-2.5 py-1 text-[10px] uppercase tracking-wider text-muted font-semibold">
            Commands matching /{slashQuery}
          </div>
          {filteredCommands.map((cmd, idx) => {
            const CmdIcon = cmd.icon;
            const isSelected = idx === slashIdx;
            return (
              <button
                key={cmd.id}
                role="menuitem"
                type="button"
                onClick={() => onSelectSlashCommand(cmd)}
                className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-[8px] text-left cursor-pointer transition-colors ${
                  isSelected ? 'bg-accent/15 text-accent font-medium' : 'hover:bg-hover text-primary'
                }`}
              >
                <CmdIcon className="w-4 h-4 text-accent shrink-0" />
                <span className="font-mono text-xs shrink-0 font-medium">{cmd.name}</span>
                <span className="text-[11px] text-muted truncate">{cmd.description}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* @file mention popover (opened above composer) */}
      {mentionQuery !== null && mentionFiles.length > 0 && (
        <div
          role="menu"
          aria-label="File mentions"
          className="absolute bottom-full left-3 right-3 mb-2 bg-elevated border border-divider rounded-[12px] shadow-2xl p-1.5 max-h-56 overflow-y-auto z-40 select-none animate-in fade-in zoom-in-95 duration-100"
        >
          <div className="px-2.5 py-1 text-[10px] uppercase tracking-wider text-muted font-semibold">
            Files matching @{mentionQuery}
          </div>
          {mentionFiles.map((file, idx) => {
            const isSelected = idx === mentionIdx;
            return (
              <button
                key={file}
                role="menuitem"
                type="button"
                onClick={() => onSelectMention(file)}
                className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[8px] text-left cursor-pointer text-xs transition-colors ${
                  isSelected ? 'bg-accent/15 text-accent font-medium' : 'hover:bg-hover text-primary'
                }`}
              >
                <FileCode className="w-4 h-4 text-muted shrink-0" />
                <span className="truncate font-mono">{file}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Single Composer Card Container */}
      <div className="bg-elevated border border-divider rounded-[12px] p-3 shadow-xs focus-within:border-accent/40 transition-colors flex flex-col gap-2">
        {/* Task Queue Banner inside card if queued items exist */}
        {taskQueue.length > 0 && (
          <div className="p-2 rounded-[8px] bg-app border border-divider flex flex-col gap-1 select-none">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-semibold text-accent">
                <Clock className="w-3.5 h-3.5" />
                <span>Queued Tasks ({taskQueue.length})</span>
              </span>
              <div className="flex items-center gap-2">
                {isQueuePaused ? (
                  <button
                    type="button"
                    onClick={onResumeQueue}
                    className="px-2 py-0.5 rounded bg-accent hover:bg-accent-hover text-primary text-[10px] font-medium transition-colors cursor-pointer"
                  >
                    Resume
                  </button>
                ) : (
                  <span className="text-[10px] text-muted">Auto-runs next</span>
                )}
                <button
                  type="button"
                  onClick={onClearQueue}
                  className="text-[10px] text-muted hover:text-danger hover:underline cursor-pointer"
                >
                  Clear all
                </button>
              </div>
            </div>
            <div className="flex flex-col gap-1 max-h-24 overflow-y-auto pr-0.5">
              {taskQueue.map((item, index) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 px-2 py-1 rounded-[6px] bg-elevated border border-divider text-xs"
                >
                  <span className="text-muted font-mono text-[10px] shrink-0 font-semibold">
                    #{index + 1}
                  </span>
                  <span className="text-primary truncate flex-1">{item.prompt}</span>
                  {item.planMode && (
                    <span className="px-1 py-0.5 rounded text-[9px] bg-accent-soft text-accent shrink-0 font-medium">
                      plan
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => onRemoveFromQueue(item.id)}
                    className="text-muted hover:text-danger p-0.5 rounded cursor-pointer shrink-0 transition-colors"
                    title="Remove from queue"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Plan Mode Banner inside card */}
        {planMode && (
          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-[8px] bg-accent/10 border border-accent/20 text-xs text-accent select-none shrink-0">
            <div className="flex items-center gap-1.5 font-medium">
              <Compass className="w-4 h-4 shrink-0" />
              <span>Plan mode: read-only tools</span>
            </div>
            {hasPlan && (
              <button
                type="button"
                onClick={onExecutePlan}
                className="px-2 py-0.5 rounded-[6px] bg-accent hover:bg-accent-hover text-primary font-medium text-xs transition-colors cursor-pointer shadow-xs flex items-center gap-1"
                title="Execute this plan"
              >
                <span>Run plan</span>
              </button>
            )}
          </div>
        )}

        {/* Top: Attachment Chips */}
        {attachments.length > 0 && (
          <div className="flex items-center gap-1.5 pb-1 overflow-x-auto border-b border-divider">
            {attachments.map((att) => (
              <div
                key={att.id}
                className="flex items-center gap-1.5 px-2 py-1 rounded-[6px] bg-app border border-divider text-xs text-primary shrink-0"
              >
                {att.dataUrl ? (
                  <img
                    src={att.dataUrl}
                    alt={att.name}
                    className="w-4 h-4 rounded object-cover border border-divider"
                  />
                ) : att.type === 'text' ? (
                  <FileIcon className="w-4 h-4 text-accent shrink-0" />
                ) : (
                  <ImageIcon className="w-4 h-4 text-accent shrink-0" />
                )}
                <span className="truncate max-w-[120px] font-mono">{att.name}</span>
                <button
                  type="button"
                  onClick={() => onRemoveAttachment(att.id)}
                  className="p-0.5 rounded hover:bg-hover text-muted hover:text-danger cursor-pointer ml-0.5"
                  title="Remove attachment"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Middle: Auto-grow Textarea */}
        <textarea
          ref={textareaRef}
          rows={2}
          tabIndex={0}
          value={taskInput}
          onChange={handleInputChange}
          onKeyDown={handleInputKeyDown}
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
              onAttachFiles(files);
            }
          }}
          placeholder="Ask the agent to build, fix or explain. Type @ for files, / for commands."
          className="w-full min-h-[44px] max-h-[176px] overflow-y-auto px-1 py-0.5 bg-transparent text-sm text-primary placeholder-muted focus:outline-none resize-none leading-relaxed"
        />

        {/* Bottom Toolbar: One row, no wrapping */}
        <div className="flex items-center justify-between gap-2 pt-2 flex-nowrap min-w-0 select-none">
          {/* Left Toolbar Controls: [+] [Mode] [Permission] */}
          <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
            {/* [+] Attach / Mention Button (Tab index 0) */}
            <div ref={plusMenuRef} className="relative inline-block shrink-0">
              <button
                type="button"
                tabIndex={0}
                onClick={() => setIsPlusMenuOpen((prev) => !prev)}
                className="w-8 h-8 rounded-[8px] bg-app hover:bg-hover text-secondary hover:text-primary flex items-center justify-center transition-colors cursor-pointer shrink-0 focus:outline-none focus-visible:outline-none focus:ring-0 focus-visible:ring-1 focus-visible:ring-accent/40 focus-visible:ring-offset-0 outline-none"
                title="Add attachment or mention"
                aria-haspopup="menu"
                aria-expanded={isPlusMenuOpen}
              >
                <Plus className="w-4 h-4" />
              </button>

              {/* [+] Menu (opens upwards) */}
              {shouldRenderPlusMenu && (
                <div
                  role="menu"
                  aria-label="Attach options"
                  className={`absolute bottom-full left-0 mb-2 w-48 rounded-[12px] bg-elevated border border-divider shadow-2xl p-1.5 z-50 flex flex-col gap-0.5 select-none origin-bottom-left transition-[opacity,transform] duration-150 ease-smooth ${
                    isPlusMenuVisible
                      ? 'opacity-100 scale-100 translate-y-0 pointer-events-auto'
                      : 'opacity-0 scale-95 translate-y-1 pointer-events-none'
                  }`}
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsPlusMenuOpen(false);
                      fileInputRef.current?.click();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[8px] hover:bg-hover text-left text-xs text-primary transition-colors cursor-pointer focus:outline-none focus-visible:bg-hover"
                  >
                    <FileIcon className="w-4 h-4 text-muted shrink-0" />
                    <span>Attach file</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsPlusMenuOpen(false);
                      if (textareaRef.current) {
                        const val = taskInput + (taskInput.endsWith(' ') || !taskInput ? '@' : ' @');
                        setTaskInput(val);
                        setMentionQuery('');
                        textareaRef.current.focus();
                      }
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[8px] hover:bg-hover text-left text-xs text-primary transition-colors cursor-pointer focus:outline-none focus-visible:bg-hover"
                  >
                    <AtSign className="w-4 h-4 text-muted shrink-0" />
                    <span>Mention file @</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsPlusMenuOpen(false);
                      imageInputRef.current?.click();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[8px] hover:bg-hover text-left text-xs text-primary transition-colors cursor-pointer focus:outline-none focus-visible:bg-hover"
                  >
                    <ImageIcon className="w-4 h-4 text-muted shrink-0" />
                    <span>Add image</span>
                  </button>
                </div>
              )}
            </div>

            {/* Mode Dropdown: Act vs Plan (Tab index 0) */}
            <div ref={modeContainerRef} className="relative inline-block shrink-0">
              <button
                ref={modeTriggerRef}
                type="button"
                tabIndex={0}
                onClick={() => setIsModeMenuOpen((prev) => !prev)}
                className={`h-8 ${isCompact ? 'w-8 px-0 justify-center' : 'px-3'} rounded-[8px] bg-app hover:bg-hover text-secondary hover:text-primary flex items-center gap-2 text-sm font-medium transition-colors cursor-pointer shrink-0 focus:outline-none focus-visible:outline-none focus:ring-0 focus-visible:ring-1 focus-visible:ring-accent/40 focus-visible:ring-offset-0 outline-none`}
                title={`Mode: ${planMode ? 'Plan' : 'Act'}`}
                aria-label="Execution mode"
                aria-haspopup="menu"
                aria-expanded={isModeMenuOpen}
              >
                {planMode ? (
                  <Compass className="w-4 h-4 text-accent shrink-0" />
                ) : (
                  <Zap className="w-4 h-4 text-accent shrink-0" />
                )}
                {!isCompact && <span>{planMode ? 'Plan' : 'Act'}</span>}
                {!isCompact && (
                  <ChevronDown
                    className={`w-4 h-4 text-muted transition-transform duration-150 ease-smooth shrink-0 ${
                      isModeMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                )}
              </button>

              {/* Mode Menu (opens upwards) */}
              {shouldRenderModeMenu && (
                <div
                  ref={modeMenuRef}
                  role="menu"
                  aria-label="Execution mode"
                  style={modeMenuStyle}
                  className={`absolute bottom-full mb-2 rounded-[12px] bg-elevated border border-divider shadow-2xl p-1.5 z-50 flex flex-col gap-1 select-none origin-bottom-left transition-[opacity,transform] duration-150 ease-smooth ${
                    isModeMenuVisible
                      ? 'opacity-100 scale-100 translate-y-0 pointer-events-auto'
                      : 'opacity-0 scale-95 translate-y-1 pointer-events-none'
                  }`}
                >
                  <button
                    type="button"
                    role="menuitem"
                    tabIndex={0}
                    onClick={() => {
                      setPlanMode(false);
                      setIsModeMenuOpen(false);
                    }}
                    className="w-full flex items-start px-3 py-2 gap-3 rounded-[8px] text-left transition-colors cursor-pointer hover:bg-hover focus:bg-hover focus:outline-none focus-visible:bg-hover focus-visible:outline-none"
                  >
                    <div className="w-4 h-4 flex items-center justify-center shrink-0 mt-0.5">
                      <Zap className="w-4 h-4 text-accent shrink-0" />
                    </div>
                    <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                      <div className="text-sm font-medium text-primary">Act</div>
                      <div className="text-xs leading-4 text-muted whitespace-normal break-words">
                        Agent can edit files and run commands
                      </div>
                    </div>
                    <div className="w-4 shrink-0 flex items-center justify-end ml-auto mt-0.5">
                      {!planMode && <Check className="w-4 h-4 text-accent shrink-0" />}
                    </div>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    tabIndex={0}
                    onClick={() => {
                      setPlanMode(true);
                      setIsModeMenuOpen(false);
                    }}
                    className="w-full flex items-start px-3 py-2 gap-3 rounded-[8px] text-left transition-colors cursor-pointer hover:bg-hover focus:bg-hover focus:outline-none focus-visible:bg-hover focus-visible:outline-none"
                  >
                    <div className="w-4 h-4 flex items-center justify-center shrink-0 mt-0.5">
                      <Compass className="w-4 h-4 text-accent shrink-0" />
                    </div>
                    <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                      <div className="text-sm font-medium text-primary">Plan</div>
                      <div className="text-xs leading-4 text-muted whitespace-normal break-words">
                        Read-only research, produces a plan
                      </div>
                    </div>
                    <div className="w-4 shrink-0 flex items-center justify-end ml-auto mt-0.5">
                      {planMode && <Check className="w-4 h-4 text-accent shrink-0" />}
                    </div>
                  </button>
                </div>
              )}
            </div>

            {/* Permission Dropdown (Tab index 0, menu opens upwards) */}
            <PermissionDropdown
              permissionMode={permissionMode}
              onChangeMode={onChangePermissionMode}
              disabled={isRunning}
              collapseLabel={isCompact}
              menuPlacement="top"
            />
          </div>

          {/* Right Toolbar Controls: [Running / Time] [Token estimate] [Send or Stop] */}
          <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
            {/* Running Spinner + Elapsed Time */}
            {isRunning && (
              <span className="h-8 px-2.5 rounded-[8px] bg-accent/15 text-accent text-xs font-medium flex items-center gap-1.5 shrink-0">
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span>{elapsedSecs}s</span>
              </span>
            )}

            {/* Token Estimate: Only above 1k */}
            {tokenEstimate && (
              <span
                className="text-xs text-muted font-mono shrink-0 hidden sm:inline"
                title="Estimated prompt tokens"
              >
                {tokenEstimate}
              </span>
            )}

            {/* Shared Send / Stop 32x32 rounded-[8px] Button */}
            <SendStopButton
              isRunning={isRunning}
              canSend={Boolean(taskInput.trim()) || attachments.length > 0}
              onSend={onRunTask}
              onStop={onStopTask}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
