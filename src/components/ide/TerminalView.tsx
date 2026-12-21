// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React, { useState, useEffect, useRef } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { Plus, X, Terminal as TerminalIcon, RotateCcw } from 'lucide-react';
import { copyTextToClipboard } from '../../lib/clipboard';

interface TerminalTab {
  id: string;
  title: string;
}

interface TerminalViewProps {
  workspacePath: string;
  workspaceGeneration?: number;
  isPanelVisible?: boolean;
}

export function buildTerminalCreatePayload(id: string, cols: number, rows: number) {
  return { id, cols, rows };
}

function readXtermThemeFromCss() {
  if (typeof document === 'undefined') {
    return {
      background: '#101010',
      foreground: '#ececec',
      cursor: '#d97757',
      selectionBackground: 'rgba(217, 119, 87, 0.3)',
    };
  }
  const styles = getComputedStyle(document.documentElement);
  const bg = styles.getPropertyValue('--bg-terminal').trim() || '#101010';
  const fg = styles.getPropertyValue('--text-primary').trim() || '#ececec';
  const accent = styles.getPropertyValue('--accent').trim() || '#d97757';
  const accentSoft = styles.getPropertyValue('--accent-soft').trim() || 'rgba(217, 119, 87, 0.3)';
  return {
    background: bg,
    foreground: fg,
    cursor: accent,
    selectionBackground: accentSoft,
  };
}

export function buildTerminalWritePayload(id: string, data: string) {
  return { id, data };
}

export function buildTerminalResizePayload(id: string, cols: number, rows: number) {
  return { id, cols, rows };
}

export function buildTerminalKillPayload(id: string) {
  return { id };
}

export function buildTerminalAckPayload(id: string, bytes: number) {
  return { id, bytes };
}

function cleanIpcError(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : 'Failed to start terminal';
  return raw
    .replace(/^Error invoking remote method '[^']+':\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .trim() || 'Failed to start terminal';
}

interface TerminalTabInstanceProps {
  id: string;
  workspacePath: string;
  isActive: boolean;
  isPanelVisible: boolean;
  onFallbackDetected: (fallback: boolean) => void;
}

const TerminalTabInstance: React.FC<TerminalTabInstanceProps> = React.memo(
  ({ id, workspacePath, isActive, isPanelVisible, onFallbackDetected }) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const termRef = useRef<{ term: XTerm; fit: FitAddon } | null>(null);
    const [statusError, setStatusError] = useState<string | null>(null);
    const [exitedCode, setExitedCode] = useState<number | null>(null);
    const isDeadRef = useRef<boolean>(false);
    const restartingRef = useRef<boolean>(false);
    const isActiveRef = useRef<boolean>(isActive);
    const isPanelVisibleRef = useRef<boolean>(isPanelVisible);
    const restartFnRef = useRef<(() => Promise<void>) | null>(null);

    useEffect(() => {
      isActiveRef.current = isActive;
      isPanelVisibleRef.current = isPanelVisible;
    }, [isActive, isPanelVisible]);

    // Mount once per (id, workspacePath, workspaceGeneration); keep running and consuming/acking even when display:none
    useEffect(() => {
      if (!containerRef.current) return;
      let mounted = true;
      let rafResizeId: number | null = null;

      containerRef.current.innerHTML = '';

      const term = new XTerm({
        cursorBlink: true,
        scrollback: 2000,
        fontFamily: '"JetBrains Mono", Consolas, Monaco, monospace',
        fontSize: 13,
        theme: readXtermThemeFromCss(),
      });

      const themeObserver = new MutationObserver(() => {
        if (mounted) {
          term.options.theme = readXtermThemeFromCss();
        }
      });
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme', 'data-theme-base'],
      });

      const fitAddon = new FitAddon();
      term.loadAddon(fitAddon);
      term.open(containerRef.current);
      try { fitAddon.fit(); } catch {}

      term.attachCustomKeyEventHandler((ev) => {
        if (ev.type !== 'keydown') return true;
        const mod = ev.ctrlKey || ev.metaKey;
        if (mod && ev.key.toLowerCase() === 'c' && term.hasSelection()) {
          void copyTextToClipboard(term.getSelection());
          return false;
        }
        if (mod && ev.key.toLowerCase() === 'v') {
          void navigator.clipboard?.readText?.().then((txt) => {
            if (txt) {
              void window.xlaude?.terminalWrite?.(buildTerminalWritePayload(id, txt));
            }
          }).catch(() => {});
          return false;
        }
        return true;
      });

      termRef.current = { term, fit: fitAddon };

      const focusIfVisible = () => {
        if (mounted && isActiveRef.current && isPanelVisibleRef.current) {
          try { term.focus(); } catch {}
        }
      };

      const spawnTerminal = async () => {
        if (!mounted || restartingRef.current) return;
        restartingRef.current = true;
        isDeadRef.current = false;
        setStatusError(null);
        setExitedCode(null);

        try {
          fitAddon.fit();
        } catch {}

        try {
          const createPromise = window.xlaude?.terminalCreate?.(
            buildTerminalCreatePayload(id, term.cols, term.rows)
          );
          const res = await createPromise;
          if (!mounted) return;

          if (res === false || (typeof res === 'object' && res !== null && 'success' in res && !res.success)) {
            const msg = cleanIpcError((res as { error?: string } | undefined)?.error || 'Terminal creation returned failure.');
            isDeadRef.current = true;
            setStatusError(msg);
            term.writeln(`\r\n\x1b[31mError: ${msg}\x1b[0m`);
          } else {
            onFallbackDetected(Boolean(res && typeof res === 'object' && 'isFallback' in res && res.isFallback));
            focusIfVisible();
          }
        } catch (err) {
          if (!mounted) return;
          const msg = cleanIpcError(err);
          isDeadRef.current = true;
          setStatusError(msg);
          term.writeln(`\r\n\x1b[31mError: ${msg}\x1b[0m`);
        } finally {
          restartingRef.current = false;
        }
      };

      restartFnRef.current = spawnTerminal;
      void spawnTerminal();

      const onDataDisp = term.onData((data) => {
        if (isDeadRef.current) {
          void spawnTerminal();
          return;
        }
        Promise.resolve(window.xlaude?.terminalWrite?.(buildTerminalWritePayload(id, data)))
          .then((ok) => {
            if (!mounted) return;
            if (ok === false && !isDeadRef.current) {
              isDeadRef.current = true;
              const msg = 'Terminal process disconnected (write failed).';
              setStatusError(msg);
              term.writeln(`\r\n\x1b[31m${msg} Press any key or click Restart terminal.\x1b[0m`);
            }
          })
          .catch((err) => {
            if (!mounted || isDeadRef.current) return;
            isDeadRef.current = true;
            const msg = cleanIpcError(err);
            setStatusError(msg);
            term.writeln(`\r\n\x1b[31mError: ${msg}\x1b[0m`);
          });
      });

      const unsubData = window.xlaude?.onTerminalData?.(id, (chunk) => {
        if (!mounted) return;
        term.write(chunk, () => {
          window.xlaude?.terminalAck?.(buildTerminalAckPayload(id, chunk.length));
        });
      });

      const unsubExit = window.xlaude?.onTerminalExit?.(id, (code) => {
        if (!mounted) return;
        const exitCode = typeof code === 'number' ? code : 0;
        isDeadRef.current = true;
        setStatusError(null);
        setExitedCode(exitCode);
        term.writeln(`\r\n[process exited with code ${exitCode}] Press any key or click Restart`);
      });

      const handleResize = () => {
        if (!containerRef.current || !isActiveRef.current || !isPanelVisibleRef.current) return;
        if (rafResizeId !== null) cancelAnimationFrame(rafResizeId);
        rafResizeId = requestAnimationFrame(() => {
          rafResizeId = null;
          if (!mounted) return;
          try {
            fitAddon.fit();
            window.xlaude?.terminalResize?.(
              buildTerminalResizePayload(id, term.cols, term.rows)
            );
          } catch {}
        });
      };

      window.addEventListener('resize', handleResize);
      const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => handleResize()) : null;
      if (resizeObserver && containerRef.current) {
        resizeObserver.observe(containerRef.current);
      }

      return () => {
        mounted = false;
        restartFnRef.current = null;
        if (rafResizeId !== null) cancelAnimationFrame(rafResizeId);
        onDataDisp.dispose();
        unsubData?.();
        unsubExit?.();
        window.removeEventListener('resize', handleResize);
        resizeObserver?.disconnect();
        themeObserver.disconnect();
        term.dispose();
        termRef.current = null;
      };
    }, [id, workspacePath, onFallbackDetected]);

    // Refit and focus when this tab becomes active or terminal panel becomes visible
    useEffect(() => {
      if (!isActive || !isPanelVisible || !termRef.current) return;
      const raf = requestAnimationFrame(() => {
        const inst = termRef.current;
        if (!inst) return;
        try {
          inst.fit.fit();
          window.xlaude?.terminalResize?.(
            buildTerminalResizePayload(id, inst.term.cols, inst.term.rows)
          );
          inst.term.focus();
        } catch {}
      });
      return () => cancelAnimationFrame(raf);
    }, [isActive, isPanelVisible, id]);

    const showBanner = isActive && (statusError !== null || exitedCode !== null);

    return (
      <div
        data-terminal-tab-id={id}
        onMouseDown={() => {
          try { termRef.current?.term.focus(); } catch {}
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          const inst = termRef.current;
          if (!inst) return;
          if (inst.term.hasSelection()) {
            void copyTextToClipboard(inst.term.getSelection());
            inst.term.clearSelection();
          } else {
            void navigator.clipboard?.readText?.().then((txt) => {
              if (txt) {
                void window.xlaude?.terminalWrite?.(buildTerminalWritePayload(id, txt));
              }
            }).catch(() => {});
          }
          inst.term.focus();
        }}
        style={{
          display: isActive ? 'block' : 'none',
          position: 'relative',
          width: '100%',
          height: '100%',
        }}
      >
        <div
          ref={containerRef}
          style={{
            width: '100%',
            height: '100%',
            padding: '8px',
          }}
        />
        {showBanner && (
          <div
            data-testid="terminal-status-banner"
            className="absolute bottom-3 left-3 right-3 z-10 flex items-center justify-between gap-3 px-3 py-2 rounded-[6px] bg-sidebar/95 border border-divider text-[12px] shadow-md"
          >
            <span className={statusError !== null ? 'text-rose-400 truncate' : 'text-amber-300 truncate'}>
              {statusError !== null
                ? statusError
                : `[process exited with code ${exitedCode}] Press any key or click Restart`}
            </span>
            <button
              type="button"
              onClick={() => void restartFnRef.current?.()}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-[5px] bg-accent hover:bg-accent-hover text-primary text-[11px] font-medium shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Restart terminal</span>
            </button>
          </div>
        )}
      </div>
    );
  }
);

export const TerminalView: React.FC<TerminalViewProps> = ({
  workspacePath,
  workspaceGeneration = 0,
  isPanelVisible = true,
}) => {
  const [tabs, setTabs] = useState<TerminalTab[]>([
    { id: 'term_1', title: 'Terminal 1' },
  ]);
  const [activeTabId, setActiveTabId] = useState<string>('term_1');
  const [isFallback, setIsFallback] = useState<boolean>(false);
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [editingTitleVal, setEditingTitleVal] = useState<string>('');
  const tabCounterRef = useRef(1);

  const handleFallbackDetected = React.useCallback((fallback: boolean) => {
    setIsFallback(fallback);
  }, []);

  const addTab = () => {
    tabCounterRef.current += 1;
    const nextNum = tabCounterRef.current;
    const nextId = `term_${Date.now()}_${nextNum}`;
    const newTab = { id: nextId, title: `Terminal ${nextNum}` };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(nextId);
  };

  const closeTab = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    window.xlaude?.terminalKill?.(buildTerminalKillPayload(id));
    const remaining = tabs.filter((t) => t.id !== id);
    if (remaining.length === 0) {
      tabCounterRef.current += 1;
      const fallbackId = `term_${Date.now()}_${tabCounterRef.current}`;
      setTabs([{ id: fallbackId, title: 'Terminal 1' }]);
      setActiveTabId(fallbackId);
    } else {
      setTabs(remaining);
      if (activeTabId === id) {
        setActiveTabId(remaining[remaining.length - 1].id);
      }
    }
  };

  return (
    <div className="h-full flex flex-col bg-app border-t border-divider text-[13px]">
      {/* Terminal Tab Bar */}
      <div className="flex items-center justify-between bg-sidebar border-b border-divider px-2">
        <div className="flex items-center gap-1 overflow-x-auto py-1">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            return (
              <div
                key={tab.id}
                onClick={() => setActiveTabId(tab.id)}
                onDoubleClick={() => {
                  setEditingTitleId(tab.id);
                  setEditingTitleVal(tab.title);
                }}
                className={`group flex items-center gap-2 px-3 py-1.5 rounded-[6px] cursor-pointer transition-colors text-[12px] ${
                  isActive
                    ? 'bg-app text-primary font-medium border border-divider border-b-transparent'
                    : 'text-secondary hover:text-primary hover:bg-hover'
                }`}
              >
                <TerminalIcon className="w-3.5 h-3.5" />
                {editingTitleId === tab.id ? (
                  <input
                    type="text"
                    value={editingTitleVal}
                    autoFocus
                    onChange={(e) => setEditingTitleVal(e.target.value)}
                    onBlur={() => {
                      setTabs(
                        tabs.map((t) =>
                          t.id === tab.id ? { ...t, title: editingTitleVal || t.title } : t
                        )
                      );
                      setEditingTitleId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        setTabs(
                          tabs.map((t) =>
                            t.id === tab.id ? { ...t, title: editingTitleVal || t.title } : t
                          )
                        );
                        setEditingTitleId(null);
                      }
                      if (e.key === 'Escape') setEditingTitleId(null);
                    }}
                    className="bg-transparent border-b border-accent text-primary focus:outline-none w-20 text-[12px]"
                  />
                ) : (
                  <span className="truncate max-w-[120px]">{tab.title}</span>
                )}
                {tabs.length > 1 && (
                  <button
                    onClick={(e) => closeTab(e, tab.id)}
                    className="p-0.5 rounded-[4px] opacity-0 group-hover:opacity-100 hover:bg-hover transition-opacity"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
          <button
            title="New Terminal Tab"
            onClick={addTab}
            className="p-1 text-muted hover:text-primary hover:bg-hover rounded-[6px] transition-colors ml-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
        {isFallback && (
          <span className="text-[11px] text-warning/80 bg-warning/10 px-1.5 py-0.5 rounded border border-warning/20">
            Basic terminal (native module unavailable)
          </span>
        )}
      </div>

      {/* Persistent Per-Tab Terminal Containers */}
      <div className="flex-1 overflow-hidden bg-[var(--bg-terminal)] relative">
        {tabs.map((tab) => (
          <TerminalTabInstance
            key={`${workspacePath}::${workspaceGeneration}::${tab.id}`}
            id={tab.id}
            workspacePath={workspacePath}
            isActive={tab.id === activeTabId}
            isPanelVisible={isPanelVisible}
            onFallbackDetected={handleFallbackDetected}
          />
        ))}
      </div>
    </div>
  );
};
