import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { ThreadManager, migrateMarkdownImagesToParts } from '../../electron/services/threadManager';
import { mapOpenAIMessages } from '../../electron/providers/openai';
import { normalizeAnthropicMessages, pruneImageHistory } from '../../electron/providers/anthropic';
import { ChatMessagePayload } from '../../electron/services/aiClient';
import { ContentPart, ThreadData } from '../../shared/types';

describe('SECTION C: Images and Anthropic Normalization', () => {
  let tmpUserData: string;

  beforeEach(() => {
    tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'xlaude-sectionC-test-'));
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpUserData, { recursive: true, force: true });
    } catch {}
  });

  describe('C3: OpenAI and Anthropic Mapping of Image Parts', () => {
    it('OpenAI provider maps image parts to image_url', () => {
      const messages: ChatMessagePayload[] = [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Here is an image' },
            { type: 'image', mediaType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk' },
          ],
        },
      ];

      const mapped = mapOpenAIMessages(messages);
      expect(mapped).toHaveLength(1);
      expect(mapped[0].role).toBe('user');
      expect(Array.isArray(mapped[0].content)).toBe(true);
      expect(mapped[0].content[0]).toEqual({ type: 'text', text: 'Here is an image' });
      expect(mapped[0].content[1]).toEqual({
        type: 'image_url',
        image_url: {
          url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk',
        },
      });
    });

    it('Anthropic provider maps image parts to source { type: base64, media_type, data }', () => {
      const messages: ChatMessagePayload[] = [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Analyze this photo' },
            { type: 'image', mediaType: 'image/jpeg', data: '/9j/4AAQSkZJRgABAQEASABIAAD' },
          ],
        },
      ];

      const result = normalizeAnthropicMessages(messages);
      expect(result.messages).toHaveLength(1);
      expect(result.messages[0].role).toBe('user');
      expect(result.messages[0].content).toEqual([
        { type: 'text', text: 'Analyze this photo' },
        {
          type: 'image',
          source: {
            type: 'base64',
            media_type: 'image/jpeg',
            data: '/9j/4AAQSkZJRgABAQEASABIAAD',
          },
        },
      ]);
    });
  });

  describe('C4: Image History Pruning', () => {
    it('replaces image parts older than the last 4 user turns with [image omitted]', () => {
      const createTurn = (num: number, hasImage: boolean): ChatMessagePayload => ({
        role: 'user',
        content: hasImage
          ? [
              { type: 'text', text: `Turn ${num}` },
              { type: 'image', mediaType: 'image/png', data: `data_${num}` },
            ]
          : `Turn ${num}`,
      });

      const messages: ChatMessagePayload[] = [
        createTurn(1, true), // user 1 (oldest, should be pruned)
        { role: 'assistant', content: 'Reply 1' },
        createTurn(2, true), // user 2 (should be pruned)
        { role: 'assistant', content: 'Reply 2' },
        createTurn(3, true), // user 3 (kept)
        { role: 'assistant', content: 'Reply 3' },
        createTurn(4, true), // user 4 (kept)
        { role: 'assistant', content: 'Reply 4' },
        createTurn(5, true), // user 5 (kept)
        { role: 'assistant', content: 'Reply 5' },
        createTurn(6, true), // user 6 (most recent, kept)
      ];

      const pruned = pruneImageHistory(messages, false);

      // User turn 1 (index 0) - image should be omitted
      const parts1 = pruned[0].content as ContentPart[];
      expect(parts1[1]).toEqual({ type: 'text', text: '[image omitted]' });

      // User turn 2 (index 2) - image should be omitted
      const parts2 = pruned[2].content as ContentPart[];
      expect(parts2[1]).toEqual({ type: 'text', text: '[image omitted]' });

      // User turns 3, 4, 5, 6 - images must be preserved
      const parts3 = pruned[4].content as ContentPart[];
      expect(parts3[1]).toEqual({ type: 'image', mediaType: 'image/png', data: 'data_3' });

      const parts6 = pruned[10].content as ContentPart[];
      expect(parts6[1]).toEqual({ type: 'image', mediaType: 'image/png', data: 'data_6' });
    });

    it('keeps all images when keepImagesInHistory is true', () => {
      const messages: ChatMessagePayload[] = [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Turn 1' },
            { type: 'image', mediaType: 'image/png', data: 'data_1' },
          ],
        },
        { role: 'assistant', content: 'Reply 1' },
        { role: 'user', content: 'Turn 2' },
        { role: 'user', content: 'Turn 3' },
        { role: 'user', content: 'Turn 4' },
        { role: 'user', content: 'Turn 5' },
        { role: 'user', content: 'Turn 6' },
      ];

      const kept = pruneImageHistory(messages, true);
      const parts1 = kept[0].content as ContentPart[];
      expect(parts1[1]).toEqual({ type: 'image', mediaType: 'image/png', data: 'data_1' });
    });
  });

  describe('C5: Anthropic Message Normalization Cases', () => {
    it('two parallel tool calls: all tool_result blocks go into ONE user message (tool_results first)', () => {
      const messages: ChatMessagePayload[] = [
        { role: 'user', content: 'Fetch both files' },
        {
          role: 'assistant',
          content: '',
          tool_calls: [
            {
              id: 'call_1',
              type: 'function',
              function: { name: 'read_file', arguments: JSON.stringify({ path: 'a.txt' }) },
            },
            {
              id: 'call_2',
              type: 'function',
              function: { name: 'read_file', arguments: JSON.stringify({ path: 'b.txt' }) },
            },
          ],
        },
        { role: 'tool', tool_call_id: 'call_1', content: 'content of a.txt' },
        { role: 'tool', tool_call_id: 'call_2', content: 'content of b.txt' },
      ];

      const result = normalizeAnthropicMessages(messages);

      expect(result.messages).toHaveLength(3);
      // Turn 0: User initial query
      expect(result.messages[0].role).toBe('user');
      // Turn 1: Assistant with both tool_use blocks
      expect(result.messages[1].role).toBe('assistant');
      expect(result.messages[1].content).toEqual([
        {
          type: 'tool_use',
          id: 'call_1',
          name: 'read_file',
          input: { path: 'a.txt' },
        },
        {
          type: 'tool_use',
          id: 'call_2',
          name: 'read_file',
          input: { path: 'b.txt' },
        },
      ]);
      // Turn 2: Exactly ONE user message containing BOTH tool_results
      expect(result.messages[2].role).toBe('user');
      expect(result.messages[2].content).toEqual([
        {
          type: 'tool_result',
          tool_use_id: 'call_1',
          content: 'content of a.txt',
        },
        {
          type: 'tool_result',
          tool_use_id: 'call_2',
          content: 'content of b.txt',
        },
      ]);
    });

    it('two consecutive user turns: merged into one user message', () => {
      const messages: ChatMessagePayload[] = [
        { role: 'user', content: 'Hello there' },
        { role: 'user', content: 'How are you today?' },
      ];

      const result = normalizeAnthropicMessages(messages);

      expect(result.messages).toHaveLength(1);
      expect(result.messages[0].role).toBe('user');
      expect(result.messages[0].content).toEqual([
        { type: 'text', text: 'Hello there' },
        { type: 'text', text: 'How are you today?' },
      ]);
    });

    it('assistant with empty content plus tool_calls: drops empty text block', () => {
      const messages: ChatMessagePayload[] = [
        { role: 'user', content: 'List files' },
        {
          role: 'assistant',
          content: '',
          tool_calls: [
            {
              id: 'call_1',
              type: 'function',
              function: { name: 'list_directory', arguments: '{}' },
            },
          ],
        },
        { role: 'tool', tool_call_id: 'call_1', content: 'file1.txt' },
      ];

      const result = normalizeAnthropicMessages(messages);

      expect(result.messages[1].role).toBe('assistant');
      // Must NOT contain empty text block { type: 'text', text: '' }
      expect(result.messages[1].content).toHaveLength(1);
      expect(result.messages[1].content[0].type).toBe('tool_use');
      expect(result.messages[1].content[0].id).toBe('call_1');
    });

    it('missing tool result: automatically inserts [no result]', () => {
      const messages: ChatMessagePayload[] = [
        { role: 'user', content: 'Run tasks' },
        {
          role: 'assistant',
          content: 'Executing...',
          tool_calls: [
            {
              id: 'call_alpha',
              type: 'function',
              function: { name: 'task_a', arguments: '{}' },
            },
            {
              id: 'call_beta',
              type: 'function',
              function: { name: 'task_b', arguments: '{}' },
            },
          ],
        },
        // Only call_alpha returns; call_beta is missing
        { role: 'tool', tool_call_id: 'call_alpha', content: 'Task A succeeded' },
        { role: 'user', content: 'What is next?' },
      ];

      const result = normalizeAnthropicMessages(messages);

      const userResponseTurn = result.messages[2];
      expect(userResponseTurn.role).toBe('user');

      // Tool results must be first, and missing call_beta must have [no result]
      expect(userResponseTurn.content[0]).toEqual({
        type: 'tool_result',
        tool_use_id: 'call_alpha',
        content: 'Task A succeeded',
      });
      expect(userResponseTurn.content[1]).toEqual({
        type: 'tool_result',
        tool_use_id: 'call_beta',
        content: '[no result]',
      });
      // Followed by user text
      expect(userResponseTurn.content[2]).toEqual({
        type: 'text',
        text: 'What is next?',
      });
    });

    it('first message must be user: prepends user message if starting with assistant', () => {
      const messages: ChatMessagePayload[] = [
        { role: 'assistant', content: 'Hello human!' },
      ];

      const result = normalizeAnthropicMessages(messages);
      expect(result.messages[0].role).toBe('user');
      expect(result.messages[1].role).toBe('assistant');
    });
  });

  describe('C1: ThreadManager Image Parts and Idempotent Migration', () => {
    it('migrates markdown data URLs into ContentPart[]', () => {
      const rawMarkdown = 'Here is the diagram:\n\n![diagram.png](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk)\n\nWhat do you think?';
      const parts = migrateMarkdownImagesToParts(rawMarkdown);

      expect(Array.isArray(parts)).toBe(true);
      const arr = parts as ContentPart[];
      expect(arr).toHaveLength(3);
      expect(arr[0]).toEqual({ type: 'text', text: 'Here is the diagram:' });
      expect(arr[1]).toEqual({
        type: 'image',
        mediaType: 'image/png',
        data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk',
      });
      expect(arr[2]).toEqual({ type: 'text', text: 'What do you think?' });

      // Idempotency: running again on parts returns the same parts
      const idempotent = migrateMarkdownImagesToParts(arr);
      expect(idempotent).toBe(arr);
    });

    it('loads and migrates legacy thread with markdown images, then saves and re-reads idempotently', async () => {
      const tm = new ThreadManager(tmpUserData);
      const legacyThread: ThreadData = {
        id: 'thread-mig-1',
        title: 'Legacy Thread',
        messages: [
          {
            id: 'm1',
            role: 'user',
            content: 'Look at this photo: ![cat.jpg](data:image/jpeg;base64,1234567890)',
            timestamp: Date.now(),
          },
        ],
      };

      // Write directly to disk as raw legacy JSON
      const threadPath = path.join(tmpUserData, 'threads', 'thread-mig-1.json');
      fs.mkdirSync(path.dirname(threadPath), { recursive: true });
      fs.writeFileSync(threadPath, JSON.stringify(legacyThread, null, 2), 'utf8');

      // Load via ThreadManager
      const loaded = await tm.getThread('thread-mig-1');
      expect(loaded).not.toBeNull();
      const content = loaded!.messages[0].content;
      expect(Array.isArray(content)).toBe(true);
      const parts = content as ContentPart[];
      expect(parts[0]).toEqual({ type: 'text', text: 'Look at this photo:' });
      expect(parts[1]).toEqual({ type: 'image', mediaType: 'image/jpeg', data: '1234567890' });

      // Save it back with parts
      await tm.saveThread(loaded!);

      // Reload
      const reloaded = await tm.getThread('thread-mig-1');
      expect(reloaded!.messages[0].content).toEqual(parts);
    });

    it('rejects saving a thread that exceeds the 20MB limit', async () => {
      const tm = new ThreadManager(tmpUserData);
      const largeText = 'A'.repeat(21 * 1024 * 1024); // 21MB non-image text

      const hugeThread: ThreadData = {
        id: 'thread-huge',
        title: 'Huge Thread',
        messages: [
          {
            id: 'm1',
            role: 'user',
            content: largeText,
            timestamp: Date.now(),
          },
        ],
      };

      await expect(tm.saveThread(hugeThread)).rejects.toThrow(/20MB/);
    });
  });
});
