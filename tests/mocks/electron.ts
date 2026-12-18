import * as os from 'os';
import * as path from 'path';

export const app = {
  isPackaged: false,
  getPath: (name: string) => {
    if (name === 'userData') {
      return process.env.XLAUDE_USER_DATA_DIR || path.join(os.tmpdir(), 'xlaude-hermetic-test-userdata');
    }
    return os.tmpdir();
  },
  quit: () => {},
  on: () => {},
  whenReady: async () => {},
};

export const safeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (plainText: string) => Buffer.from('enc:' + plainText, 'utf-8'),
  decryptString: (encrypted: Buffer) => {
    const s = encrypted.toString('utf-8');
    return s.startsWith('enc:') ? s.slice(4) : s;
  },
};

export const ipcMain = {
  handle: () => {},
  on: () => {},
  removeHandler: () => {},
};

export const ipcRenderer = {
  invoke: async () => {},
  on: () => () => {},
  send: () => {},
};

export class BrowserWindow {
  webContents = {
    send: () => {},
  };
  isDestroyed = () => false;
  close = () => {};
  loadURL = async () => {};
  loadFile = async () => {};
}

export const dialog = {
  showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
  showMessageBox: async () => ({ response: 0 }),
  showSaveDialog: async () => ({ canceled: true, filePath: undefined }),
};

export const shell = {
  openExternal: async () => {},
  showItemInFolder: () => {},
};

export const contextBridge = {
  exposeInMainWorld: () => {},
};

export default {
  app,
  safeStorage,
  ipcMain,
  ipcRenderer,
  BrowserWindow,
  dialog,
  shell,
  contextBridge,
};
