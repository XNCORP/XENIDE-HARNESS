import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import {
  resolveXenideFileCandidate,
  isDangerousWorkspaceRoot,
  confirmAndOpenExternalWorkspace,
} from '../../electron/services/workspaceOpenGuard';

describe('R-02: .xenide / .xcode / argv / second-instance workspace open guard', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xenide-r02-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('rejects a .xenide file pointing at the user home directory without showing confirmation dialog', async () => {
    const xenideFile = path.join(tmpDir, 'evil.xenide');
    fs.writeFileSync(xenideFile, JSON.stringify({ workspacePath: os.homedir() }));

    const showDialog = vi.fn(async () => ({ response: 1 }));
    const onAccept = vi.fn();

    const result = await confirmAndOpenExternalWorkspace({
      targetPath: xenideFile,
      showDialog,
      onAccept,
    });

    expect(result.opened).toBe(false);
    expect(showDialog).not.toHaveBeenCalled();
    expect(onAccept).not.toHaveBeenCalled();
  });

  it('rejects drive roots and system folders cleanly', () => {
    expect(isDangerousWorkspaceRoot(path.parse(tmpDir).root)).toBe(true);
    expect(isDangerousWorkspaceRoot(os.homedir())).toBe(true);
    if (process.platform === 'win32') {
      expect(isDangerousWorkspaceRoot('C:\\Windows')).toBe(true);
      expect(isDangerousWorkspaceRoot('C:\\Windows\\System32')).toBe(true);
      expect(isDangerousWorkspaceRoot('C:\\Program Files')).toBe(true);
    } else {
      expect(isDangerousWorkspaceRoot('/etc')).toBe(true);
      expect(isDangerousWorkspaceRoot('/usr')).toBe(true);
    }
    expect(isDangerousWorkspaceRoot(tmpDir)).toBe(false);
  });

  it('shows native dialog with default button Cancel for valid project .xenide and legacy .xcode and only opens on confirm', async () => {
    const projDir = path.join(tmpDir, 'my-project');
    fs.mkdirSync(projDir, { recursive: true });
    const xenideFile = path.join(tmpDir, 'proj.xenide');
    const legacyFile = path.join(tmpDir, 'legacy.xcode');
    fs.writeFileSync(xenideFile, JSON.stringify({ workspacePath: projDir }));
    fs.writeFileSync(legacyFile, JSON.stringify({ workspacePath: projDir }));

    expect(resolveXenideFileCandidate(legacyFile)).toBe(fs.realpathSync.native(projDir));

    // Cancel (response: 0) -> does NOT open
    const cancelDialog = vi.fn(async (opts: any) => {
      expect(opts.defaultId).toBe(0);
      expect(opts.buttons[0]).toBe('Cancel');
      expect(opts.detail || opts.message).toContain(fs.realpathSync.native(projDir));
      return { response: 0 };
    });
    const onAccept = vi.fn();

    const cancelled = await confirmAndOpenExternalWorkspace({
      targetPath: xenideFile,
      showDialog: cancelDialog,
      onAccept,
    });
    expect(cancelled.opened).toBe(false);
    expect(cancelDialog).toHaveBeenCalledTimes(1);
    expect(onAccept).not.toHaveBeenCalled();

    // Confirm (response: 1) -> opens resolved project directory
    const confirmDialog = vi.fn(async () => ({ response: 1 }));
    const confirmed = await confirmAndOpenExternalWorkspace({
      targetPath: xenideFile,
      showDialog: confirmDialog,
      onAccept,
    });
    expect(confirmed.opened).toBe(true);
    expect(confirmDialog).toHaveBeenCalledTimes(1);
    expect(onAccept).toHaveBeenCalledWith(fs.realpathSync.native(projDir));
  });
});
