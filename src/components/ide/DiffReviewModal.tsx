// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React, { useState, useEffect } from 'react';
import { DiffEditor } from '@monaco-editor/react';
import { X, Check, RotateCcw, FileText } from 'lucide-react';
import { FileDiffItem } from '../../types';
import { getLanguageForFile } from '../../lib/monacoConfig';

interface DiffReviewModalProps {
  diffs: FileDiffItem[];
  onClose: () => void;
  onRevertFile: (diff: FileDiffItem) => Promise<void>;
  onRevertAll: () => Promise<void>;
  onAcceptAll: () => void;
}

export const DiffReviewModal: React.FC<DiffReviewModalProps> = ({
  diffs,
  onClose,
  onRevertFile,
  onRevertAll,
  onAcceptAll,
}) => {
  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const [isReverting, setIsReverting] = useState<boolean>(false);
  const clampedIdx = diffs.length > 0 ? Math.min(selectedIdx, diffs.length - 1) : 0;
  const activeDiff = diffs[clampedIdx];

  useEffect(() => {
    if (diffs.length > 0 && selectedIdx >= diffs.length) {
      setSelectedIdx(diffs.length - 1);
    }
  }, [diffs.length, selectedIdx]);

  const handleRevertOne = async (diff: FileDiffItem) => {
    if (isReverting) return;
    setIsReverting(true);
    try {
      await onRevertFile(diff);
    } finally {
      setIsReverting(false);
    }
  };

  const handleRevertEverything = async () => {
    if (isReverting) return;
    setIsReverting(true);
    try {
      await onRevertAll();
    } finally {
      setIsReverting(false);
    }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const [monacoTheme, setMonacoTheme] = useState<'vs' | 'vs-dark'>(() =>
    typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme-base') === 'light'
      ? 'vs'
      : 'vs-dark'
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const obs = new MutationObserver(() => {
      setMonacoTheme(document.documentElement.getAttribute('data-theme-base') === 'light' ? 'vs' : 'vs-dark');
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme-base'] });
    return () => obs.disconnect();
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay backdrop-blur-[4px] p-6">
      <div className="bg-elevated border border-divider rounded-[12px] w-full max-w-6xl h-[85vh] flex flex-col shadow-md overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-divider bg-sidebar">
          <div className="flex items-center gap-2">
            <h2 className="text-[14px] font-semibold text-primary">Review Agent Changes</h2>
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-accent-soft text-accent font-medium">
              {diffs.length} file{diffs.length === 1 ? '' : 's'} modified
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isReverting}
              onClick={handleRevertEverything}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-danger/30 hover:bg-danger/10 text-[12px] font-medium text-danger transition-colors cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Revert All
            </button>
            <button
              onClick={onAcceptAll}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-accent hover:bg-accent-hover text-[12px] font-medium text-primary transition-colors cursor-pointer shadow-sm"
            >
              <Check className="w-3.5 h-3.5" /> Accept All
            </button>
            <button
              onClick={onClose}
              className="p-1.5 hover:bg-hover rounded-[8px] text-muted hover:text-primary ml-2 transition-colors focus-visible:ring-2 focus-visible:ring-accent focus:outline-none cursor-pointer"
              aria-label="Close diff review modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content: Left sidebar with modified files, Right with Monaco Diff Editor */}
        <div className="flex-1 flex overflow-hidden">
          {/* File list */}
          <div className="w-64 border-r border-divider bg-sidebar overflow-y-auto p-2 space-y-1 select-none">
            {diffs.map((diff, idx) => {
              const isSelected = idx === selectedIdx;
              return (
                <div
                  key={diff.path}
                  onClick={() => setSelectedIdx(idx)}
                  className={`group flex items-center justify-between p-2 rounded-[6px] cursor-pointer text-[12px] transition-colors ${
                    isSelected
                      ? 'bg-active text-primary font-medium border-l-2 border-accent'
                      : 'text-secondary hover:text-primary hover:bg-hover'
                  }`}
                >
                  <div className="flex items-center gap-2 truncate">
                    <FileText className="w-3.5 h-3.5 shrink-0 text-muted" />
                    <span className="truncate">{diff.path}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 text-[11px]">
                    <span className="text-success font-mono">+{diff.additions}</span>
                    <span className="text-danger font-mono">-{diff.deletions}</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Diff editor */}
          <div className="flex-1 flex flex-col bg-main">
            {activeDiff ? (
              <>
                <div className="flex items-center justify-between px-4 py-2 border-b border-divider bg-app text-[12px]">
                  <span className="font-mono text-primary">{activeDiff.path}</span>
                  <button
                    type="button"
                    disabled={isReverting}
                    onClick={() => handleRevertOne(activeDiff)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-danger/30 hover:bg-danger/10 text-danger text-[12px] font-medium transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="w-3 h-3" /> Revert File
                  </button>
                </div>
                <div className="flex-1 overflow-hidden">
                  <DiffEditor
                    original={activeDiff.before}
                    modified={activeDiff.after}
                    language={getLanguageForFile(activeDiff.path)}
                    theme={monacoTheme}
                    options={{
                      readOnly: true,
                      renderSideBySide: true,
                      minimap: { enabled: false },
                      fontSize: 13,
                      fontFamily: '"JetBrains Mono", Consolas, Monaco, monospace',
                      scrollBeyondLastLine: false,
                    }}
                  />
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-muted text-[13px] italic">
                No diff selected
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
