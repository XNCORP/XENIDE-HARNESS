import { describe, it, expect } from 'vitest';
import {
  ConfigSaveSchema,
  FetchModelsSchema,
  ChatSendSchema,
  ThreadGetSchema,
  ThreadDeleteSchema,
  ThreadSaveSchema,
  ThreadExportMarkdownSchema,
  WorkspaceListDirectorySchema,
  WorkspaceReadFileSchema,
  WorkspaceSaveFileSchema,
  WorkspaceCreateFileSchema,
  WorkspaceCreateDirectorySchema,
  WorkspaceRenameSchema,
  WorkspaceDeleteSchema,
  WorkspaceRevealSchema,
  AgentRunTaskSchema,
  AgentApproveSchema,
  TerminalCreateSchema,
  TerminalWriteSchema,
  TerminalResizeSchema,
  TerminalKillSchema,
  LinkOpenExternalSchema,
} from '../../electron/ipc/schemas';

describe('SECTION A: Schema Validation and Defect Fixes', () => {
  describe('A2: Strict zod validation throws without echoing payload', () => {
    it('rejects invalid config:save payload with extra unknown property', () => {
      const parsed = ConfigSaveSchema.safeParse({ baseUrl: 'https://api.openai.com/v1', unknownField: 123 });
      expect(parsed.success).toBe(false);
    });

    it('rejects non-http(s) baseUrl', () => {
      const parsed = ConfigSaveSchema.safeParse({ baseUrl: 'ftp://example.com' });
      expect(parsed.success).toBe(false);
    });

    it('rejects invalid thread:get id', () => {
      const parsed = ThreadGetSchema.safeParse({ id: '' });
      expect(parsed.success).toBe(false);
    });

    it('rejects thread:export-markdown without required fields', () => {
      const parsed = ThreadExportMarkdownSchema.safeParse({ title: 'title' });
      expect(parsed.success).toBe(false);
    });

    it('accepts valid thread:export-markdown payload', () => {
      const parsed = ThreadExportMarkdownSchema.safeParse({ title: 'title', markdown: '# hello' });
      expect(parsed.success).toBe(true);
    });

    it('rejects empty workspace paths', () => {
      expect(WorkspaceListDirectorySchema.safeParse('').success).toBe(false);
      expect(WorkspaceReadFileSchema.safeParse('').success).toBe(false);
    });

    it('rejects invalid agent:run-task', () => {
      expect(AgentRunTaskSchema.safeParse({ goal: '' }).success).toBe(false);
      expect(AgentRunTaskSchema.safeParse({ goal: 'g', workspacePath: '' }).success).toBe(false);
    });

    it('rejects invalid agent:approve', () => {
      expect(AgentApproveSchema.safeParse({ id: '' }).success).toBe(false);
      expect(AgentApproveSchema.safeParse({ id: '1', allow: 'yes' }).success).toBe(false);
      expect(AgentApproveSchema.safeParse({ id: 'not-a-uuid', allow: true }).success).toBe(false);
      expect(AgentApproveSchema.safeParse({ id: '123e4567-e89b-12d3-a456-426614174000', allow: true }).success).toBe(true);
    });
  });

  describe('A3: Terminal id regex and bounds', () => {
    it('accepts valid terminal ids matching /^[a-zA-Z0-9_-]{1,64}$/', () => {
      expect(TerminalCreateSchema.safeParse({ id: 'term-1_A' }).success).toBe(true);
      expect(TerminalCreateSchema.safeParse({ id: 'a'.repeat(64) }).success).toBe(true);
    });

    it('rejects invalid terminal ids (special chars, empty, too long)', () => {
      expect(TerminalCreateSchema.safeParse({ id: '' }).success).toBe(false);
      expect(TerminalCreateSchema.safeParse({ id: 'term..1' }).success).toBe(false);
      expect(TerminalCreateSchema.safeParse({ id: 'term 1' }).success).toBe(false);
      expect(TerminalCreateSchema.safeParse({ id: 'term/1' }).success).toBe(false);
      expect(TerminalCreateSchema.safeParse({ id: 'a'.repeat(65) }).success).toBe(false);
    });

    it('enforces cols and rows between 1 and 500', () => {
      expect(TerminalCreateSchema.safeParse({ id: 't1', cols: 0, rows: 24 }).success).toBe(false);
      expect(TerminalCreateSchema.safeParse({ id: 't1', cols: 80, rows: 0 }).success).toBe(false);
      expect(TerminalCreateSchema.safeParse({ id: 't1', cols: 501, rows: 24 }).success).toBe(false);
      expect(TerminalCreateSchema.safeParse({ id: 't1', cols: 80, rows: 501 }).success).toBe(false);
      expect(TerminalCreateSchema.safeParse({ id: 't1', cols: 80, rows: 24 }).success).toBe(true);
      expect(TerminalResizeSchema.safeParse({ id: 't1', cols: 500, rows: 500 }).success).toBe(true);
    });

    it('enforces write data max 64KB', () => {
      const data64k = 'a'.repeat(64 * 1024);
      const dataTooBig = 'a'.repeat(64 * 1024 + 1);
      expect(TerminalWriteSchema.safeParse({ id: 't1', data: data64k }).success).toBe(true);
      expect(TerminalWriteSchema.safeParse({ id: 't1', data: dataTooBig }).success).toBe(false);
    });
  });
});
