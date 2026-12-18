import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

describe('Fix 14: Logo and Brand Text Alignment', () => {
  const headerPath = path.resolve(__dirname, '../../src/components/layout/Header.tsx');
  const headerContent = fs.readFileSync(headerPath, 'utf8');

  it('header brand lockup container has flex, items-center, and gap-2', () => {
    // Brand lockup container must use flex items-center gap-2
    expect(headerContent).toMatch(/className="[^"]*flex\s+items-center\s+gap-2[^"]*"/);
  });

  it('logo image in header has block, shrink-0, and explicit dimensions without conflicting margins', () => {
    // Logo img must have block, shrink-0 (or flex-shrink-0), w-5 h-5 or explicit dimensions
    expect(headerContent).toMatch(/<img[^>]*className="[^"]*block[^"]*"/);
    expect(headerContent).toMatch(/<img[^>]*className="[^"]*shrink-0[^"]*"/);
    expect(headerContent).toMatch(/<img[^>]*className="[^"]*w-(?:5|6)\s+h-(?:5|6)[^"]*"/);
    // Must NOT have manual margin offsets like mt-1, -mt-1, mb-1
    expect(headerContent).not.toMatch(/<img[^>]*className="[^"]*(mt-|mb-)[^"]*"/);
  });

  it('brand text in header has leading-none or alignment to match vertical center', () => {
    // Text element must have leading-none or flex items-center
    expect(headerContent).toMatch(/<span[^>]*className="[^"]*(leading-none|items-center)[^"]*"/);
  });

  it('settings modal brand lockup has flex items-center and block shrink-0 image', () => {
    const settingsPath = path.resolve(__dirname, '../../src/components/settings/SettingsModal.tsx');
    const settingsContent = fs.readFileSync(settingsPath, 'utf8');

    expect(settingsContent).toMatch(/<img[^>]*XENIDE_LOGO_DATA_URL[^>]*className="[^"]*block[^"]*shrink-0[^"]*"/);
  });
});
