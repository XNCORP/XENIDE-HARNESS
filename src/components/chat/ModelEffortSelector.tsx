// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown, ChevronRight, Check, Brain, ArrowLeft, Settings as SettingsIcon } from 'lucide-react';
import { AppConfig, EffortMode } from '../../types';

interface ModelEffortSelectorProps {
  config: AppConfig | null;
  selectedModel: string;
  onSelectModel: (model: string) => void;
  effortMode: EffortMode;
  onSelectEffort: (effort: EffortMode) => void;
  onOpenSettings: () => void;
  displayModelName: string;
  variant?: 'chat' | 'ide';
  onSaveConfig?: (config: Partial<AppConfig>) => void;
}

export const isFreeModel = (id: string): boolean => {
  if (!id) return false;
  const lower = id.toLowerCase();
  return lower.endsWith(':free') || lower.includes(':free') || lower.includes('/free') || lower.includes('-free');
};

interface EffortOption {
  id: EffortMode;
  label: string;
  subtitle: string;
  budgetTokens: number;
}

const EFFORT_OPTIONS: EffortOption[] = [
  {
    id: 'balanced',
    label: 'Balanced',
    subtitle: 'Fast & efficient (~2,048 token budget)',
    budgetTokens: 2048,
  },
  {
    id: 'medium',
    label: 'Medium',
    subtitle: 'Standard reasoning depth (~8,192 token budget)',
    budgetTokens: 8192,
  },
  {
    id: 'high',
    label: 'High',
    subtitle: 'Deep step-by-step thinking (~16,384 token budget)',
    budgetTokens: 16384,
  },
  {
    id: 'ultra',
    label: 'Ultra',
    subtitle: 'Maximum reasoning depth (~32,768 token budget)',
    budgetTokens: 32768,
  },
];

export const ModelEffortSelector: React.FC<ModelEffortSelectorProps> = ({
  config,
  selectedModel,
  onSelectModel,
  effortMode,
  onSelectEffort,
  onOpenSettings,
  displayModelName,
  variant = 'chat',
  onSaveConfig,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [activeView, setActiveView] = useState<'main' | 'effort'>('main');
  const containerRef = useRef<HTMLDivElement>(null);

  const [highlightedIdx, setHighlightedIdx] = useState(0);

  const tierFilter = config?.modelTierFilter || 'all';

  // Model catalog list from config or defaults filtered by free/paid tier
  const modelsList = useMemo(() => {
    const raw = config?.availableModels && config.availableModels.length > 0
      ? config.availableModels
      : [
          'claude-3-7-sonnet-20250219',
          'claude-3-5-sonnet-20241022',
          'claude-3-5-haiku-20241022',
          'o3-mini',
          'gpt-4o',
        ];

    let filtered = raw;
    if (tierFilter === 'free') {
      filtered = raw.filter(isFreeModel);
    } else if (tierFilter === 'paid') {
      filtered = raw.filter((m) => !isFreeModel(m));
    }

    // Ensure currently selected model is included if it matches active tier
    if (selectedModel) {
      const matchesFilter =
        tierFilter === 'all' ||
        (tierFilter === 'free' && isFreeModel(selectedModel)) ||
        (tierFilter === 'paid' && !isFreeModel(selectedModel));

      if (matchesFilter && !filtered.includes(selectedModel)) {
        return [selectedModel, ...filtered];
      }
    }
    return filtered;
  }, [config?.availableModels, tierFilter, selectedModel]);

  // Close when clicking outside or pressing Escape, with keyboard navigation
  const visibleModels = useMemo(() => modelsList.slice(0, 30), [modelsList]);
  const highlightedIdxRef = useRef(highlightedIdx);
  highlightedIdxRef.current = highlightedIdx;

  useEffect(() => {
    setHighlightedIdx((prev) =>
      visibleModels.length === 0 ? 0 : Math.min(prev, visibleModels.length - 1)
    );
  }, [visibleModels.length]);

  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setActiveView('main');
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        setActiveView('main');
      } else if (activeView === 'main' && visibleModels.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setHighlightedIdx((prev) => (prev + 1) % visibleModels.length);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setHighlightedIdx((prev) => (prev - 1 + visibleModels.length) % visibleModels.length);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          const chosen = visibleModels[highlightedIdxRef.current];
          if (chosen) {
            onSelectModel(chosen);
            setIsOpen(false);
          }
        }
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, activeView, visibleModels, onSelectModel]);

  const effortCapitalized = useMemo(() => {
    return effortMode.charAt(0).toUpperCase() + effortMode.slice(1);
  }, [effortMode]);

  const getModelMetadata = (modelId: string) => {
    const lower = modelId.toLowerCase();
    const isFree = isFreeModel(modelId);
    if (isFree) {
      const clean = modelId.split('/').pop()?.replace(/:free$/i, '') || modelId;
      return {
        name: clean.length > 22 ? clean.slice(0, 20) + '…' : clean,
        badge: 'Free',
        subtitle: 'Free tier model',
        supportsThinking: lower.includes('r1') || lower.includes('thinking') || lower.includes('reasoning') || lower.includes('nemotron'),
      };
    }
    if (lower.includes('3-7') || lower.includes('3.7')) {
      return {
        name: 'Sonnet 3.7',
        badge: 'Hybrid',
        subtitle: 'Extended thinking & reasoning enabled',
        supportsThinking: true,
      };
    }
    if (lower.includes('opus')) {
      return {
        name: 'Opus 3.5',
        badge: 'Pro',
        subtitle: 'For complex work and deep tasks',
        supportsThinking: false,
      };
    }
    if (lower.includes('haiku')) {
      return {
        name: 'Haiku 3.5',
        badge: '',
        subtitle: 'Fastest for quick answers',
        supportsThinking: false,
      };
    }
    if (lower.includes('o3') || lower.includes('o1')) {
      return {
        name: modelId.split('/').pop() || modelId,
        badge: 'Reasoning',
        subtitle: 'OpenAI reasoning effort supported',
        supportsThinking: true,
      };
    }
    if (lower.includes('deepseek') && lower.includes('r1')) {
      return {
        name: 'DeepSeek R1',
        badge: 'Reasoning',
        subtitle: 'Open weights reasoning model',
        supportsThinking: true,
      };
    }
    if (lower.includes('nemotron')) {
      return {
        name: 'Nemotron 3.5',
        badge: 'Free',
        subtitle: 'High capability open model',
        supportsThinking: true,
      };
    }
    const clean = modelId.split('/').pop()?.replace(/:free$/i, '') || modelId;
    return {
      name: clean.length > 22 ? clean.slice(0, 20) + '…' : clean,
      badge: '',
      subtitle: 'Standard generation',
      supportsThinking: false,
    };
  };

  const currentModelMeta = useMemo(() => {
    return getModelMetadata(selectedModel);
  }, [selectedModel]);

  return (
    <div ref={containerRef} className="relative inline-block">
      {/* Trigger Button */}
      {variant === 'chat' ? (
        <button
          type="button"
          onClick={() => {
            setIsOpen((prev) => !prev);
            setActiveView('main');
          }}
          className="flex items-center space-x-1.5 px-2 py-1 rounded-[8px] hover:bg-hover transition-colors cursor-pointer group select-none text-left"
          title="Switch Model & Thinking Effort"
          aria-expanded={isOpen}
        >
          <span className="text-[12px] font-medium text-secondary group-hover:text-primary transition-colors truncate max-w-[120px] sm:max-w-[160px]">
            {displayModelName}
          </span>
          <span className="text-[12px] font-medium text-muted">
            {effortCapitalized}
          </span>
          <ChevronDown className={`w-3 h-3 text-muted group-hover:text-primary transition-transform ${isOpen ? 'rotate-180' : ''}`} />
        </button>
      ) : (
        /* IDE Header Trigger */
        <button
          type="button"
          onClick={() => {
            setIsOpen((prev) => !prev);
            setActiveView('main');
          }}
          className="h-8 flex items-center space-x-1.5 px-3 rounded-[8px] bg-app hover:bg-hover border-none text-[12px] font-medium text-secondary hover:text-primary transition-colors cursor-pointer group shrink-0 whitespace-nowrap"
          title="Configure Model & Thinking Effort"
          aria-expanded={isOpen}
        >
          <Brain className="w-3.5 h-3.5 text-accent shrink-0" />
          <span className="truncate max-w-[120px] text-secondary group-hover:text-primary">{displayModelName}</span>
          <span className="text-muted hidden xl:inline">({effortCapitalized})</span>
          <ChevronDown className={`w-3 h-3 text-muted group-hover:text-primary transition-transform shrink-0 ${isOpen ? 'rotate-180' : ''}`} />
        </button>
      )}

      {/* Popover Dropdown */}
      {isOpen && (
        <div
          className={`absolute ${
            variant === 'chat' ? 'bottom-full mb-2 right-0' : 'top-full mt-1.5 right-0'
          } w-80 sm:w-[340px] rounded-[12px] bg-elevated shadow-md p-1 z-50 select-none text-left border border-divider`}
        >
          {activeView === 'main' ? (
            /* Main Menu View */
            <div className="space-y-0.5">
              {/* Tier Filter indicator if Free or Paid active */}
              {tierFilter !== 'all' && (
                <div className="px-2 py-1 flex items-center justify-between text-[11px] border-b border-divider mb-1">
                  <div className="flex items-center space-x-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-accent" />
                    <span className="font-medium text-primary">
                      {tierFilter === 'free' ? 'Free Models Only' : 'Paid Models Only'}
                    </span>
                  </div>
                  <span className="text-[10px] text-muted font-mono tabular-nums">
                    {modelsList.length} models
                  </span>
                </div>
              )}

              {/* Models List */}
              <div className="max-h-60 overflow-y-auto space-y-0.5 pr-0.5">
                {modelsList.length === 0 ? (
                  <div className="p-3 text-center text-[12px] text-muted space-y-1.5">
                    <p>No {tierFilter} models found on current provider.</p>
                    {onSaveConfig && (
                      <button
                        type="button"
                        onClick={() => onSaveConfig({ modelTierFilter: 'all' })}
                        className="text-[11px] text-accent hover:underline cursor-pointer"
                      >
                        Reset to all models
                      </button>
                    )}
                  </div>
                ) : (
                  visibleModels.map((m, idx) => {
                  const meta = getModelMetadata(m);
                  const isSelected = m === selectedModel;
                  const isHighlighted = idx === highlightedIdx;

                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        onSelectModel(m);
                        setIsOpen(false);
                      }}
                      className={`w-full h-8 flex items-center justify-between px-3 rounded-[8px] text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-active text-primary font-medium'
                          : isHighlighted
                          ? 'bg-hover text-primary'
                          : 'hover:bg-hover text-secondary hover:text-primary'
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="flex items-center space-x-1.5">
                          <span className={`text-[12px] truncate ${isSelected ? 'text-primary font-medium' : 'text-secondary'}`}>
                            {meta.name}
                          </span>
                          {meta.badge && (
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-app text-muted font-mono">
                              {meta.badge}
                            </span>
                          )}
                        </div>
                      </div>

                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-accent shrink-0 ml-2" />
                      )}
                    </button>
                  );
                }))}
              </div>

              {/* Divider */}
              <div className="border-t border-divider my-1" />

              {/* Effort Row */}
              <button
                type="button"
                onClick={() => setActiveView('effort')}
                className="w-full h-8 flex items-center justify-between px-3 rounded-[8px] hover:bg-hover transition-colors cursor-pointer group"
              >
                <div className="flex items-center space-x-2">
                  <Brain className="w-4 h-4 text-accent" />
                  <span className="text-[12px] font-medium text-primary">Thinking Effort</span>
                </div>
                <div className="flex items-center space-x-1 text-[12px] text-muted group-hover:text-primary">
                  <span className="font-medium text-primary">{effortCapitalized}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </div>
              </button>

              {/* More Models */}
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  onOpenSettings();
                }}
                className="w-full h-8 flex items-center justify-between px-3 rounded-[8px] hover:bg-hover transition-colors cursor-pointer group"
              >
                <div className="flex items-center space-x-2">
                  <SettingsIcon className="w-4 h-4 text-muted" />
                  <span className="text-[12px] font-medium text-primary">More models &amp; API keys</span>
                </div>
                <ChevronRight className="w-3.5 h-3.5 text-muted group-hover:text-primary" />
              </button>

              {/* Divider */}
              <div className="border-t border-divider my-1" />

              {/* Footer Note */}
              <p className="px-3 py-1.5 text-[11px] text-muted leading-relaxed">
                {currentModelMeta.supportsThinking
                  ? `Thinking depth set to ${effortCapitalized}. Extended token budget is active.`
                  : `Model uses ${effortCapitalized} budget limit.`}
              </p>
            </div>
          ) : (
            /* Effort Modes Sub-Menu View */
            <div className="space-y-0.5">
              {/* Back to main header */}
              <button
                type="button"
                onClick={() => setActiveView('main')}
                className="w-full h-8 flex items-center space-x-2 px-3 rounded-[8px] hover:bg-hover text-[12px] font-medium text-primary transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-muted" />
                <span>Thinking Effort</span>
              </button>

              <div className="border-t border-divider my-1" />

              {/* Effort Options List */}
              <div className="flex flex-col gap-1.5 py-1">
                {EFFORT_OPTIONS.map((opt) => {
                  const isSelected = opt.id === effortMode;

                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        onSelectEffort(opt.id);
                        setIsOpen(false);
                        setActiveView('main');
                      }}
                      className={`w-full py-2.5 px-3 flex items-start justify-between rounded-[8px] text-left transition-colors cursor-pointer ${
                        isSelected ? 'bg-active text-primary' : 'hover:bg-hover text-secondary hover:text-primary'
                      }`}
                    >
                      <div className="flex-1 min-w-0 pr-2">
                        <div className={`text-[12px] font-medium leading-normal ${isSelected ? 'text-primary' : 'text-secondary'}`}>
                          {opt.label}
                        </div>
                        <p className="text-[11px] text-muted leading-normal mt-0.5 whitespace-normal break-words">
                          {opt.subtitle}
                        </p>
                      </div>

                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5 ml-2" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
