// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import * as monaco from 'monaco-editor/esm/vs/editor/editor.api';
import { loader } from '@monaco-editor/react';

// E1: Only the language contributions for: typescript, javascript, json, css, html, markdown, python, shell, yaml, sql, xml
import 'monaco-editor/esm/vs/languages/definitions/typescript/register.js';
import 'monaco-editor/esm/vs/languages/definitions/javascript/register.js';
import 'monaco-editor/esm/vs/language/typescript/monaco.contribution.js';
import 'monaco-editor/esm/vs/language/json/monaco.contribution.js';
import 'monaco-editor/esm/vs/languages/definitions/css/register.js';
import 'monaco-editor/esm/vs/languages/definitions/html/register.js';
import 'monaco-editor/esm/vs/languages/definitions/markdown/register.js';
import 'monaco-editor/esm/vs/languages/definitions/python/register.js';
import 'monaco-editor/esm/vs/languages/definitions/shell/register.js';
import 'monaco-editor/esm/vs/languages/definitions/yaml/register.js';
import 'monaco-editor/esm/vs/languages/definitions/sql/register.js';
import 'monaco-editor/esm/vs/languages/definitions/xml/register.js';

import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker';

// @ts-ignore
window.MonacoEnvironment = {
  getWorker(_: any, label: string) {
    if (label === 'json') return new jsonWorker();
    if (label === 'typescript' || label === 'javascript') return new tsWorker();
    return new editorWorker();
  },
};

loader.config({ monaco });
(window as any).monaco = monaco;

export function syncMonacoTheme(): 'xenide-theme' {
  if (typeof document === 'undefined') return 'xenide-theme';
  const styles = getComputedStyle(document.documentElement);
  const isLight = document.documentElement.getAttribute('data-theme-base') === 'light';
  const bg = styles.getPropertyValue('--bg-main').trim() || (isLight ? '#ffffff' : '#17171a');
  const fg = styles.getPropertyValue('--text-primary').trim() || (isLight ? '#1c1c1f' : '#ededf0');
  const muted = styles.getPropertyValue('--text-muted').trim() || '#8a8a96';
  const accent = styles.getPropertyValue('--accent').trim() || '#8b7cf6';
  const elevated = styles.getPropertyValue('--bg-elevated').trim() || bg;

  try {
    monaco.editor.defineTheme('xenide-theme', {
      base: isLight ? 'vs' : 'vs-dark',
      inherit: true,
      rules: [],
      colors: {
        'editor.background': bg,
        'editor.foreground': fg,
        'editorLineNumber.foreground': muted,
        'editorCursor.foreground': accent,
        'editor.lineHighlightBackground': elevated,
      },
    });
    monaco.editor.setTheme('xenide-theme');
  } catch {
    // Ignore in test environments without full canvas
  }
  return 'xenide-theme';
}

export function getLanguageForFile(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'ts':
    case 'tsx':
      return 'typescript';
    case 'js':
    case 'jsx':
      return 'javascript';
    case 'json':
      return 'json';
    case 'html':
      return 'html';
    case 'css':
      return 'css';
    case 'md':
    case 'markdown':
      return 'markdown';
    case 'py':
      return 'python';
    case 'sh':
    case 'bash':
      return 'shell';
    case 'yml':
    case 'yaml':
      return 'yaml';
    case 'sql':
      return 'sql';
    case 'xml':
    case 'svg':
      return 'xml';
    default:
      return 'plaintext';
  }
}

export function disposeMonacoModel(filePath: string): void {
  if (!filePath) return;
  try {
    const norm = filePath.replace(/\\/g, '/').toLowerCase();
    for (const model of monaco.editor.getModels()) {
      const uriPath = (model.uri.fsPath || model.uri.path || model.uri.toString()).replace(/\\/g, '/').toLowerCase();
      if (uriPath === norm || uriPath.endsWith(`/${norm}`) || model.uri.path === filePath) {
        model.dispose();
      }
    }
  } catch {
    // Ignore disposal errors
  }
}

export function disposeUnusedMonacoModels(keepPaths: Set<string>): void {
  try {
    const normKeep = new Set(Array.from(keepPaths).map((p) => p.replace(/\\/g, '/').toLowerCase()));
    for (const model of monaco.editor.getModels()) {
      const uriPath = (model.uri.fsPath || model.uri.path || model.uri.toString()).replace(/\\/g, '/').toLowerCase();
      let keep = false;
      for (const k of normKeep) {
        if (uriPath === k || uriPath.endsWith(`/${k}`)) {
          keep = true;
          break;
        }
      }
      if (!keep) {
        model.dispose();
      }
    }
  } catch {
    // Ignore disposal errors
  }
}

export { monaco };
