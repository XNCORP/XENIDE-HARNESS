// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React from 'react';
import { Globe, Key, Zap, CheckCircle2, AlertCircle } from 'lucide-react';
import { AppConfig } from '../../../types';
import {
  Badge,
  Button,
  Card,
  Field,
  InfoBox,
  Row,
  Section,
  Segmented,
  TextInput,
} from '../SettingsPrimitives';

const PRESETS = [
  { name: 'OpenAI', provider: 'openai', url: 'https://api.openai.com/v1', defaultModel: 'gpt-4o' },
  { name: 'Anthropic', provider: 'anthropic', url: 'https://api.anthropic.com', defaultModel: 'claude-3-7-sonnet-20250219' },
  { name: 'Ollama (Local)', provider: 'openai', url: 'http://localhost:11434/v1', defaultModel: 'llama3.2' },
  { name: 'OpenRouter', provider: 'openai', url: 'https://openrouter.ai/api/v1', defaultModel: 'anthropic/claude-3.5-sonnet' },
  { name: 'Custom', provider: 'openai', url: '', defaultModel: '' },
] as const;

interface ProviderTabProps {
  config: AppConfig | null;
  profileName: string;
  onProfileNameChange: (v: string) => void;
  provider: string;
  baseUrl: string;
  onBaseUrlChange: (v: string) => void;
  onSelectPreset: (preset: { name: string; provider: string; url: string; defaultModel: string }) => void;
  apiKey: string;
  onApiKeyChange: (v: string) => void;
  clearKeyPending: boolean;
  onRequestClearKey: () => void;
  testingConnection: boolean;
  testStatus: string | null;
  testLatency: number | null;
  onTestConnection: () => void;
}

export const ProviderTab: React.FC<ProviderTabProps> = ({
  config,
  profileName,
  onProfileNameChange,
  provider,
  baseUrl,
  onBaseUrlChange,
  onSelectPreset,
  apiKey,
  onApiKeyChange,
  clearKeyPending,
  onRequestClearKey,
  testingConnection,
  testStatus,
  testLatency,
  onTestConnection,
}) => {
  const matchedPreset = PRESETS.find(
    (p) =>
      p.url &&
      baseUrl.includes(p.url.replace('https://', '').replace('http://', '')) &&
      provider === p.provider
  );
  const selectedPresetName = matchedPreset ? matchedPreset.name : 'Custom';

  return (
    <div className="space-y-6">
      {/* User Profile */}
      <Section title="User Profile">
        <Card className="flex items-center gap-4">
          <div className="w-[52px] h-[52px] rounded-full bg-elevated border border-border-strong text-primary flex items-center justify-center text-[18px] font-semibold shrink-0 uppercase">
            {profileName.trim().charAt(0) || 'U'}
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            <TextInput
              type="text"
              aria-label="User Profile Name"
              value={profileName}
              onChange={(e) => onProfileNameChange(e.target.value)}
              placeholder="User"
              maxLength={30}
              className="max-w-[260px]"
            />
            <p className="text-[12px] text-muted">Displayed on sidebar &amp; greetings</p>
          </div>
        </Card>
      </Section>

      {/* Provider Presets */}
      <Section title="Provider Presets">
        <Segmented
          ariaLabel="Provider Presets"
          options={PRESETS.map((p) => ({ id: p.name, label: p.name }))}
          value={selectedPresetName}
          onChange={(name) => {
            const preset = PRESETS.find((p) => p.name === name);
            if (preset) onSelectPreset({ ...preset });
          }}
        />
      </Section>

      {/* API Base URL */}
      <Field label="API Base URL" htmlFor="xs-base-url">
        <TextInput
          id="xs-base-url"
          type="text"
          mono
          leadingIcon={<Globe className="w-4 h-4" />}
          value={baseUrl}
          onChange={(e) => onBaseUrlChange(e.target.value)}
          placeholder="https://openrouter.ai/api/v1"
        />
      </Field>

      {/* API Key */}
      <Field
        label="API Key"
        htmlFor="xs-api-key"
        right={
          config?.safeStorageAvailable === false ? (
            <span className="text-[11px] text-warning font-mono">
              Plaintext storage (safeStorage unavailable)
            </span>
          ) : null
        }
      >
        <TextInput
          id="xs-api-key"
          type="password"
          mono
          leadingIcon={<Key className="w-4 h-4" />}
          value={apiKey}
          onChange={(e) => onApiKeyChange(e.target.value)}
          placeholder={
            config?.hasApiKey && !clearKeyPending
              ? '••••••••••••••••••••••••••••••••'
              : 'Paste API key...'
          }
        />

        <Row className="pt-1">
          <div className="flex items-center gap-2">
            {config?.hasApiKey && !clearKeyPending ? (
              <Badge tone="success">
                <span className="w-1.5 h-1.5 rounded-full bg-success" aria-hidden="true" />
                <span>Encrypted &amp; Configured</span>
              </Badge>
            ) : clearKeyPending ? (
              <Badge tone="warning">Key will be cleared on Save &amp; Apply</Badge>
            ) : (
              <span className="text-[12px] text-muted">No API key saved</span>
            )}
          </div>

          {config?.hasApiKey && !clearKeyPending && (
            <Button variant="danger-link" onClick={onRequestClearKey}>
              Remove key
            </Button>
          )}
        </Row>
      </Field>

      {/* Test Connection */}
      <div className="space-y-2.5 pt-1">
        <div className="flex items-center gap-3 flex-wrap">
          <Button
            variant="secondary"
            onClick={onTestConnection}
            disabled={testingConnection}
          >
            <Zap className={`w-3.5 h-3.5 ${testingConnection ? 'animate-pulse text-accent' : 'text-secondary'}`} />
            <span>{testingConnection ? 'Testing...' : 'Test Connection'}</span>
          </Button>

          {testLatency !== null && (
            <Badge tone="success">{testLatency} ms</Badge>
          )}
        </div>

        {testStatus && (
          <InfoBox
            tone={testStatus.startsWith('Failed') || testStatus.includes('required') ? 'danger' : 'success'}
            icon={
              testStatus.startsWith('Failed') || testStatus.includes('required') ? (
                <AlertCircle className="w-4 h-4" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )
            }
          >
            {testStatus}
          </InfoBox>
        )}
      </div>
    </div>
  );
};
