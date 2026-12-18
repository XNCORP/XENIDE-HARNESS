import { vi } from 'vitest';
import * as os from 'os';
import * as path from 'path';

vi.mock('electron', () => {
  const electronMock = {
    app: {
      isPackaged: false,
      getPath: (name: string) => {
        if (name === 'userData') {
          return process.env.XLAUDE_USER_DATA_DIR || path.join(os.tmpdir(), 'xlaude-hermetic-test-userdata');
        }
        return os.tmpdir();
      },
      quit: vi.fn(),
      on: vi.fn(),
      whenReady: async () => {},
    },
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: (plainText: string) => Buffer.from('enc:' + plainText, 'utf-8'),
      decryptString: (encrypted: Buffer) => {
        const s = encrypted.toString('utf-8');
        return s.startsWith('enc:') ? s.slice(4) : s;
      },
    },
    ipcMain: {
      handle: vi.fn(),
      on: vi.fn(),
      removeHandler: vi.fn(),
    },
    ipcRenderer: {
      invoke: vi.fn(),
      on: vi.fn(() => () => {}),
      send: vi.fn(),
    },
    BrowserWindow: vi.fn().mockImplementation(() => ({
      webContents: { send: vi.fn() },
      isDestroyed: () => false,
      close: vi.fn(),
    })),
    dialog: {
      showOpenDialog: vi.fn().mockResolvedValue({ canceled: true, filePaths: [] }),
      showMessageBox: vi.fn().mockResolvedValue({ response: 0 }),
      showSaveDialog: vi.fn().mockResolvedValue({ canceled: true, filePath: undefined }),
    },
    shell: {
      openExternal: vi.fn(),
      showItemInFolder: vi.fn(),
    },
    contextBridge: {
      exposeInMainWorld: vi.fn(),
    },
  };
  return {
    ...electronMock,
    default: electronMock,
  };
});
