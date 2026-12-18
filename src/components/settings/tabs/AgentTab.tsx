// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React from 'react';
import { ShieldAlert } from 'lucide-react';
import { PermissionMode } from '../../../types';
import { NumberInput } from '../../common/NumberInput';
import {
  Button,
  ChipGroup,
  Field,
  InfoBox,
  Section,
  Segmented,
} from '../SettingsPrimitives';

interface AgentTabProps {
  permissionMode: PermissionMode;
  onSelectPermissionMode: (mode: PermissionMode) => void;
  showAutoAllConfirm: boolean;
  onConfirmAutoAll: (confirmed: boolean) => void;
  contextLimit: number;
  onContextLimitChange: (v: number) => void;
  commandTimeout: number;
  onCommandTimeoutChange: (v: number) => void;
  maxTurns: number;
  onMaxTurnsChange: (v: number) => void;
}

const AUTONOMY_CARDS = [
  {
    id: 'plan' as const,
    title: 'Plan (Read)',
    titleColor: 'text-success',
    desc: 'Strictly read-only exploration. Edits and commands disabled.',
  },
  {
    id: 'ask' as const,
    title: 'Ask First',
    titleColor: 'text-primary',
    desc: 'Prompts for confirmation before modifying files or running commands.',
  },
  {
    id: 'auto-edit' as const,
    title: 'Auto-Edit',
    titleColor: 'text-primary',
    desc: 'Applies file edits automatically; asks before terminal commands.',
  },
  {
    id: 'auto-all' as const,
    title: 'Autonomous',
    titleColor: 'text-warning',
    desc: 'Executes edits and safe shell commands without pausing.',
  },
] as const;

export const AgentTab: React.FC<AgentTabProps> = ({
  permissionMode,
  onSelectPermissionMode,
  showAutoAllConfirm,
  onConfirmAutoAll,
  contextLimit,
  onContextLimitChange,
  commandTimeout,
  onCommandTimeoutChange,
  maxTurns,
  onMaxTurnsChange,
}) => {
  return (
    <div className="space-y-6">
      {/* Execution Autonomy */}
      <Section
        title="Execution Autonomy"
        right={
          permissionMode === 'auto-all' ? (
            <span className="text-[12px] text-warning font-medium inline-flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>Denylist Circuit Breaker Active</span>
            </span>
          ) : null
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {AUTONOMY_CARDS.map((card) => {
            const active = permissionMode === card.id;
            return (
              <button
                key={card.id}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectPermissionMode(card.id)}
                className={`p-3.5 rounded-[8px] border text-left transition-colors cursor-pointer flex flex-col justify-between ${
                  active
                    ? 'bg-accent-soft border-accent'
                    : 'bg-main border-border-strong hover:bg-hover'
                }`}
              >
                <div className={`text-[13px] font-semibold ${active ? 'text-accent' : card.titleColor}`}>
                  {card.title}
                </div>
                <p className="text-[12px] text-secondary mt-1.5 leading-relaxed">{card.desc}</p>
              </button>
            );
          })}
        </div>

        {showAutoAllConfirm && (
          <InfoBox tone="warning" className="flex-col items-start gap-2.5 mt-2">
            <div className="space-y-1">
              <p className="font-semibold text-warning text-[13px]">Enable Autonomous Mode?</p>
              <p className="text-secondary text-[12px] leading-relaxed">
                XENIDE will apply file edits and execute non-destructive shell commands automatically without prompt pauses. Dangerous commands remain blocked by the security denylist.
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="primary" onClick={() => onConfirmAutoAll(true)}>
                Yes, enable autonomous
              </Button>
              <Button variant="secondary" onClick={() => onConfirmAutoAll(false)}>
                Cancel
              </Button>
            </div>
          </InfoBox>
        )}
      </Section>

      {/* Context Budget Limit */}
      <Field
        label="Context Budget Limit"
        right={<span className="text-[12px] font-mono text-muted">Tokens</span>}
      >
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="w-full sm:w-[220px]">
            <NumberInput
              min={10000}
              max={500000}
              step={10000}
              value={contextLimit}
              onChange={(val) => onContextLimitChange(typeof val === 'number' ? val : 100000)}
              aria-label="Context Budget Limit"
            />
          </div>
          <ChipGroup
            options={[
              { value: 64000, label: '64k' },
              { value: 100000, label: '100k' },
              { value: 128000, label: '128k' },
              { value: 200000, label: '200k' },
              { value: 500000, label: '500k' },
            ]}
            value={contextLimit}
            onChange={onContextLimitChange}
          />
        </div>
      </Field>

      {/* Command Timeout */}
      <Field
        label="Command Timeout"
        right={<span className="text-[12px] font-mono text-muted">Seconds</span>}
      >
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="w-full sm:w-[220px]">
            <NumberInput
              min={10}
              max={900}
              step={10}
              value={commandTimeout}
              onChange={(val) => onCommandTimeoutChange(typeof val === 'number' ? val : 120)}
              aria-label="Command Timeout"
            />
          </div>
          <ChipGroup
            options={[
              { value: 60, label: '60s' },
              { value: 120, label: '120s' },
              { value: 300, label: '300s' },
              { value: 900, label: '900s' },
            ]}
            value={commandTimeout}
            onChange={onCommandTimeoutChange}
          />
        </div>
      </Field>

      {/* Maximum Agent Turns */}
      <Section
        title="Maximum Agent Turns"
        right={<span className="text-[12px] text-muted">Safety circuit-breaker</span>}
      >
        <Segmented
          ariaLabel="Maximum Agent Turns"
          options={[
            { id: '25', label: '25 turns' },
            { id: '50', label: '50 turns' },
            { id: '75', label: '75 turns' },
            { id: '100', label: '100 turns' },
            { id: '0', label: 'No limit (∞)' },
          ]}
          value={String(maxTurns)}
          onChange={(id) => onMaxTurnsChange(Number(id))}
        />
        <p className="text-[12px] text-muted leading-relaxed">
          Maximum autonomous tool cycles per task before pausing for verification. Set to &ldquo;No limit&rdquo; to run tasks without turn caps.
        </p>
      </Section>
    </div>
  );
};
