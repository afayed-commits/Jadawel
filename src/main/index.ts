import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { ProjectStorage } from './storage';
import { setupAutoUpdater } from './updater';
import { parseTimetableXml } from '../core/timetableXml';
import seedData from './seed.json';

const isDev = !app.isPackaged;
let mainWindow: BrowserWindow | null = null;
let storage: ProjectStorage;

app.setName('Jadawel');

// Render native form controls (time inputs) in 24-hour format, matching the
// Arabic UI's 24-hour period model instead of the OS's AM/PM preference.
app.commandLine.appendSwitch('lang', 'en-GB');

// Allow isolated test runs without touching the user's real data directory.
// The portable build also keeps its data next to the executable.
const dataDirOverride =
  process.env['JADAWEL_USER_DATA'] ||
  (process.env['PORTABLE_EXECUTABLE_DIR']
    ? path.join(process.env['PORTABLE_EXECUTABLE_DIR'], 'Jadawel-Data')
    : null);
if (dataDirOverride) {
  fs.mkdirSync(dataDirOverride, { recursive: true });
  app.setPath('userData', dataDirOverride);
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    frame: false,
    backgroundColor: '#0b1514',
    title: 'جداول — منصة الجدول المدرسي',
    icon: path.join(__dirname, '../../build/icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false
    }
  });

  Menu.setApplicationMenu(null);
  mainWindow.setMenuBarVisibility(false);

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('maximize', () => mainWindow?.webContents.send('window:maximized', true));
  mainWindow.on('unmaximize', () => mainWindow?.webContents.send('window:maximized', false));

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const current = mainWindow?.webContents.getURL() ?? '';
    if (url !== current) event.preventDefault();
  });

  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL']);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  setupAutoUpdater(mainWindow);
}

function registerIpc(): void {
  ipcMain.handle('project:load', () => {
    const result = storage.load();
    return {
      ...result,
      dataDir: storage.root,
      version: app.getVersion()
    };
  });

  ipcMain.handle('project:save', (_event, raw: unknown) => {
    return storage.save(raw);
  });

  ipcMain.handle('backup:create', (_event, raw: unknown, label?: string) => {
    return storage.createBackup(raw, label || 'نسخة يدوية');
  });

  ipcMain.handle('backup:list', () => storage.list());

  ipcMain.handle('backup:restore', (_event, fileName: string) => {
    const project = storage.restore(fileName);
    return { project, savedAt: new Date().toISOString() };
  });

  ipcMain.handle('backup:delete', (_event, fileName: string) => {
    return storage.deleteBackup(fileName);
  });

  ipcMain.handle('backup:openFolder', async () => {
    storage.ensure();
    await shell.openPath(storage.backupsDir);
    return storage.backupsDir;
  });

  ipcMain.handle('data:openFolder', async () => {
    await shell.openPath(storage.root);
    return storage.root;
  });

  ipcMain.handle('app:openContact', async (_event, target: unknown) => {
    if (typeof target !== 'string' || !/^(mailto:|tel:)/i.test(target)) {
      return false;
    }
    try {
      await shell.openExternal(target);
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle(
    'dialog:export',
    async (
      _event,
      payload: {
        content: string;
        defaultName: string;
        filters: { name: string; extensions: string[] }[];
      }
    ) => {
      if (!mainWindow) return { canceled: true };
      const result = await dialog.showSaveDialog(mainWindow, {
        title: 'حفظ الملف',
        defaultPath: path.join(app.getPath('documents'), payload.defaultName),
        filters: payload.filters
      });
      if (result.canceled || !result.filePath) return { canceled: true };
      storage.writeExport(result.filePath, payload.content);
      return { canceled: false, filePath: result.filePath };
    }
  );

  ipcMain.handle('dialog:importProject', async () => {
    if (!mainWindow) return { canceled: true };
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'استيراد مشروع جدول',
      properties: ['openFile'],
      filters: [
        { name: 'مشروع جداول', extensions: ['json'] },
        { name: 'كل الملفات', extensions: ['*'] }
      ]
    });
    if (result.canceled || !result.filePaths[0]) return { canceled: true };
    const project = storage.readProjectFile(result.filePaths[0]);
    return { canceled: false, project, filePath: result.filePaths[0] };
  });

  ipcMain.handle('dialog:importTimetableXml', async () => {
    if (!mainWindow) return { canceled: true };
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'استيراد بيانات XML للجداول',
      properties: ['openFile'],
      filters: [
        { name: 'تصدير XML للجداول', extensions: ['xml'] },
        { name: 'كل الملفات', extensions: ['*'] }
      ]
    });
    if (result.canceled || !result.filePaths[0]) return { canceled: true };
    const filePath = result.filePaths[0];
    try {
      const parsed = parseTimetableXml(fs.readFileSync(filePath), path.basename(filePath));
      return {
        canceled: false,
        project: parsed.project,
        report: parsed.report,
        filePath
      };
    } catch (error) {
      return {
        canceled: false,
        filePath,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  });

  ipcMain.handle('window:minimize', () => mainWindow?.minimize());
  ipcMain.handle('window:toggleMaximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
    return mainWindow.isMaximized();
  });
  ipcMain.handle('window:close', () => mainWindow?.close());
  ipcMain.handle('window:isMaximized', () => mainWindow?.isMaximized() ?? false);

  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    dataDir: storage.root,
    platform: process.platform,
    isPackaged: app.isPackaged
  }));

  ipcMain.handle('app:revealFile', (_event, target: string) => {
    shell.showItemInFolder(target);
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    storage = new ProjectStorage(app.getPath('userData'), seedData, app.getVersion());
    storage.ensure();
    registerIpc();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

process.on('uncaughtException', (error) => {
  try {
    const root = app.getPath('userData');
    fs.mkdirSync(root, { recursive: true });
    fs.appendFileSync(
      path.join(root, 'error.log'),
      `${new Date().toISOString()} ${error.stack ?? error.message}\n`,
      'utf8'
    );
  } catch {
    /* ignore */
  }
});
