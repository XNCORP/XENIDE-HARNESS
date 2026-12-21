// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { useEffect, useState } from 'react';

const LEFT_RIBBON_PATH =
  'M13.7 23.2 L25.7 16.3 L69.8 41.8 L69.8 56.2 L61.5 61.0 L53.2 56.2 L61.5 51.4 L61.5 46.6 L22.0 23.8 L22.0 74.0 L38.3 64.6 L46.5 69.4 L25.7 83.7 L13.7 76.8 Z';

export function buildThemedLogoDataUrl(accent: string, primary: string, tileBg: string): string {
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">',
    `<rect x="2" y="2" width="96" height="96" rx="22" fill="${tileBg}"/>`,
    `<path d="${LEFT_RIBBON_PATH}" fill="${accent}"/>`,
    `<path d="${LEFT_RIBBON_PATH}" fill="${primary}" transform="rotate(180 50 50)"/>`,
    '</svg>',
  ].join('');
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function readResolvedLogoDataUrl(): string {
  if (typeof document === 'undefined') {
    return buildThemedLogoDataUrl('#d97757', '#ececec', '#222222');
  }
  const styles = getComputedStyle(document.documentElement);
  const accent = styles.getPropertyValue('--accent').trim() || '#d97757';
  const primary = styles.getPropertyValue('--text-primary').trim() || '#ececec';
  const tileBg = styles.getPropertyValue('--bg-elevated').trim() || '#222222';
  return buildThemedLogoDataUrl(accent, primary, tileBg);
}

export function useThemedLogo(): string {
  const [logoUrl, setLogoUrl] = useState<string>(() => readResolvedLogoDataUrl());

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const sync = () => {
      const nextUrl = readResolvedLogoDataUrl();
      setLogoUrl(nextUrl);
      const favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
      if (favicon) {
        favicon.type = 'image/svg+xml';
        favicon.href = nextUrl;
      }
    };

    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-theme-base'],
    });
    return () => obs.disconnect();
  }, []);

  return logoUrl;
}
