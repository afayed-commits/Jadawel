import { contextBridge, ipcRenderer } from 'electron';
import type { Project } from '../core/types';
import type { TimetableXmlImportReport } from '../core/timetableXml';
import type { BackupEntry } from '../main/storage';

const api = {
  loadProject: () =>
    ipcRenderer.invoke('project:load') as Promise<{
      project: Project;
      firstRun: boolean;
      recovered: boolean;
      dataDir: string;
      version: string;
    }>,
  saveProject: (project: Project) =>
    ipcRenderer.invoke('project:save', project) as Promise<{
      savedAt: string;
      project: Project;
    }>,
  createBackup: (project: Project, label?: string) =>
    ipcRenderer.invoke('backup:create', project, label) as Promise<BackupEntry>,
  listBackups: () => ipcRenderer.invoke('backup:list') as Promise<BackupEntry[]>,
  restoreBackup: (fileName: string) =>
    ipcRenderer.invoke('backup:restore', fileName) as Promise<{
      project: Project;
      savedAt: string;
    }>,
  deleteBackup: (fileName: string) =>
    ipcRenderer.invoke('backup:delete', fileName) as Promise<boolean>,
  openBackupsFolder: () => ipcRenderer.invoke('backup:openFolder') as Promise<string>,
  openDataFolder: () => ipcRenderer.invoke('data:openFolder') as Promise<string>,
  exportFile: (payload: {
    content: string;
    defaultName: string;
    filters: { name: string; extensions: string[] }[];
  }) =>
    ipcRenderer.invoke('dialog:export', payload) as Promise<{
      canceled: boolean;
      filePath?: string;
    }>,
  importProject: () =>
    ipcRenderer.invoke('dialog:importProject') as Promise<{
      canceled: boolean;
      project?: Project;
      filePath?: string;
    }>,
  importTimetableXml: () =>
    ipcRenderer.invoke('dialog:importTimetableXml') as Promise<{
      canceled: boolean;
      project?: Project;
      report?: TimetableXmlImportReport;
      filePath?: string;
      error?: string;
    }>,
  appInfo: () =>
    ipcRenderer.invoke('app:info') as Promise<{
      version: string;
      electron: string;
      chrome: string;
      node: string;
      dataDir: string;
      platform: string;
      isPackaged: boolean;
    }>,
  revealFile: (target: string) => ipcRenderer.invoke('app:revealFile', target),
  openContact: (target: string) =>
    ipcRenderer.invoke('app:openContact', target) as Promise<boolean>,
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggleMaximize') as Promise<boolean>,
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:isMaximized') as Promise<boolean>,
    onMaximized: (callback: (maximized: boolean) => void) => {
      const listener = (_event: unknown, value: boolean) => callback(value);
      ipcRenderer.on('window:maximized', listener);
      return () => ipcRenderer.removeListener('window:maximized', listener);
    }
  }
};

export type JadawelApi = typeof api;

contextBridge.exposeInMainWorld('jadawel', api);
