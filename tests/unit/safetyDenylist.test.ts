import { describe, it, expect } from 'vitest';
import { isCommandBlockedBySafety } from '../../electron/agent/agentEngine';
import { isSecretPath as isSecretFile } from '../../electron/agent/permissionPolicy';

describe('Safety Denylist & Secret Files', () => {
  describe('Dangerous Commands', () => {
    it('blocks dangerous root deletion commands', () => {
      expect(isCommandBlockedBySafety('rm -rf /')).toBe(true);
      expect(isCommandBlockedBySafety('rm -fr /*')).toBe(true);
      expect(isCommandBlockedBySafety('rm -r -f /')).toBe(true);
      expect(isCommandBlockedBySafety('rm -rf ~')).toBe(true);
      expect(isCommandBlockedBySafety('rm -rf *')).toBe(true);
      expect(isCommandBlockedBySafety('echo hello; rm -rf /')).toBe(true);
      expect(isCommandBlockedBySafety('git status && del /s /q /f c:\\')).toBe(true);
    });

    it('blocks Windows drive wipe commands', () => {
      expect(isCommandBlockedBySafety('format c:')).toBe(true);
      expect(isCommandBlockedBySafety('format.com d:')).toBe(true);
      expect(isCommandBlockedBySafety('del /s /q /f c:\\')).toBe(true);
      expect(isCommandBlockedBySafety('rmdir /s /q c:\\')).toBe(true);
      expect(isCommandBlockedBySafety('Remove-Item C:\\ -Recurse -Force')).toBe(true);
    });

    it('blocks destructive git force push', () => {
      expect(isCommandBlockedBySafety('git push origin master --force')).toBe(true);
      expect(isCommandBlockedBySafety('git push -f')).toBe(true);
      expect(isCommandBlockedBySafety('git push origin main --force-with-lease')).toBe(true);
    });

    it('allows benign commands', () => {
      expect(isCommandBlockedBySafety('npm test')).toBe(false);
      expect(isCommandBlockedBySafety('git status')).toBe(false);
      expect(isCommandBlockedBySafety('ls -la')).toBe(false);
      expect(isCommandBlockedBySafety('rm -rf dist')).toBe(false);
      expect(isCommandBlockedBySafety('cat package.json')).toBe(false);
    });
  });

  describe('Secret Files Detection', () => {
    it('detects .env and env variants', () => {
      expect(isSecretFile('.env')).toBe(true);
      expect(isSecretFile('.env.local')).toBe(true);
      expect(isSecretFile('.env.production')).toBe(true);
      expect(isSecretFile('config/.env')).toBe(true);
    });

    it('detects keys, certificates, and credentials', () => {
      expect(isSecretFile('server.key')).toBe(true);
      expect(isSecretFile('cert.pem')).toBe(true);
      expect(isSecretFile('id_rsa')).toBe(true);
      expect(isSecretFile('id_rsa.pub')).toBe(true);
      expect(isSecretFile('.npmrc')).toBe(true);
      expect(isSecretFile('.git/config')).toBe(true);
    });

    it('allows standard source files', () => {
      expect(isSecretFile('src/index.ts')).toBe(false);
      expect(isSecretFile('package.json')).toBe(false);
      expect(isSecretFile('README.md')).toBe(false);
    });
  });
});
