// Type declarations for Electron API exposed via preload

interface ElectronAPI {
  getAudioDevices: () => Promise<Array<{ id: string; name: string }>>;
  getScreenSources: () => Promise<Array<{ id: string; name: string; thumbnail: string }>>;
  getDesktopAudio: () => Promise<Array<{ id: string; name: string }>>;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export {};
