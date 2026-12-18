// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { createLowlight } from 'lowlight';
import typescript from 'highlight.js/lib/languages/typescript';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import css from 'highlight.js/lib/languages/css';
import xml from 'highlight.js/lib/languages/xml';
import markdown from 'highlight.js/lib/languages/markdown';
import python from 'highlight.js/lib/languages/python';
import bash from 'highlight.js/lib/languages/bash';
import yaml from 'highlight.js/lib/languages/yaml';
import sql from 'highlight.js/lib/languages/sql';
import diff from 'highlight.js/lib/languages/diff';
import go from 'highlight.js/lib/languages/go';
import rust from 'highlight.js/lib/languages/rust';
import cpp from 'highlight.js/lib/languages/cpp';
import powershell from 'highlight.js/lib/languages/powershell';
import ini from 'highlight.js/lib/languages/ini';

const lowlight = createLowlight({
  typescript,
  javascript,
  json,
  css,
  xml,
  markdown,
  python,
  bash,
  yaml,
  sql,
  diff,
  go,
  rust,
  cpp,
  powershell,
  ini,
});

lowlight.registerAlias({
  typescript: ['ts', 'tsx'],
  javascript: ['js', 'jsx'],
  xml: ['html', 'svg'],
  bash: ['sh', 'shell', 'zsh'],
  yaml: ['yml'],
  markdown: ['md'],
  powershell: ['ps1', 'pwsh'],
  cpp: ['c', 'cc', 'h', 'hpp', 'c++'],
  ini: ['toml'],
});

function nodeToText(node: any): string {
  if (!node) return '';
  if (typeof node.value === 'string') return node.value;
  if (Array.isArray(node.children)) return node.children.map(nodeToText).join('');
  return '';
}

function getLangFromClassName(className: unknown): string | false | undefined {
  if (!Array.isArray(className)) return undefined;
  let lang: string | undefined;
  for (const item of className) {
    const val = String(item);
    if (val === 'no-highlight' || val === 'nohighlight') return false;
    if (!lang && val.startsWith('lang-')) lang = val.slice(5);
    if (!lang && val.startsWith('language-')) lang = val.slice(9);
  }
  return lang;
}

function walkHast(node: any, parent: any): void {
  if (!node || typeof node !== 'object') return;
  if (
    node.type === 'element' &&
    node.tagName === 'code' &&
    parent &&
    parent.type === 'element' &&
    parent.tagName === 'pre'
  ) {
    const lang = getLangFromClassName(node.properties?.className);
    if (lang && lang !== (false as any) && lowlight.registered(lang)) {
      const classes = Array.isArray(node.properties?.className) ? [...node.properties.className] : [];
      if (!classes.includes('hljs')) classes.unshift('hljs');
      node.properties = { ...(node.properties || {}), className: classes };
      try {
        const res = lowlight.highlight(lang, nodeToText(node), { prefix: 'hljs-' });
        if (Array.isArray(res.children) && res.children.length > 0) {
          node.children = res.children;
        }
      } catch {
        // Ignore unknown/invalid syntax highlighting and render raw text safely
      }
    }
    return;
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      walkHast(child, node);
    }
  }
}

export function highlightToHast(lang: string, code: string): any[] | null {
  if (!lang || !lowlight.registered(lang)) return null;
  try {
    const res = lowlight.highlight(lang, code, { prefix: 'hljs-' });
    return Array.isArray(res.children) && res.children.length > 0 ? res.children : null;
  } catch {
    return null;
  }
}

export function rehypeHighlightSubset() {
  return function transform(tree: any) {
    walkHast(tree, null);
  };
}
