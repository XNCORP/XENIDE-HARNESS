// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React, { useState, useEffect, useRef } from 'react';
import { Search, FileCode, ArrowRight } from 'lucide-react';

interface QuickOpenModalProps {
  workspacePath: string;
  isOpen: boolean;
  mode: 'file' | 'search';
  onClose: () => void;
  onOpenFile: (filePath: string) => void;
}

export const QuickOpenModal: React.FC<QuickOpenModalProps> = ({
  workspacePath,
  isOpen,
  mode,
  onClose,
  onOpenFile,
}) => {
  const [query, setQuery] = useState('');
  const [fileList, setFileList] = useState<string[]>([]);
  const [searchResults, setSearchResults] = useState<Array<{ path: string; line: number; text: string }>>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [searching, setSearching] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Load workspace file paths on open for both file picker and safe cross-platform text search
  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      setSearchResults([]);
      setSelectedIndex(0);
      return;
    }

    let cancelled = false;
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 50);

    const fetchFiles = async () => {
      try {
        if (typeof window.xlaude.listWorkspaceFiles === 'function') {
          const indexed = await window.xlaude.listWorkspaceFiles(undefined, 2500);
          if (!cancelled) {
            setFileList(indexed);
          }
          return;
        }
        const files: string[] = [];
        const ignored = new Set(['node_modules', '.git', 'dist', 'dist-electron', 'release', '.next', '.cache', 'build', 'checkpoints', '.venv', 'venv', 'target', '__pycache__']);
        const scan = async (dir: string) => {
          if (cancelled || files.length >= 2500) return;
          const items = await window.xlaude.listDirectory(dir);
          for (const item of items) {
            if (cancelled || files.length >= 2500) return;
            if (ignored.has(item.name)) continue;
            if (item.isDirectory) {
              await scan(item.path);
            } else {
              files.push(item.path);
            }
          }
        };
        await scan(workspacePath);
        if (!cancelled) {
          setFileList(files);
        }
      } catch {}
    };
    fetchFiles();

    return () => {
      cancelled = true;
      clearTimeout(focusTimer);
    };
  }, [isOpen, workspacePath]);

  // Execute safe client-side search across indexed files (no shell interpolation)
  useEffect(() => {
    if (!isOpen || mode !== 'search' || !query.trim()) {
      setSearchResults([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    const binaryExt = /\.(png|jpe?g|gif|webp|ico|bmp|pdf|zip|tar|gz|7z|exe|dll|so|dylib|node|woff2?|ttf|eot|mp[34]|wav|lockb)$/i;

    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const qLower = query.trim().toLowerCase();
        const matches: Array<{ path: string; line: number; text: string }> = [];
        const candidates = fileList.filter((f) => !binaryExt.test(f));

        const BATCH = 8;
        for (let i = 0; i < candidates.length && matches.length < 50 && !cancelled; i += BATCH) {
          const chunk = candidates.slice(i, i + BATCH);
          const contents = await Promise.all(
            chunk.map((filePath) =>
              window.xlaude.readFile(filePath).then(
                (text) => ({ filePath, text }),
                () => ({ filePath, text: '' })
              )
            )
          );
          for (const { filePath, text } of contents) {
            if (cancelled || matches.length >= 50) break;
            if (!text || text.length > 512 * 1024 || text.includes('\0')) continue;
            const lines = text.split('\n');
            for (let ln = 0; ln < lines.length; ln++) {
              if (lines[ln].toLowerCase().includes(qLower)) {
                matches.push({ path: filePath, line: ln + 1, text: lines[ln].trim() });
                if (matches.length >= 50) break;
              }
            }
          }
        }
        if (!cancelled) {
          setSearchResults(matches);
        }
      } catch {
        if (!cancelled) setSearchResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, query, mode, fileList]);

  if (!isOpen) return null;

  const filteredFiles =
    mode === 'file'
      ? fileList
          .filter((p) => {
            const rel = p.replace(workspacePath, '').replace(/^[\\\/]+/, '');
            return rel.toLowerCase().includes(query.toLowerCase());
          })
          .slice(0, 30)
      : [];

  const handleKeyDown = (e: React.KeyboardEvent) => {
    const listLen = mode === 'file' ? filteredFiles.length : searchResults.length;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (listLen === 0) return;
      setSelectedIndex((prev) => (prev + 1) % listLen);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (listLen === 0) return;
      setSelectedIndex((prev) => (prev - 1 + listLen) % listLen);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (mode === 'file' && filteredFiles[selectedIndex]) {
        onOpenFile(filteredFiles[selectedIndex]);
        onClose();
      } else if (mode === 'search' && searchResults[selectedIndex]) {
        onOpenFile(searchResults[selectedIndex].path);
        onClose();
      }
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[15vh] bg-black/55 backdrop-blur-[4px] p-4">
      <div className="bg-elevated border border-divider rounded-[12px] w-full max-w-[560px] shadow-md overflow-hidden flex flex-col">
        {/* Input */}
        <div className="flex items-center gap-3 px-4 h-11 border-b border-divider">
          <Search className="w-4 h-4 text-muted shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder={mode === 'file' ? 'Search files by name...' : 'Search text across workspace...'}
            className="w-full bg-transparent text-[14px] text-primary placeholder-muted focus:outline-none"
          />
          {searching && <span className="text-[11px] text-muted animate-pulse">Searching...</span>}
        </div>

        {/* Results */}
        <div className="max-h-[320px] overflow-y-auto p-1.5 space-y-0.5">
          {mode === 'file' ? (
            filteredFiles.length === 0 ? (
              <div className="p-4 text-center text-[12px] text-muted">No files found</div>
            ) : (
              filteredFiles.map((f, idx) => {
                const isSelected = idx === selectedIndex;
                const rel = f.replace(workspacePath, '').replace(/^[\\\/]+/, '');
                const fileName = rel.split(/\\|\//).pop();
                return (
                  <div
                    key={f}
                    onClick={() => {
                      onOpenFile(f);
                      onClose();
                    }}
                    className={`h-8 flex items-center justify-between px-3 rounded-[6px] cursor-pointer text-[12px] transition-colors ${
                      isSelected ? 'bg-active text-primary font-medium' : 'text-secondary hover:text-primary hover:bg-hover'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <FileCode className="w-3.5 h-3.5 text-muted shrink-0" />
                      <span className="font-medium">{fileName}</span>
                      <span className="text-muted text-[11px] truncate">{rel}</span>
                    </div>
                    {isSelected && <ArrowRight className="w-3 h-3 text-accent shrink-0" />}
                  </div>
                );
              })
            )
          ) : searchResults.length === 0 ? (
            <div className="p-4 text-center text-[12px] text-muted">
              {query.trim() ? (searching ? 'Searching...' : 'No matches found') : 'Type to search workspace...'}
            </div>
          ) : (
            searchResults.map((res, idx) => {
              const isSelected = idx === selectedIndex;
              const rel = res.path.replace(workspacePath, '').replace(/^[\\\/]+/, '');
              return (
                <div
                  key={`${res.path}_${res.line}_${idx}`}
                  onClick={() => {
                    onOpenFile(res.path);
                    onClose();
                  }}
                  className={`flex flex-col gap-0.5 px-3 py-1.5 rounded-[6px] cursor-pointer text-[12px] transition-colors ${
                    isSelected ? 'bg-active text-primary' : 'text-secondary hover:text-primary hover:bg-hover'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] text-muted">
                    <span className="font-mono text-accent truncate">{rel}</span>
                    <span>Line {res.line}</span>
                  </div>
                  <div className="font-mono text-[11px] text-primary truncate bg-app/50 px-2 py-0.5 rounded-[4px]">
                    {res.text}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
