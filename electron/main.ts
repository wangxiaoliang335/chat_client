import { app, BrowserWindow, ipcMain, desktopCapturer } from 'electron';
import * as path from 'path';
import { spawn, ChildProcess } from 'child_process';
import * as https from 'https';
import * as http from 'http';
import * as fs from 'fs';
import * as os from 'os';

let mainWindow: BrowserWindow | null = null;
// 存储活跃的 FFmpeg 进程
const ffmpegProcesses: Map<string, ChildProcess> = new Map();

/**
 * 等待 Vite 开发服务器启动
 */
async function waitForViteServer(timeoutSeconds: number = 60): Promise<string | null> {
  const ports = [5173, 5174, 5175, 5176];
  const startTime = Date.now();

  while (Date.now() - startTime < timeoutSeconds * 1000) {
    for (const port of ports) {
      try {
        await new Promise<void>((resolve, reject) => {
          const req = http.get(`http://localhost:${port}`, res => resolve());
          req.on('error', reject);
          req.setTimeout(1000, () => {
            req.destroy();
            reject(new Error('timeout'));
          });
        });
        console.log(`[Vite] Found server on port ${port}`);
        return port.toString();
      } catch {
        // 端口不可用，尝试下一个
      }
    }
    // 所有端口都不可用，等待后重试
    await new Promise(resolve => setTimeout(resolve, 500));
  }

  console.error('[Vite] Timeout waiting for server');
  return null;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    title: '语音聊天室',
  });

  // 开发模式加载 Vite 开发服务器
  if (process.env.NODE_ENV === 'development' || !app.isPackaged) {
    // 等待 Vite 开发服务器启动，然后加载
    waitForViteServer(60).then(port => {
      if (mainWindow && port) {
        mainWindow.loadURL(`http://localhost:${port}`);
        mainWindow.webContents.openDevTools();
      }
    });
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

// IPC 处理器：获取音频设备列表
ipcMain.handle('get-audio-devices', async () => {
  // Electron 不直接支持获取音频设备，通过渲染进程的 navigator.mediaDevices 获取
  return [];
});

// IPC 处理器：获取屏幕共享源
ipcMain.handle('get-screen-sources', async () => {
  const sources = await desktopCapturer.getSources({
    types: ['screen', 'window'],
    thumbnailSize: { width: 150, height: 150 },
  });
  return sources.map(s => ({
    id: s.id,
    name: s.name,
    thumbnail: s.thumbnail.toDataURL(),
  }));
});

// IPC 处理器：获取桌面音频
// 注意：Electron 的 desktopCapturer 不直接支持 audio 类型
// 桌面音频捕获需要在渲染进程中使用 getUserMedia
ipcMain.handle('get-desktop-audio', async () => {
  return [];
});

// IPC 处理器：读取文件
ipcMain.handle('read-file', async (_event, filePath: string) => {
  const fs = require('fs').promises;
  try {
    const data = await fs.readFile(filePath);
    return { success: true, data: data.buffer };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
});

// ==================== FFmpeg RTMP 推流相关 ====================

interface FFmpegStreamConfig {
  rtmpUrl: string;
  inputSampleRate?: number;   // 输入音频的实际采样率（默认 44100）
  inputChannels?: number;     // 输入音频的实际声道数（默认 2）
  outputSampleRate?: number;  // 期望输出的采样率（默认 16000）
  outputChannels?: number;    // 期望输出的声道数（默认 1）
  bitrate?: string;
}

/**
 * 获取临时文件路径（用于可能的音频缓存）
 */
function getTempPath(streamId: string): string {
  return path.join(os.tmpdir(), `voice-stream-${streamId}.tmp`);
}

/**
 * 获取 ffmpeg 路径
 */
function getFFmpegPath(): string {
  // 常见 FFmpeg 路径（按优先级排序）
  const commonPaths = process.platform === 'win32'
    ? [
        'D:\\Users\\Administrator\\source\\repos\\ConsoleApplication26\\Debug\\ffmpeg.exe',
        'C:\\ffmpeg\\bin\\ffmpeg.exe',
        'C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe',
        'C:\\Program Files (x86)\\ffmpeg\\bin\\ffmpeg.exe',
      ]
    : [
        '/usr/local/bin/ffmpeg',
        '/usr/bin/ffmpeg',
        '/opt/homebrew/bin/ffmpeg',
      ];

  // 先检查常见路径
  for (const p of commonPaths) {
    if (fs.existsSync(p)) {
      return p;
    }
  }

  // 搜索系统 PATH
  const pathEnv = process.env.PATH || '';
  const separator = process.platform === 'win32' ? ';' : ':';
  const paths = pathEnv.split(separator);

  for (const p of paths) {
    const ffmpegPath = process.platform === 'win32'
      ? path.join(p, 'ffmpeg.exe')
      : path.join(p, 'ffmpeg');
    if (fs.existsSync(ffmpegPath)) {
      return ffmpegPath;
    }
  }

  // 默认返回 ffmpeg（假设在 PATH 中）
  return 'ffmpeg';
}

/**
 * 启动 FFmpeg 进程推流
 */
async function startFFmpegStream(config: FFmpegStreamConfig): Promise<{ success: boolean; streamId?: string; error?: string }> {
  const streamId = Date.now().toString();

  try {
    const ffmpegPath = getFFmpegPath();
    console.log('[FFmpeg] Using path:', ffmpegPath);
    console.log('[FFmpeg] Config:', {
      rtmpUrl: config.rtmpUrl,
      inputSampleRate: config.inputSampleRate || 44100,
      inputChannels: config.inputChannels || 2,
      outputSampleRate: config.outputSampleRate || 16000,
      outputChannels: config.outputChannels || 1,
      bitrate: config.bitrate || '32k'
    });

    // 检查 ffmpeg 是否存在
    if (!fs.existsSync(ffmpegPath)) {
      return {
        success: false,
        error: `FFmpeg not found at: ${ffmpegPath}. Please install FFmpeg.`
      };
    }

    const result = await startFFmpegWithPath(ffmpegPath, config, streamId);
    if (result.success) {
      return { success: true, streamId };
    } else {
      return { success: false, error: result.error };
    }
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

async function startFFmpegWithPath(ffmpegPath: string, config: FFmpegStreamConfig, streamId: string): Promise<{ success: boolean; error?: string }> {
  const {
    rtmpUrl,
    inputSampleRate = 44100,
    inputChannels = 2,
    outputSampleRate = 16000,
    outputChannels = 1,
    bitrate = '32k'
  } = config;

    // FFmpeg 参数：从 stdin 读取原始 PCM 音频，推送到 RTMP
    // 翻译服务要求：8kHz/16kHz/44.1kHz，16bit，单声道，小端序
    const ffmpegArgs = [
      '-f', 's16le',                 // 输入格式：16位有符号小端整型
      '-ar', inputSampleRate.toString(),   // 输入采样率（原数据格式）
      '-ac', inputChannels.toString(),     // 输入声道数（原数据格式）
      '-i', 'pipe:0',                // 从 stdin 读取
      // 音频过滤器：重采样到 16kHz 单声道（翻译服务兼容格式）
      '-af', `aresample=${outputSampleRate}`,
      '-ac', outputChannels.toString(),     // 输出声道数
      '-c:a', 'aac',                 // 音频编码：AAC
      '-b:a', bitrate,               // 音频比特率
      '-f', 'flv',                   // 输出格式：FLV (RTMP)
      '-reconnect', '1',             // 自动重连
      '-reconnect_at_eof', '1',
      '-reconnect_streamed', '1',
      '-reconnect_delay_max', '5',   // 增加重连延迟
      '-max_delay', '5000000',       // 最大复用器延迟 5 秒
      '-probesize', '5000000',       // 增加探测大小
      rtmpUrl                        // RTMP 目标 URL
    ];

  console.log('[FFmpeg] Starting with args:', ffmpegArgs.join(' '));

  const ffmpegProcess = spawn(ffmpegPath, ffmpegArgs, {
    stdio: ['pipe', 'pipe', 'pipe'],
    detached: false
  });

  ffmpegProcesses.set(streamId, ffmpegProcess);

  // 收集 stderr 输出（FFmpeg 输出到 stderr）
  let stderrData = '';
  ffmpegProcess.stderr?.on('data', (data: Buffer) => {
    stderrData += data.toString();
    // 实时打印 FFmpeg 输出
    process.stdout.write('[FFmpeg] ' + data.toString());
  });

  ffmpegProcess.on('error', (error: Error) => {
    console.error('[FFmpeg] Process error:', error);
    ffmpegProcesses.delete(streamId);
  });

  ffmpegProcess.on('exit', (code: number | null, signal: string | null) => {
    console.log('[FFmpeg] Process exited with code:', code, 'signal:', signal);
    ffmpegProcesses.delete(streamId);
  });

  // 等待一小段时间确认 FFmpeg 启动成功
  await new Promise(resolve => setTimeout(resolve, 500));

  if (ffmpegProcess.killed || !ffmpegProcesses.has(streamId)) {
    return { success: false, error: stderrData || 'FFmpeg failed to start' };
  }

  return { success: true };
}

/**
 * 发送音频数据到 FFmpeg 进程
 */
function sendAudioData(streamId: string, data: Buffer): { success: boolean; error?: string } {
  const process = ffmpegProcesses.get(streamId);
  if (!process || !process.stdin) {
    return { success: false, error: 'FFmpeg process not found or stdin closed' };
  }

  try {
    const writable = process.stdin.write(data);
    if (!writable) {
      // 缓冲区已满，等待 drain
      return { success: true };
    }
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

/**
 * 停止 FFmpeg 推流
 */
function stopFFmpegStream(streamId: string): { success: boolean; error?: string } {
  const process = ffmpegProcesses.get(streamId);
  if (!process) {
    return { success: false, error: 'Stream not found' };
  }

  try {
    // 优雅关闭：关闭 stdin，等待进程结束
    process.stdin?.end();
    process.kill('SIGTERM');

    // 等待进程退出
    setTimeout(() => {
      if (!process.killed) {
        process.kill('SIGKILL');
      }
    }, 2000);

    ffmpegProcesses.delete(streamId);
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

/**
 * 获取当前活跃的推流列表
 */
function getActiveStreams(): string[] {
  return Array.from(ffmpegProcesses.keys());
}

// IPC 处理器：开始 RTMP 推流
ipcMain.handle('rtmp:start', async (_event, config: FFmpegStreamConfig) => {
  console.log('[IPC] rtmp:start called with config:', config);
  return await startFFmpegStream(config);
});

// IPC 处理器：发送音频数据
ipcMain.handle('rtmp:sendAudio', async (_event, streamId: string, data: Buffer) => {
  // data 可能是 Buffer 或 ArrayBuffer
  const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
  return sendAudioData(streamId, buffer);
});

// IPC 处理器：停止 RTMP 推流
ipcMain.handle('rtmp:stop', async (_event, streamId: string) => {
  console.log('[IPC] rtmp:stop called for stream:', streamId);
  return stopFFmpegStream(streamId);
});

// IPC 处理器：获取活跃推流
ipcMain.handle('rtmp:getActiveStreams', async () => {
  return getActiveStreams();
});

// IPC 处理器：检查 FFmpeg 是否可用
ipcMain.handle('rtmp:checkFFmpeg', async () => {
  const ffmpegPath = getFFmpegPath();
  const exists = fs.existsSync(ffmpegPath) || ffmpegPath === 'ffmpeg';
  return { available: exists, path: ffmpegPath };
});

// ==================== AAC 文件直接推流 ====================

interface AACStreamConfig {
  filePath: string;      // AAC 文件路径
  rtmpUrl: string;       // RTMP 目标地址
  outputSampleRate?: number;  // 输出采样率（默认 16000）
  outputChannels?: number;    // 输出声道数（默认 1）
  bitrate?: string;           // 比特率（默认 32k）
  loop?: boolean;             // 是否循环播放（默认 false）
}

/**
 * 直接读取 AAC 文件并推送到 RTMP
 */
async function startAACFileStream(config: AACStreamConfig): Promise<{ success: boolean; streamId?: string; error?: string }> {
  const streamId = `aac-${Date.now()}`;
  const {
    filePath,
    rtmpUrl,
    outputSampleRate = 16000,
    outputChannels = 1,
    bitrate = '32k',
    loop = false
  } = config;

  try {
    const ffmpegPath = getFFmpegPath();
    console.log('[AAC] Using FFmpeg path:', ffmpegPath);
    console.log('[AAC] Config:', config);

    // 检查文件是否存在
    if (!fs.existsSync(filePath)) {
      return { success: false, error: `File not found: ${filePath}` };
    }

    // 检查 ffmpeg 是否存在
    if (!fs.existsSync(ffmpegPath)) {
      return { success: false, error: `FFmpeg not found at: ${ffmpegPath}` };
    }

    // FFmpeg 参数：直接读取 AAC 文件并推送到 RTMP
    const ffmpegArgs = [
      '-re',                              // 按原始帧率读取（实时播放）
      '-i', filePath,                     // 输入文件
      '-vn',                              // 不要视频
      '-af', `aresample=${outputSampleRate}`,  // 重采样
      '-ac', outputChannels.toString(),   // 输出声道数
      '-c:a', 'aac',                      // 音频编码：AAC
      '-b:a', bitrate,                    // 音频比特率
      '-f', 'flv',                        // 输出格式：FLV (RTMP)
      '-reconnect', '1',                  // 自动重连
      '-reconnect_at_eof', '1',
      '-reconnect_streamed', '1',
      '-reconnect_delay_max', '5',
      '-max_delay', '5000000',
      '-probesize', '5000000',
      rtmpUrl
    ];

    if (loop) {
      ffmpegArgs.push('-stream_loop', '-1');  // 循环播放
    }

    console.log('[AAC] Starting with args:', ffmpegArgs.join(' '));

    const ffmpegProcess = spawn(ffmpegPath, ffmpegArgs, {
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: false
    });

    ffmpegProcesses.set(streamId, ffmpegProcess);

    // 收集 stderr 输出
    let stderrData = '';
    ffmpegProcess.stderr?.on('data', (data: Buffer) => {
      stderrData += data.toString();
      process.stdout.write('[AAC-FFmpeg] ' + data.toString());
    });

    ffmpegProcess.on('error', (error: Error) => {
      console.error('[AAC] Process error:', error);
      ffmpegProcesses.delete(streamId);
    });

    ffmpegProcess.on('exit', (code: number | null, signal: string | null) => {
      console.log('[AAC] Process exited with code:', code, 'signal:', signal);
      ffmpegProcesses.delete(streamId);
    });

    // 等待一小段时间确认 FFmpeg 启动成功
    await new Promise(resolve => setTimeout(resolve, 1000));

    if (ffmpegProcess.killed || !ffmpegProcesses.has(streamId)) {
      return { success: false, error: stderrData || 'FFmpeg failed to start' };
    }

    return { success: true, streamId };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

// IPC 处理器：开始 AAC 文件推流
ipcMain.handle('rtmp:startFromFile', async (_event, config: AACStreamConfig) => {
  console.log('[IPC] rtmp:startFromFile called with config:', config);
  return await startAACFileStream(config);
});
