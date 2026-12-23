// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ConfigManager } from '../../electron/services/configManager';
import { ConfigSaveSchema } from '../../electron/ipc/schemas';

describe('Chat mode file access config & schema', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xenide-chat-file-access-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('defaults chatFileAccessEnabled to false and chatFileAccessMode to restricted', () => {
    const cm = new ConfigManager(tmpDir);
    const pub = cm.getPublic();
    expect(pub.chatFileAccessEnabled).toBe(false);
    expect(pub.chatFileAccessMode).toBe('restricted');
  });

  it('persists chatFileAccessEnabled and chatFileAccessMode across reloads', () => {
    const cm1 = new ConfigManager(tmpDir);
    cm1.save({ chatFileAccessEnabled: true, chatFileAccessMode: 'unrestricted' });

    const cm2 = new ConfigManager(tmpDir);
    const pub = cm2.getPublic();
    expect(pub.chatFileAccessEnabled).toBe(true);
    expect(pub.chatFileAccessMode).toBe('unrestricted');
  });

  it('validates chatFileAccessEnabled and chatFileAccessMode in ConfigSaveSchema', () => {
    expect(
      ConfigSaveSchema.safeParse({ chatFileAccessEnabled: true, chatFileAccessMode: 'restricted' }).success
    ).toBe(true);
    expect(
      ConfigSaveSchema.safeParse({ chatFileAccessEnabled: true, chatFileAccessMode: 'unrestricted' }).success
    ).toBe(true);
    expect(
      ConfigSaveSchema.safeParse({ chatFileAccessMode: 'admin' }).success
    ).toBe(false);
  });
});
