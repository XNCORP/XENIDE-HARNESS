// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React from 'react';
import { RefreshCw, CheckCircle2, AlertCircle } from 'lucide-react';
import { NumberInput } from '../../common/NumberInput';
import {
  Button,
  Card,
  ChipGroup,
  Field,
  InfoBox,
  Row,
  Section,
  Segmented,
  Select,
  Slider,
  TextInput,
  Toggle,
} from '../SettingsPrimitives';

function isFreeModelId(id: string): boolean {
  const lower = id.toLowerCase();
  return lower.endsWith(':free') || lower.includes('/free') || lower.includes('-free');
}

interface ModelTabProps {
  availableModels: string[];
  selectedModel: string;
  onSelectedModelChange: (v: string) => void;
  modelTierFilter: 'all' | 'free' | 'paid';
  onModelTierFilterChange: (v: 'all' | 'free' | 'paid') => void;
  fetching: boolean;
  fetchSuccess: string | null;
  fetchError: string | null;
  onFetchModels: () => void;
  temperature: number;
  onTemperatureChange: (v: number) => void;
  maxTokens: number | '';
  onMaxTokensChange: (v: number | '') => void;
  supportsImages: boolean;
  onSupportsImagesChange: (v: boolean) => void;
  keepImagesInHistory: boolean;
  onKeepImagesInHistoryChange: (v: boolean) => void;
  serifAssistantText: boolean;
  onSerifAssistantTextChange: (v: boolean) => void;
  chatMcpEnabled: boolean;
  onChatMcpEnabledChange: (v: boolean) => void;
  chatMcpAccessMode: 'restricted' | 'unrestricted';
  onChatMcpAccessModeChange: (v: 'restricted' | 'unrestricted') => void;
  chatFileAccessEnabled: boolean;
  onChatFileAccessEnabledChange: (v: boolean) => void;
  chatFileAccessMode: 'restricted' | 'unrestricted';
  onChatFileAccessModeChange: (v: 'restricted' | 'unrestricted') => void;
  systemPrompt: string;
  onSystemPromptChange: (v: string) => void;
}

export const ModelTab: React.FC<ModelTabProps> = ({
  availableModels,
  selectedModel,
  onSelectedModelChange,
  modelTierFilter,
  onModelTierFilterChange,
  fetching,
  fetchSuccess,
  fetchError,
  onFetchModels,
  temperature,
  onTemperatureChange,
  maxTokens,
  onMaxTokensChange,
  supportsImages,
  onSupportsImagesChange,
  keepImagesInHistory,
  onKeepImagesInHistoryChange,
  serifAssistantText,
  onSerifAssistantTextChange,
  chatMcpEnabled,
  onChatMcpEnabledChange,
  chatMcpAccessMode,
  onChatMcpAccessModeChange,
  chatFileAccessEnabled,
  onChatFileAccessEnabledChange,
  chatFileAccessMode,
  onChatFileAccessModeChange,
  systemPrompt,
  onSystemPromptChange,
}) => {
  const freeModels = availableModels.filter(isFreeModelId);
  const paidModels = availableModels.filter((m) => !isFreeModelId(m));
  const filteredModels =
    modelTierFilter === 'free'
      ? freeModels
      : modelTierFilter === 'paid'
        ? paidModels
        : availableModels;

  return (
    <div className="space-y-6">
      {/* Model Catalog */}
      <div className="space-y-2.5">
        <Card>
          <Row>
            <div>
              <div className="text-[14px] font-semibold text-primary">Model Catalog</div>
              <div className="text-[12px] text-muted font-mono mt-0.5">
                {availableModels.length > 0
                  ? `${availableModels.length} models discovered`
                  : 'No models indexed yet'}
              </div>
            </div>
            <Button variant="secondary" onClick={onFetchModels} disabled={fetching}>
              <RefreshCw className={`w-3.5 h-3.5 ${fetching ? 'animate-spin text-accent' : 'text-secondary'}`} />
              <span>{fetching ? 'Fetching Models...' : 'Auto-Fetch Models'}</span>
            </Button>
          </Row>
        </Card>

        {fetchSuccess && (
          <InfoBox tone="success" icon={<CheckCircle2 className="w-4 h-4" />}>
            {fetchSuccess}
          </InfoBox>
        )}
        {fetchError && (
          <InfoBox tone="danger" icon={<AlertCircle className="w-4 h-4" />}>
            {fetchError}
          </InfoBox>
        )}
      </div>

      {/* Selected Model */}
      <Section title="Selected Model">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Segmented
            ariaLabel="Model tier filter"
            options={[
              { id: 'all', label: `All (${availableModels.length})` },
              { id: 'free', label: `Free (${freeModels.length})` },
              { id: 'paid', label: `Paid (${paidModels.length})` },
            ]}
            value={modelTierFilter}
            onChange={onModelTierFilterChange}
          />

          {availableModels.length > 0 ? (
            <Select
              aria-label="Selected model"
              mono
              value={selectedModel}
              onChange={onSelectedModelChange}
              options={[
                ...(!filteredModels.includes(selectedModel) && selectedModel
                  ? [{ value: selectedModel, label: selectedModel }]
                  : []),
                ...filteredModels.map((m) => ({ value: m, label: m })),
              ]}
            />
          ) : (
            <TextInput
              type="text"
              mono
              aria-label="Model ID"
              value={selectedModel}
              onChange={(e) => onSelectedModelChange(e.target.value)}
              placeholder="e.g. anthropic/claude-sonnet-4"
            />
          )}
        </div>
      </Section>

      {/* Temperature & Max Tokens */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
        <Slider
          label="Temperature"
          ariaLabel="Temperature"
          value={temperature}
          min={0}
          max={1}
          step={0.05}
          onChange={onTemperatureChange}
          formatValue={(v) => v.toFixed(2)}
          labels={['Precise (0.0)', 'Balanced (0.7)', 'Creative (1.0)']}
        />

        <Field
          label="Max Tokens"
          right={<span className="text-[12px] text-muted">Response limit</span>}
        >
          <NumberInput
            min={256}
            max={128000}
            step={1024}
            placeholder="Default (unlimited)"
            value={maxTokens}
            onChange={(val) => onMaxTokensChange(typeof val === 'number' ? val : '')}
            aria-label="Max Tokens"
          />
          <ChipGroup
            options={[
              { value: '' as number | '', label: 'Default' },
              { value: 4096, label: '4k' },
              { value: 8192, label: '8k' },
              { value: 16384, label: '16k' },
            ]}
            value={maxTokens}
            onChange={onMaxTokensChange}
          />
        </Field>
      </div>

      {/* Capabilities */}
      <Section title="Capabilities">
        <div className="divide-y divide-divider">
          <Toggle
            checked={supportsImages}
            onChange={onSupportsImagesChange}
            title="Model Supports Vision / Images"
            description="Enable image attachments and multi-modal queries in chat"
          />
          <Toggle
            checked={keepImagesInHistory}
            onChange={onKeepImagesInHistoryChange}
            title="Retain Vision Artifacts in History"
            description="Preserve images across older turns instead of trimming to save token context"
          />
          <Toggle
            checked={serifAssistantText}
            onChange={onSerifAssistantTextChange}
            title="Serif assistant text"
            description="Render assistant responses in a reading serif typeface (Georgia, Source Serif 4)"
          />
          <div>
            <Toggle
              checked={chatFileAccessEnabled}
              onChange={onChatFileAccessEnabledChange}
              title="Allow Files Access in Chat mode"
              description="Allow the assistant to read, list, search, write, and edit files during Chat mode."
            />
            {chatFileAccessEnabled && (
              <div className="pb-3 pt-1 pl-0.5 space-y-1.5">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[12px] font-medium text-secondary">
                    File access permission
                  </span>
                  <div className="w-44">
                    <Select
                      value={chatFileAccessMode}
                      onChange={(val) =>
                        onChatFileAccessModeChange(val === 'unrestricted' ? 'unrestricted' : 'restricted')
                      }
                      aria-label="Chat file access permission"
                      options={[
                        { value: 'restricted', label: 'Restricted' },
                        { value: 'unrestricted', label: 'Unrestricted' },
                      ]}
                    />
                  </div>
                </div>
                <p className="text-[11px] text-muted leading-snug">
                  {chatFileAccessMode === 'restricted'
                    ? 'Restricted: agent asks for your permission before performing file actions.'
                    : 'Unrestricted: no permission needed for file actions.'}
                </p>
              </div>
            )}
          </div>
          <div>
            <Toggle
              checked={chatMcpEnabled}
              onChange={onChatMcpEnabledChange}
              title="Allow MCP tools in Chat mode"
              description="Enable connected MCP server tools in Chat mode. Choose Restricted to approve each call or Unrestricted to run without asking."
            />
            {chatMcpEnabled && (
              <div className="pb-3 pt-1 pl-0.5 space-y-1.5">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[12px] font-medium text-secondary">
                    MCP permission
                  </span>
                  <div className="w-44">
                    <Select
                      value={chatMcpAccessMode}
                      onChange={(val) =>
                        onChatMcpAccessModeChange(val === 'unrestricted' ? 'unrestricted' : 'restricted')
                      }
                      aria-label="Chat MCP permission"
                      options={[
                        { value: 'restricted', label: 'Restricted' },
                        { value: 'unrestricted', label: 'Unrestricted' },
                      ]}
                    />
                  </div>
                </div>
                <p className={`text-[11px] leading-snug ${chatMcpAccessMode === 'unrestricted' ? 'text-warning' : 'text-muted'}`}>
                  {chatMcpAccessMode === 'restricted'
                    ? 'Restricted: every MCP call in Chat asks for your permission (including mcpReadOnlyTools).'
                    : 'Warning: model can run any MCP tool without asking; malicious web content could trigger actions.'}
                </p>
              </div>
            )}
          </div>
        </div>
      </Section>

      {/* System Persona & Instructions */}
      <Field
        label="System Persona & Instructions"
        htmlFor="xs-system-prompt"
        right={
          <button
            type="button"
            onClick={() =>
              onSystemPromptChange('You are XENIDE, an expert AI software engineer and assistant.')
            }
            className="text-[12px] text-accent hover:underline cursor-pointer"
          >
            Reset default
          </button>
        }
      >
        <textarea
          id="xs-system-prompt"
          rows={3}
          value={systemPrompt}
          onChange={(e) => onSystemPromptChange(e.target.value)}
          placeholder="You are XENIDE, an expert AI software engineer and assistant."
          className="w-full p-3 rounded-[8px] bg-app border border-border-strong text-[13px] font-mono text-primary placeholder:text-muted focus:outline-none focus:border-border-focus transition-colors resize-y min-h-[72px]"
        />
      </Field>
    </div>
  );
};
