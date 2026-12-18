// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import * as crypto from 'crypto';
import { ApprovalPreview, ApprovalRequest } from '../types';

export interface ApprovalRecord {
  id: string;
  toolCallId: string;
  tool: string;
  argsHash: string;
  expiresAt: number;
  used: boolean;
  workspace: string;
  isSecret?: boolean;
  isCompound?: boolean;
  isMcp?: boolean;
  isOutside?: boolean;
  abortReason?: string;
  timer?: ReturnType<typeof setTimeout>;
  resolve?: (res: { allow: boolean; remember?: boolean; argsHash?: string }) => void;
  reject?: (err: Error) => void;
}

export interface CreateApprovalParams {
  toolCallId: string;
  tool: string;
  input: Record<string, any>;
  argsHash?: string;
  workspace: string;
  reason?: string;
  preview?: ApprovalPreview;
  isSecret?: boolean;
  isCompound?: boolean;
  isMcp?: boolean;
  isOutside?: boolean;
  ttlMs?: number;
}

export function canonicalJsonStringify(obj: any): string {
  if (obj === null || typeof obj !== 'object') {
    return JSON.stringify(obj);
  }
  if (Array.isArray(obj)) {
    return '[' + obj.map(canonicalJsonStringify).join(',') + ']';
  }
  const keys = Object.keys(obj).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJsonStringify(obj[k])).join(',') + '}';
}

export function computeArgsHash(tool: string, input: Record<string, any>): string {
  const canonical = canonicalJsonStringify({ tool, input: input || {} });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export class ApprovalManager {
  private records = new Map<string, ApprovalRecord>();
  private queue: Array<{
    record: ApprovalRecord;
    rendererPayload: ApprovalRequest;
    sendFn: (payload: ApprovalRequest) => void;
  }> = [];
  private activeId: string | null = null;

  public createRequest(params: CreateApprovalParams): {
    record: ApprovalRecord;
    rendererPayload: ApprovalRequest;
  } {
    const id = crypto.randomUUID();
    const argsHash = params.argsHash || computeArgsHash(params.tool, params.input);
    const ttl = params.ttlMs !== undefined ? params.ttlMs : 120_000; // 2 minutes default

    const record: ApprovalRecord = {
      id,
      toolCallId: params.toolCallId,
      tool: params.tool,
      argsHash,
      expiresAt: Date.now() + ttl,
      used: false,
      workspace: params.workspace,
      isSecret: Boolean(params.isSecret),
      isCompound: Boolean(params.isCompound),
      isMcp: Boolean(params.isMcp),
      isOutside: Boolean(params.isOutside),
    };

    this.records.set(id, record);

    const rendererPayload: ApprovalRequest = {
      id,
      tool: params.tool,
      preview: params.preview,
      reason: params.reason || '',
      isSecret: Boolean(params.isSecret),
      isCompound: Boolean(params.isCompound),
      isMcp: Boolean(params.isMcp),
      isOutside: Boolean(params.isOutside),
    };

    return { record, rendererPayload };
  }

  public getRecord(id: string): ApprovalRecord | undefined {
    return this.records.get(id);
  }

  public enqueueRequest(
    params: CreateApprovalParams,
    sendFn: (payload: ApprovalRequest) => void
  ): Promise<{ allow: boolean; remember?: boolean; argsHash?: string }> {
    return new Promise<{ allow: boolean; remember?: boolean; argsHash?: string }>((resolve, reject) => {
      const { record, rendererPayload } = this.createRequest(params);
      record.resolve = resolve;
      record.reject = reject;

      const ttlMs = Math.max(0, record.expiresAt - Date.now());
      record.timer = setTimeout(() => {
        if (record.used) return;
        record.used = true;
        this.records.delete(record.id);
        record.resolve?.({ allow: false, remember: false });
        if (this.activeId === record.id) {
          this.dequeueActive();
        } else {
          const idx = this.queue.findIndex((item) => item.record.id === record.id);
          if (idx !== -1) this.queue.splice(idx, 1);
        }
        this.processQueue();
      }, ttlMs);

      this.queue.push({ record, rendererPayload, sendFn });
      this.processQueue();
    });
  }

  private processQueue() {
    if (this.activeId !== null) {
      // An approval is currently active and awaiting response
      return;
    }
    if (this.queue.length === 0) {
      return;
    }

    const next = this.queue[0];
    this.activeId = next.record.id;
    try {
      next.sendFn(next.rendererPayload);
    } catch (err: any) {
      this.dequeueActive();
      next.record.reject?.(err instanceof Error ? err : new Error(String(err)));
      this.processQueue();
    }
  }

  private dequeueActive() {
    if (this.activeId !== null) {
      const idx = this.queue.findIndex((item) => item.record.id === this.activeId);
      if (idx !== -1) {
        this.queue.splice(idx, 1);
      }
      this.activeId = null;
    }
  }

  public async handleApprovalResponse(
    response: { id: string; allow: boolean; remember?: boolean },
    currentToolCall?: { tool: string; input: Record<string, any> }
  ): Promise<{ allow: boolean; remember: boolean; argsHash?: string }> {
    const record = this.records.get(response.id);
    if (!record) {
      return { allow: false, remember: false };
    }

    if (record.timer) {
      clearTimeout(record.timer);
      record.timer = undefined;
    }

    const failAndAdvance = () => {
      record.used = true;
      this.records.delete(response.id);
      const denyRes = { allow: false, remember: false, argsHash: record.argsHash };
      record.resolve?.(denyRes);
      if (this.activeId === response.id) {
        this.dequeueActive();
      } else {
        const idx = this.queue.findIndex((item) => item.record.id === response.id);
        if (idx !== -1) this.queue.splice(idx, 1);
      }
      this.processQueue();
      return denyRes;
    };

    if (record.abortReason || record.used || Date.now() > record.expiresAt) {
      return failAndAdvance();
    }

    // Only verify against currentToolCall if explicitly provided; never self-compare stored record inputs
    if (currentToolCall) {
      const currentHash = computeArgsHash(currentToolCall.tool, currentToolCall.input);
      if (currentHash !== record.argsHash) {
        return failAndAdvance();
      }
    }

    // Mark used immediately and delete record
    record.used = true;
    this.records.delete(response.id);

    // Determine if remembering is allowed
    const canRemember =
      !record.isSecret &&
      !record.isCompound &&
      !record.isMcp &&
      !record.isOutside &&
      record.tool !== 'install_skill';

    const remember = Boolean(response.remember && canRemember);
    const result = { allow: response.allow, remember, argsHash: record.argsHash };

    if (record.resolve) {
      record.resolve(result);
    }
    if (this.activeId === response.id) {
      this.dequeueActive();
    } else {
      const idx = this.queue.findIndex((item) => item.record.id === response.id);
      if (idx !== -1) this.queue.splice(idx, 1);
    }
    this.processQueue();

    return result;
  }

  public abortAll(reason = 'aborted') {
    const err = new Error(reason);
    for (const item of this.queue) {
      if (item.record.timer) {
        clearTimeout(item.record.timer);
        item.record.timer = undefined;
      }
      item.record.used = true;
      item.record.abortReason = reason;
      item.record.reject?.(err);
    }
    this.queue = [];
    this.activeId = null;

    for (const [id, record] of this.records.entries()) {
      if (record.timer) {
        clearTimeout(record.timer);
        record.timer = undefined;
      }
      if (!record.used) {
        record.used = true;
        record.abortReason = reason;
        record.reject?.(err);
      }
      this.records.delete(id);
    }
  }

  public clear() {
    this.abortAll('cleared');
    this.records.clear();
  }
}
