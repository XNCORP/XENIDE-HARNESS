// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React, { useEffect, useRef, useState } from 'react';
import { Download, RefreshCw, AlertCircle, CheckCircle2, X, ExternalLink } from 'lucide-react';
import { UpdateState } from '../../types';
import { useAnimatedPresence } from '../../hooks/useAnimatedPresence';

interface UpdateModalProps {
  state: UpdateState;
  isOpen: boolean;
  onClose: () => void;
  onCancelVersion: (version: string) => void;
  onDownload: () => void;
  onCancelDownload: () => void;
  onInstall: () => void;
  onRetry: () => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 100 || idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}

function renderSafeReleaseNotes(notes: string | null): React.ReactNode {
  if (!notes) {
    return <p className="text-[12.5px] text-muted italic">No release notes provided.</p>;
  }
  const blocks = notes.split(/```([\s\S]*?)```/g);
  return (
    <div className="space-y-2 text-[12.5px] text-secondary leading-relaxed">
      {blocks.map((block, idx) => {
        if (idx % 2 === 1) {
          const codeText = block.replace(/^[a-z0-9_-]*\n/i, '').trim();
          return (
            <pre
              key={idx}
              className="p-2.5 rounded-[8px] bg-[var(--bg-code)] border border-divider font-mono text-[11.5px] text-primary overflow-x-auto whitespace-pre-wrap break-words"
            >
              {codeText}
            </pre>
          );
        }
        return block
          .split(/\r?\n/)
          .filter((line) => line.trim().length > 0)
          .map((line, lineIdx) => {
            const trimmed = line.trim();
            if (trimmed.startsWith('### ') || trimmed.startsWith('## ') || trimmed.startsWith('# ')) {
              return (
                <h4 key={`${idx}-${lineIdx}`} className="text-[13px] font-semibold text-primary pt-1">
                  {trimmed.replace(/^#{1,3}\s+/, '')}
                </h4>
              );
            }
            if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
              return (
                <div key={`${idx}-${lineIdx}`} className="flex items-start gap-2 pl-1">
                  <span className="text-accent select-none">&bull;</span>
                  <span className="flex-1 break-words">{trimmed.slice(2)}</span>
                </div>
              );
            }
            return (
              <p key={`${idx}-${lineIdx}`} className="break-words">
                {trimmed}
              </p>
            );
          });
      })}
    </div>
  );
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  state,
  isOpen,
  onClose,
  onCancelVersion,
  onDownload,
  onCancelDownload,
  onInstall,
  onRetry,
}) => {
  const modalRef = useRef<HTMLDivElement>(null);
  const [confirmActiveWork, setConfirmActiveWork] = useState(false);
  const { shouldRender, isVisible } = useAnimatedPresence(isOpen, 240);

  useEffect(() => {
    if (!isOpen) {
      setConfirmActiveWork(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (confirmActiveWork) {
          setConfirmActiveWork(false);
          return;
        }
        if (state.status === 'downloading') {
          onCancelDownload();
          return;
        }
        if (state.status === 'available' && state.availableVersion) {
          onCancelVersion(state.availableVersion);
        } else {
          onClose();
        }
        return;
      }

      if (e.key === 'Tab' && modalRef.current) {
        const focusable = Array.from(
          modalRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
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
  }, [isOpen, confirmActiveWork, state.status, state.availableVersion, onCancelDownload, onCancelVersion, onClose]);

  if (!shouldRender) return null;

  const primaryBtnClass =
    'h-[34px] px-4 rounded-[8px] bg-accent hover:bg-accent-hover active:scale-[0.98] text-[var(--on-accent)] text-[13px] font-medium inline-flex items-center justify-center gap-1.5 transition-[background-color,transform] duration-[120ms] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus disabled:opacity-50';
  const secondaryBtnClass =
    'h-[34px] px-3.5 rounded-[8px] bg-transparent border border-border-strong hover:bg-hover active:scale-[0.98] text-primary text-[13px] font-medium inline-flex items-center justify-center gap-1.5 transition-[background-color,transform] duration-[120ms] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus';

  const percent = Math.round(state.progress?.percent || 0);

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
      <div
        aria-hidden="true"
        className={`fixed inset-0 bg-overlay backdrop-blur-[2px] transition-opacity duration-[240ms] ease-[var(--ease-smooth)] ${
          isVisible ? 'opacity-100' : 'opacity-0'
        }`}
        onClick={() => {
          if (state.status === 'downloading') return;
          if (state.status === 'available' && state.availableVersion) {
            onCancelVersion(state.availableVersion);
          } else {
            onClose();
          }
        }}
      />
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="update-modal-title"
        className={`relative z-10 w-full max-w-[480px] rounded-[14px] bg-elevated border border-border-strong shadow-modal p-5 space-y-4 text-primary transition-[opacity,transform] duration-[240ms] ease-[var(--ease-smooth)] ${
          isVisible ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 translate-y-2 scale-[0.985]'
        }`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="update-modal-title" className="text-[16px] font-semibold text-primary leading-tight">
              {state.status === 'downloaded'
                ? 'Update ready to install'
                : state.status === 'error'
                  ? 'Update failed'
                  : 'Update available'}
            </h2>
            <p className="text-[12.5px] text-secondary mt-1 font-mono">
              Current: v{state.currentVersion}
              {state.availableVersion ? ` → New: v${state.availableVersion}` : ''}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close update dialog"
            onClick={() => {
              if (state.status === 'downloading') {
                onCancelDownload();
              } else if (state.status === 'available' && state.availableVersion) {
                onCancelVersion(state.availableVersion);
              } else {
                onClose();
              }
            }}
            className="p-1.5 rounded-[8px] text-muted hover:text-primary hover:bg-hover transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Portable Notice */}
        {state.isPortable && state.status === 'available' && (
          <div className="p-3 rounded-[8px] bg-accent-soft border border-accent text-[12.5px] text-primary leading-relaxed">
            Portable builds cannot self-update automatically. Clicking <strong>Download</strong> opens the GitHub Releases page in your browser so you can replace the executable manually.
          </div>
        )}

        {/* Release Notes */}
        {(state.status === 'available' || state.status === 'downloading' || state.status === 'downloaded') && (
          <div className="max-h-56 overflow-y-auto xenide-settings-scrollbar rounded-[10px] border border-divider bg-sidebar p-3">
            {renderSafeReleaseNotes(state.releaseNotes)}
          </div>
        )}

        {/* Progress Bar */}
        {state.status === 'downloading' && state.progress && (
          <div className="space-y-2" aria-live="polite">
            <div className="flex items-center justify-between text-[12px] text-secondary font-mono">
              <span>{percent}%</span>
              <span>
                {formatBytes(state.progress.transferred)} / {formatBytes(state.progress.total)} (
                {formatBytes(state.progress.bytesPerSecond)}/s)
              </span>
            </div>
            <div
              role="progressbar"
              aria-valuenow={percent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Update download progress"
              className="w-full h-2 rounded-full bg-accent-soft overflow-hidden"
            >
              <div
                className="h-full bg-accent transition-all duration-150"
                style={{ width: `${percent}%` }}
              />
            </div>
          </div>
        )}

        {/* Downloaded Banner */}
        {state.status === 'downloaded' && !confirmActiveWork && (
          <div className="flex items-center gap-2 p-3 rounded-[8px] bg-success-soft text-success text-[12.5px]">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Update downloaded and verified. Restart to apply.</span>
          </div>
        )}

        {/* Active Work Confirmation */}
        {confirmActiveWork && (
          <div className="p-3 rounded-[8px] bg-danger-soft text-danger text-[12.5px] space-y-1">
            <div className="font-semibold">Active session detected</div>
            <p className="text-primary">
              An agent task, chat stream, or terminal process is currently running. Restarting now will stop it. Continue?
            </p>
          </div>
        )}

        {/* Error */}
        {state.status === 'error' && state.error && (
          <div className="flex items-start gap-2 p-3 rounded-[8px] bg-danger-soft text-danger text-[12.5px]">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="break-words">{state.error}</span>
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-2 pt-1">
          {state.status === 'available' && (
            <>
              <button
                type="button"
                className={secondaryBtnClass}
                onClick={() => {
                  if (state.availableVersion) onCancelVersion(state.availableVersion);
                  else onClose();
                }}
              >
                Cancel
              </button>
              <button type="button" autoFocus className={primaryBtnClass} onClick={onDownload}>
                {state.isPortable ? (
                  <>
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Download</span>
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5" />
                    <span>Download</span>
                  </>
                )}
              </button>
            </>
          )}

          {state.status === 'downloading' && (
            <button type="button" className={secondaryBtnClass} onClick={onCancelDownload}>
              Cancel
            </button>
          )}

          {state.status === 'downloaded' && !confirmActiveWork && (
            <>
              <button type="button" className={secondaryBtnClass} onClick={onClose}>
                Later
              </button>
              <button
                type="button"
                autoFocus
                className={primaryBtnClass}
                onClick={() => {
                  if (state.activeWorkRunning) {
                    setConfirmActiveWork(true);
                  } else {
                    onInstall();
                  }
                }}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Restart and install</span>
              </button>
            </>
          )}

          {state.status === 'downloaded' && confirmActiveWork && (
            <>
              <button
                type="button"
                className={secondaryBtnClass}
                onClick={() => setConfirmActiveWork(false)}
              >
                Back
              </button>
              <button type="button" autoFocus className={primaryBtnClass} onClick={onInstall}>
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Restart and install</span>
              </button>
            </>
          )}

          {state.status === 'error' && (
            <>
              <button type="button" className={secondaryBtnClass} onClick={onClose}>
                Cancel
              </button>
              <button type="button" autoFocus className={primaryBtnClass} onClick={onRetry}>
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
