// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { BrowserWindow } from 'electron';
import * as fs from 'fs';
import { guardedHandle } from './senderGuard';
import { SkillManager } from '../services/skillManager';
import { SkillInstallSchema, SkillDeleteSchema } from './schemas';
import { pathsEqual } from '../agent/agentEngine';

function resolveAuthorizedWorkspace(requested: unknown, getActiveWorkspacePath: () => string | null): string | undefined {
  const active = getActiveWorkspacePath();
  if (requested === undefined || requested === null || requested === '') {
    return active || undefined;
  }
  if (typeof requested !== 'string') {
    throw new Error('Invalid workspacePath payload');
  }
  if (!active) {
    throw new Error('Access denied: no active workspace selected.');
  }
  try {
    const realReq = fs.realpathSync.native(requested);
    const realAct = fs.realpathSync.native(active);
    if (!pathsEqual(realReq, realAct)) {
      throw new Error('Access denied: workspacePath does not match active workspace.');
    }
    return realAct;
  } catch (err: any) {
    if (err?.message?.startsWith('Access denied')) throw err;
    throw new Error('Access denied: invalid workspacePath.');
  }
}

export function registerSkillsIpc(
  getActiveWorkspacePath: () => string | null,
  getMainWindow: () => BrowserWindow | null = () => null
) {
  guardedHandle('skills:list', getMainWindow, async (_, workspacePath?: unknown) => {
    if (workspacePath !== undefined && workspacePath !== null && typeof workspacePath !== 'string') {
      throw new Error('Invalid skills:list payload');
    }
    const ws = resolveAuthorizedWorkspace(workspacePath, getActiveWorkspacePath);
    return SkillManager.listSkills(ws);
  });

  guardedHandle('skills:install', getMainWindow, async (_, params: unknown) => {
    const parsed = SkillInstallSchema.safeParse(params);
    if (!parsed.success) {
      throw new Error('Invalid skills:install payload');
    }
    const ws = parsed.data.global ? undefined : resolveAuthorizedWorkspace(parsed.data.workspacePath, getActiveWorkspacePath);
    return SkillManager.installSkill({
      url: parsed.data.url,
      workspacePath: ws,
      global: parsed.data.global,
    });
  });

  guardedHandle('skills:delete', getMainWindow, async (_, params: unknown) => {
    const parsed = SkillDeleteSchema.safeParse(params);
    if (!parsed.success) {
      throw new Error('Invalid skills:delete payload');
    }
    const ws = parsed.data.global ? undefined : resolveAuthorizedWorkspace(parsed.data.workspacePath, getActiveWorkspacePath);
    return SkillManager.deleteSkill({
      name: parsed.data.name,
      workspacePath: ws,
      global: parsed.data.global,
    });
  });
}
