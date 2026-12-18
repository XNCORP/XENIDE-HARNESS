import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { MarkdownRenderer } from '../../src/components/chat/MarkdownRenderer';
import { ConfigManager } from '../../electron/services/configManager';
import { SkillManager } from '../../electron/services/skillManager';
import { AIClient } from '../../electron/services/aiClient';
import { AgentEngine } from '../../electron/agent/agentEngine';
import { TerminalManager } from '../../electron/ipc/terminal';

describe('Project Audit Regression & Hardening Tests', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode_audit_'));
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  });

  it('BUG-01: MarkdownRenderer renders syntax-highlighted fenced code blocks without [object Object]', () => {
    const md = '```js\nconst greeting = "hello";\nconsole.log(greeting);\n```';
    const html = renderToStaticMarkup(
      React.createElement(MarkdownRenderer, { id: 'code-test', content: md })
    );
    expect(html).not.toContain('[object Object]');
    expect(html).toContain('greeting');
    expect(html).toContain('console');
  });

  it('BUG-02: ConfigManager persists effortMode, profileName, modelTierFilter, and provider across reloads', async () => {
    const cm1 = new ConfigManager(tmpDir);
    await cm1.save({
      effortMode: 'ultra',
      profileName: 'CUSTOM_USER',
      modelTierFilter: 'free',
      provider: 'anthropic',
    });

    const cm2 = new ConfigManager(tmpDir);
    const reloaded = cm2.getPublic();
    expect(reloaded.effortMode).toBe('ultra');
    expect(reloaded.profileName).toBe('CUSTOM_USER');
    expect(reloaded.modelTierFilter).toBe('free');
    expect(reloaded.provider).toBe('anthropic');
  });

  it('SEC-01: SkillManager.installSkill rejects shell metacharacters, ext:: protocol, and leading-dash git flags', async () => {
    await expect(
      SkillManager.installSkill({ url: 'https://github.com/org/repo" && echo PWNED && "', workspacePath: tmpDir })
    ).rejects.toThrow(/Invalid skill repository URL/i);

    await expect(
      SkillManager.installSkill({ url: 'ext::sh -c "echo pwned"', workspacePath: tmpDir })
    ).rejects.toThrow(/Invalid skill repository URL/i);

    await expect(
      SkillManager.installSkill({ url: '--upload-pack=calc.exe', workspacePath: tmpDir })
    ).rejects.toThrow(/Invalid skill repository URL/i);
  });

  it('SEC-02: AIClient.fetchModels allows bracketed IPv6 localhost [::1]', async () => {
    const origFetch = globalThis.fetch;
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [{ id: 'llama3' }] }),
    });
    globalThis.fetch = mockFetch as any;
    try {
      const models = await AIClient.fetchModels('http://[::1]:11434/v1', '');
      expect(models).toEqual(['llama3']);
      expect(mockFetch).toHaveBeenCalled();
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('SEC-03 & SEC-04: list_dir blocks direct .ssh target and read_file handles invalid offset gracefully', async () => {
    const ws = path.join(tmpDir, 'ws');
    const userData = path.join(tmpDir, 'usr');
    fs.mkdirSync(path.join(ws, '.ssh'), { recursive: true });
    fs.writeFileSync(path.join(ws, '.ssh', 'custom_key_note'), 'secret-key-material', 'utf8');
    fs.writeFileSync(path.join(ws, 'sample.txt'), 'line1\nline2\nline3', 'utf8');

    const engine = new AgentEngine(ws, { permissionMode: 'ask' } as any, undefined, undefined, userData);

    const listRes = await engine.executeTool('list_dir', { path: '.ssh' });
    expect(listRes).not.toContain('custom_key_note');

    const readRes = await engine.executeTool('read_file', { path: 'sample.txt', offset: 'abc' as any });
    expect(readRes).toContain('line1');
  });
});
