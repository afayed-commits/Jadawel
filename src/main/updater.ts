import { app, BrowserWindow, dialog } from 'electron';
import { autoUpdater } from 'electron-updater';
import fs from 'node:fs';
import path from 'node:path';

function logUpdate(message: string): void {
  try {
    const logPath = path.join(app.getPath('userData'), 'update.log');
    fs.appendFileSync(logPath, `${new Date().toISOString()} ${message}\n`, 'utf8');
  } catch {
    /* never throw from update logging */
  }
}

/**
 * Sets up automatic updates from GitHub Releases.
 * Does nothing in development (unpacked) builds.
 */
export function setupAutoUpdater(mainWindow: BrowserWindow): void {
  if (!app.isPackaged) return;

  autoUpdater.autoDownload = true;
  autoUpdater.allowPrerelease = false;

  // An unhandled 'error' event on autoUpdater would crash the app.
  autoUpdater.on('error', (error) => {
    logUpdate(`error: ${error instanceof Error ? error.message : String(error)}`);
  });

  autoUpdater.on('update-downloaded', async () => {
    const response = await dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: 'تحديث جديد',
      message:
        'تم تنزيل نسخة جديدة من جداول. أعد تشغيل التطبيق الآن لتثبيت التحديث.',
      buttons: ['إعادة التشغيل والتثبيت', 'لاحقاً'],
      defaultId: 0,
      cancelId: 1
    });
    if (response.response === 0) {
      autoUpdater.quitAndInstall();
    }
  });

  autoUpdater
    .checkForUpdatesAndNotify()
    .catch((error: unknown) => {
      logUpdate(
        `check failed: ${error instanceof Error ? error.message : String(error)}`
      );
    });
}
