// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

/**
 * Universal clipboard utility for XENIDE.
 * Provides a resilient multi-tier copy fallback:
 * 1. Native Electron IPC (highest reliability, bypasses web security restrictions)
 * 2. Standard navigator.clipboard.writeText
 * 3. document.execCommand('copy') textarea fallback
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof text !== 'string') return false;

  // Tier 1: Native Electron IPC via window.xlaude
  if (typeof window !== 'undefined' && window.xlaude?.copyToClipboard) {
    try {
      const ok = await window.xlaude.copyToClipboard(text);
      if (ok) return true;
    } catch (err) {
      console.warn('Native copyToClipboard failed, falling back to navigator.clipboard:', err);
    }
  }

  // Tier 2: Browser navigator.clipboard
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (err) {
      console.warn('navigator.clipboard.writeText failed, falling back to execCommand:', err);
    }
  }

  // Tier 3: DOM execCommand fallback
  if (typeof document !== 'undefined') {
    try {
      const textArea = document.createElement('textarea');
      textArea.value = text;
      textArea.style.position = 'fixed';
      textArea.style.left = '-999999px';
      textArea.style.top = '-999999px';
      textArea.setAttribute('readonly', '');
      document.body.appendChild(textArea);
      textArea.focus();
      textArea.select();
      const success = document.execCommand('copy');
      document.body.removeChild(textArea);
      return success;
    } catch (err) {
      console.error('All clipboard operations failed:', err);
      return false;
    }
  }

  return false;
}
