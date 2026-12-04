import type { JadawelApi } from '../preload/index';

declare global {
  interface Window {
    jadawel: JadawelApi;
  }
}

export {};
