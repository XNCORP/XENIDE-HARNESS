// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React from 'react';
import { CloudOff, ExternalLink, Lock, RefreshCw, Shield, Terminal } from 'lucide-react';
import { UpdateState } from '../../../types';
import { Badge, Button, Card, Section, StatStrip } from '../SettingsPrimitives';

interface AboutTabProps {
  logoNode: React.ReactNode;
  updateState?: UpdateState | null;
  onCheckForUpdates?: () => void;
}

const TECH_SPECS = [
  { label: 'Runtime', value: 'Electron 45 / Node 22' },
  { label: 'UI', value: 'React 19 / Tailwind 3' },
  { label: 'Language', value: 'TypeScript 5.7' },
  { label: 'Bundler', value: 'Vite 6' },
] as const;

const GUARANTEES = [
  {
    icon: CloudOff,
    title: 'Local-First & Zero Telemetry',
    detail: 'Conversations, tools, and history stay on local disk. No tracking.',
  },
  {
    icon: Lock,
    title: 'OS Credential Encryption',
    detail: 'Secrets encrypted via OS native safeStorage (AES-256-GCM).',
  },
  {
    icon: Terminal,
    title: 'Command Safety & Workspace Bounds',
    detail: 'Shell commands pass validation & workspace boundary checks.',
  },
] as const;

export const AboutTab: React.FC<AboutTabProps> = ({
  logoNode,
  updateState,
  onCheckForUpdates,
}) => {
  const versionLabel = updateState?.currentVersion ? `v${updateState.currentVersion}` : 'v1.1.0';
  const isChecking = updateState?.status === 'checking';

  return (
    <div className="space-y-6">
      {/* Identity Card */}
      <Card className="flex flex-wrap items-center justify-between gap-4 brand-lockup">
        <div className="flex items-center gap-4 min-w-0">
          {logoNode}
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h3 className="text-[16px] font-semibold text-primary tracking-tight leading-none">
                XENIDE Desktop
              </h3>
              <Badge tone="accent" className="font-mono">
                {versionLabel}
              </Badge>
            </div>
            <p className="text-[12px] text-secondary mt-1.5 leading-normal">
              XENIDE HARNESS &bull; Copyright 2026 Md Rashedul Islam
            </p>
            {updateState?.isManualCheck && updateState.status === 'not-available' && (
              <p className="text-[12px] text-success mt-1">You are up to date</p>
            )}
            {updateState?.isManualCheck && updateState.status === 'error' && updateState.error && (
              <p className="text-[12px] text-danger mt-1">{updateState.error}</p>
            )}
          </div>
        </div>

        {onCheckForUpdates && (
          <Button
            variant="secondary"
            onClick={onCheckForUpdates}
            disabled={isChecking || updateState?.status === 'downloading'}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin text-accent' : 'text-secondary'}`} />
            <span>
              {isChecking
                ? 'Checking...'
                : updateState?.isManualCheck && updateState.status === 'error'
                  ? 'Retry'
                  : 'Check for updates'}
            </span>
          </Button>
        )}
      </Card>

      {/* Technical Information Strip */}
      <StatStrip items={TECH_SPECS} />

      {/* Security & Privacy Guarantees */}
      <Section
        title="Security & Privacy Guarantees"
        right={<Shield className="w-4 h-4 text-secondary" />}
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {GUARANTEES.map((g) => {
            const Icon = g.icon;
            return (
              <Card key={g.title} className="space-y-2">
                <Icon className="w-4 h-4 text-secondary" />
                <div className="text-[13px] font-semibold text-primary leading-snug">{g.title}</div>
                <p className="text-[12px] text-muted leading-relaxed">{g.detail}</p>
              </Card>
            );
          })}
        </div>
      </Section>

      {/* Links Bar */}
      <Card className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4 text-[12px]">
          <button
            type="button"
            onClick={() =>
              window.xlaude?.openExternalLink?.('https://github.com/XNCORP/XENIDE-HARNESS')
            }
            className="text-secondary hover:text-primary inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Repository</span>
            <ExternalLink className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() =>
              window.xlaude?.openExternalLink?.('https://github.com/XNCORP/XENIDE-HARNESS/blob/main/LICENSE')
            }
            className="text-secondary hover:text-primary inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Apache-2.0 License</span>
            <ExternalLink className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={async () => {
              const opened = await window.xlaude?.openThirdPartyNotices?.();
              if (!opened) {
                window.xlaude?.openExternalLink?.(
                  'https://github.com/XNCORP/XENIDE-HARNESS/blob/main/THIRD_PARTY_NOTICES.md'
                );
              }
            }}
            className="text-secondary hover:text-primary inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Third-Party Notices</span>
            <ExternalLink className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => void window.xlaude?.openLogsFolder?.()}
            className="text-secondary hover:text-primary inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Open logs folder</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>

        <Button
          variant="secondary"
          onClick={() =>
            window.xlaude?.openExternalLink?.('https://github.com/XNCORP/XENIDE-HARNESS/releases')
          }
        >
          Check for releases
        </Button>
      </Card>
    </div>
  );
};
