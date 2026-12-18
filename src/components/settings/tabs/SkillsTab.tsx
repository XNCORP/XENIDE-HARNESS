// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React from 'react';
import { Code2, Download, Sparkles, RefreshCw, CheckCircle2, AlertCircle, Trash2 } from 'lucide-react';
import { SkillItem } from '../../../types';
import {
  Button,
  Card,
  EmptyState,
  Field,
  InfoBox,
  Pill,
  Section,
  TextInput,
} from '../SettingsPrimitives';

interface SkillsTabProps {
  skills: SkillItem[];
  skillUrlInput: string;
  onSkillUrlInputChange: (v: string) => void;
  isInstallingSkill: boolean;
  skillMessage: string | null;
  skillError: string | null;
  onInstallSkill: (isGlobal: boolean) => void;
  onDeleteSkill: (name: string, isGlobal: boolean) => void;
}

export const SkillsTab: React.FC<SkillsTabProps> = ({
  skills,
  skillUrlInput,
  onSkillUrlInputChange,
  isInstallingSkill,
  skillMessage,
  skillError,
  onInstallSkill,
  onDeleteSkill,
}) => {
  return (
    <div className="space-y-6">
      <Section
        title="Installed AI Skills"
        right={<Pill>{skills.length} active</Pill>}
        description="Domain instructions & prompts discovered from .xenide/skills/ and ~/.xenide/skills/"
      />

      {/* Install Skill */}
      <Field
        label="Install Skill from GitHub Repository"
        htmlFor="xs-skill-url"
        helper={
          <div className="flex items-center gap-1.5">
            <span>Example:</span>
            <button
              type="button"
              onClick={() => onSkillUrlInputChange('https://github.com/XNCORP')}
              className="text-accent hover:underline cursor-pointer font-mono"
            >
              github.com/XNCORP
            </button>
          </div>
        }
      >
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="flex-1 min-w-0">
            <TextInput
              id="xs-skill-url"
              type="text"
              mono
              leadingIcon={<Code2 className="w-4 h-4" />}
              placeholder="https://github.com/XNCORP/my-skill"
              value={skillUrlInput}
              onChange={(e) => onSkillUrlInputChange(e.target.value)}
              disabled={isInstallingSkill}
            />
          </div>
          <Button
            variant="secondary"
            onClick={() => onInstallSkill(false)}
            disabled={isInstallingSkill || !skillUrlInput.trim()}
          >
            <Download className="w-3.5 h-3.5 text-secondary" />
            <span>Install to Workspace</span>
          </Button>
          <Button
            variant="secondary"
            onClick={() => onInstallSkill(true)}
            disabled={isInstallingSkill || !skillUrlInput.trim()}
          >
            <Download className="w-3.5 h-3.5 text-secondary" />
            <span>Install Global</span>
          </Button>
        </div>

        {isInstallingSkill && (
          <InfoBox tone="neutral" icon={<RefreshCw className="w-4 h-4 animate-spin text-accent" />}>
            Cloning repository and discovering skill packages...
          </InfoBox>
        )}
        {skillMessage && (
          <InfoBox tone="success" icon={<CheckCircle2 className="w-4 h-4" />}>
            {skillMessage}
          </InfoBox>
        )}
        {skillError && (
          <InfoBox tone="danger" icon={<AlertCircle className="w-4 h-4" />}>
            {skillError}
          </InfoBox>
        )}
      </Field>

      {/* Skills List / Empty State */}
      {skills.length === 0 ? (
        <EmptyState
          icon={<Sparkles className="w-6 h-6" />}
          title="No skills installed yet"
          description="Skills allow XENIDE to adopt specialized domain instructions, guidelines, or custom workflows whenever you request or trigger them."
          action={
            <Button
              variant="secondary"
              onClick={() => onSkillUrlInputChange('https://github.com/XNCORP')}
            >
              <Code2 className="w-3.5 h-3.5 text-accent" />
              <span>Use Example: github.com/XNCORP</span>
            </Button>
          }
        />
      ) : (
        <div className="space-y-2">
          {skills.map((skill) => (
            <Card key={`${skill.scope}-${skill.name}`} className="flex items-start justify-between gap-3">
              <div className="space-y-1 min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[14px] text-primary truncate">{skill.name}</span>
                  <Pill>{skill.scope === 'workspace' ? 'workspace' : 'global'}</Pill>
                </div>
                {skill.description && (
                  <p className="text-[12px] text-secondary line-clamp-2">{skill.description}</p>
                )}
              </div>
              <Button
                variant="icon"
                onClick={() => onDeleteSkill(skill.name, skill.scope === 'global')}
                title="Delete skill"
                aria-label="Delete skill"
                className="text-muted hover:text-danger hover:bg-danger-soft"
              >
                <Trash2 className="w-4 h-4" />
              </Button>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};
