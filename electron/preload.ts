import { contextBridge, ipcRenderer } from 'electron';

// RTMP 推流配置
interface RTMPStreamConfig {
  rtmpUrl: string;
  inputSampleRate?: number;   // 输入音频的实际采样率（默认 44100）
  inputChannels?: number;     // 输入音频的实际声道数（默认 2）
  outputSampleRate?: number;  // 期望输出的采样率（默认 16000）
  outputChannels?: number;    // 期望输出的声道数（默认 1）
  bitrate?: string;
}

// AAC 文件推流配置
interface AACStreamConfig {
  filePath: string;
  rtmpUrl: string;
  outputSampleRate?: number;
  outputChannels?: number;
  bitrate?: string;
  loop?: boolean;
}

// 暴露 API 给渲染进程
contextBridge.exposeInMainWorld('electronAPI', {
  // 读取文件（用于读取本地 MP3 等文件）
  readFile: (filePath: string) => ipcRenderer.invoke('read-file', filePath),

  // 获取音频设备
  getAudioDevices: () => ipcRenderer.invoke('get-audio-devices'),
  // 获取屏幕共享源
  getScreenSources: () => ipcRenderer.invoke('get-screen-sources'),
  // 获取桌面音频
  getDesktopAudio: () => ipcRenderer.invoke('get-desktop-audio'),

  // ==================== RTMP 推流相关 ====================
  // 开始 RTMP 推流，返回 streamId
  startRTMPStream: (config: RTMPStreamConfig) => ipcRenderer.invoke('rtmp:start', config),
  // 发送音频数据（原始 PCM ArrayBuffer）
  sendRTMPAudio: (streamId: string, audioData: ArrayBuffer) => {
    return ipcRenderer.invoke('rtmp:sendAudio', streamId, audioData);
  },
  // 停止 RTMP 推流
  stopRTMPStream: (streamId: string) => ipcRenderer.invoke('rtmp:stop', streamId),
  // 获取活跃的推流列表
  getActiveRTMPStreams: () => ipcRenderer.invoke('rtmp:getActiveStreams'),
  // 检查 FFmpeg 是否可用
  checkFFmpeg: () => ipcRenderer.invoke('rtmp:checkFFmpeg'),

  // ==================== AAC 文件推流 ====================
  // 直接读取 AAC 文件推送到 RTMP
  startRTMPFromFile: (config: AACStreamConfig) => ipcRenderer.invoke('rtmp:startFromFile', config),
});
