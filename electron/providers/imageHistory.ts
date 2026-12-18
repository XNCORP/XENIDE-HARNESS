// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

export function pruneImageHistory<T extends { role: string; content: any }>(
  messages: T[],
  keepImages: boolean = false
): T[] {
  if (keepImages) {
    return messages;
  }

  const userIndices: number[] = [];
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user') {
      userIndices.push(i);
    }
  }

  const keptUserIndices = new Set(userIndices.slice(0, 4));

  return messages.map((msg, idx) => {
    if (msg.role === 'user' && !keptUserIndices.has(idx)) {
      if (Array.isArray(msg.content)) {
        const pruned = msg.content.map((p: any) => {
          if (p && p.type === 'image') {
            return { type: 'text', text: '[image omitted]' };
          }
          return p;
        });
        return { ...msg, content: pruned };
      }
    }
    return msg;
  });
}
