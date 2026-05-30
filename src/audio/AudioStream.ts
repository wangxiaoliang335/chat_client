/**
 * 音频流配置
 */
export interface AudioStreamConfig {
  /** 采样率 */
  sampleRate?: number;
  /** 声道数 */
  channels?: number;
  /** 每帧样本数 */
  frameSize?: number;
  /** 比特率 */
  bitrate?: number;
}

/**
 * WebRTC 配置
 */
export interface WebRTCConfig {
  /** ICE 服务器 */
  iceServers?: RTCIceServer[];
  /** 是否音频 only */
  audioOnly?: boolean;
}

/**
 * 音频流协议类型
 */
export enum StreamProtocol {
  RTMP = 'rtmp',
  WEBRTC = 'webrtc',
}

/**
 * 音频流状态
 */
export enum StreamState {
  IDLE = 'idle',
  CONNECTING = 'connecting',
  CONNECTED = 'connected',
  STREAMING = 'streaming',
  ERROR = 'error',
  CLOSED = 'closed',
}

/**
 * 音频流事件类型
 */
export enum StreamEventType {
  STATE_CHANGE = 'state_change',
  ERROR = 'error',
  AUDIO_LEVEL = 'audio_level',
}

/**
 * 音频流事件
 */
export interface StreamEvent {
  type: StreamEventType;
  state?: StreamState;
  error?: Error;
  level?: number;
}

/**
 * 事件监听器类型
 */
export type StreamEventListener = (event: StreamEvent) => void;

/**
 * 音频设备信息
 */
export interface AudioDeviceInfo {
  deviceId: string;
  groupId: string;
  kind: 'audioinput' | 'audiooutput';
  label: string;
}

/**
 * 抽象音频流基类
 */
export abstract class BaseAudioStream {
  protected state: StreamState = StreamState.IDLE;
  protected listeners: Map<StreamEventType, Set<StreamEventListener>> = new Map();
  protected stream: MediaStream | null = null;
  protected audioContext: AudioContext | null = null;
  protected analyser: AnalyserNode | null = null;
  protected config: AudioStreamConfig;

  constructor(config: AudioStreamConfig = {}) {
    this.config = {
      sampleRate: 48000,
      channels: 1,
      frameSize: 1024,
      bitrate: 128000,
      ...config,
    };
  }

  /**
   * 初始化音频上下文和分析器
   */
  protected async initAudioContext(): Promise<{ context: AudioContext; analyser: AnalyserNode }> {
    this.audioContext = new AudioContext({ sampleRate: this.config.sampleRate });
    this.analyser = this.audioContext.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.8;
    return { context: this.audioContext, analyser: this.analyser };
  }

  /**
   * 获取麦克风
   */
  async getMicrophone(deviceId?: string): Promise<MediaStream> {
    const constraints: MediaStreamConstraints = {
      audio: deviceId
        ? { deviceId: { exact: deviceId }, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
        : { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false,
    };
    return await navigator.mediaDevices.getUserMedia(constraints);
  }

  /**
   * 获取桌面音频
   */
  async getDesktopAudio(deviceId?: string): Promise<MediaStream> {
    // Electron 环境：通过 IPC 获取音频源
    if (typeof window !== 'undefined' && (window as any).electronAPI?.getDesktopAudio) {
      const sources = await (window as any).electronAPI.getDesktopAudio();
      if (sources.length > 0) {
        const sourceId = deviceId || sources[0].id;
        return await navigator.mediaDevices.getUserMedia({
          audio: {
            mandatory: {
              chromeMediaSource: 'desktop',
              chromeMediaSourceId: sourceId,
            },
          },
          video: false,
        });
      }
    }
    throw new Error('Desktop audio not available (requires Electron)');
  }

  /**
   * 开始音频分析
   */
  protected startAudioAnalysis(): void {
    if (!this.analyser || !this.stream) return;

    const source = this.audioContext!.createMediaStreamSource(this.stream);
    source.connect(this.analyser);

    const bufferLength = this.analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const updateLevel = () => {
      if (this.state === StreamState.CLOSED) return;

      this.analyser!.getByteFrequencyData(dataArray);
      const average = dataArray.reduce((a, b) => a + b) / bufferLength;
      const normalizedLevel = average / 255;

      this.emit(StreamEventType.AUDIO_LEVEL, { level: normalizedLevel });
      requestAnimationFrame(updateLevel);
    };

    updateLevel();
  }

  /**
   * 连接到流媒体服务器
   */
  abstract connect(url: string): Promise<void>;

  /**
   * 断开连接
   */
  abstract disconnect(): void;

  /**
   * 开始推流
   */
  abstract startStream(): Promise<void>;

  /**
   * 停止推流
   */
  abstract stopStream(): void;

  /**
   * 添加事件监听器
   */
  on(event: StreamEventType, listener: StreamEventListener): void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(listener);
  }

  /**
   * 移除事件监听器
   */
  off(event: StreamEventType, listener: StreamEventListener): void {
    const eventListeners = this.listeners.get(event);
    if (eventListeners) {
      eventListeners.delete(listener);
    }
  }

  /**
   * 触发事件
   */
  protected emit(type: StreamEventType, data: Partial<StreamEvent> = {}): void {
    const event: StreamEvent = { type, ...data };
    const eventListeners = this.listeners.get(type);
    if (eventListeners) {
      eventListeners.forEach(listener => listener(event));
    }
  }

  /**
   * 设置状态
   */
  protected setState(state: StreamState): void {
    if (this.state !== state) {
      this.state = state;
      this.emit(StreamEventType.STATE_CHANGE, { state });
    }
  }

  /**
   * 获取当前状态
   */
  getState(): StreamState {
    return this.state;
  }

  /**
   * 是否正在推流
   */
  isStreaming(): boolean {
    return this.state === StreamState.STREAMING;
  }

  /**
   * 清理资源
   */
  destroy(): void {
    this.setState(StreamState.CLOSED);
    this.stopStream();
    this.disconnect();

    if (this.stream) {
      this.stream.getTracks().forEach(track => track.stop());
      this.stream = null;
    }

    if (this.audioContext) {
      this.audioContext.close();
      this.audioContext = null;
    }

    this.listeners.clear();
  }
}

/**
 * WebRTC 音频流
 */
export class WebRTCAudioStream extends BaseAudioStream {
  private peerConnection: RTCPeerConnection | null = null;
  private rtcConfig: RTCConfiguration = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ],
  };
  private rtmpUrl: string = '';

  constructor(config: AudioStreamConfig = {}) {
    super(config);
  }

  /**
   * 设置 ICE 服务器配置
   */
  setIceServers(servers: RTCIceServer[]): void {
    this.rtcConfig.iceServers = servers;
  }

  async connect(url: string): Promise<void> {
    this.setState(StreamState.CONNECTING);
    this.rtmpUrl = url;

    try {
      // 获取麦克风
      this.stream = await this.getMicrophone();
      await this.initAudioContext();

      // 创建 PeerConnection
      this.peerConnection = new RTCPeerConnection(this.rtcConfig);

      // 添加音频轨道
      this.stream.getAudioTracks().forEach(track => {
        this.peerConnection!.addTrack(track, this.stream!);
      });

      // ICE 候选者处理
      this.peerConnection.onicecandidate = (event) => {
        if (event.candidate) {
          console.log('[WebRTC] ICE candidate:', event.candidate);
        }
      };

      // 连接状态变化
      this.peerConnection.onconnectionstatechange = () => {
        console.log('[WebRTC] Connection state:', this.peerConnection?.connectionState);
        if (this.peerConnection?.connectionState === 'connected') {
          this.setState(StreamState.CONNECTED);
        }
      };

      this.setState(StreamState.CONNECTED);
    } catch (error) {
      this.setState(StreamState.ERROR);
      this.emit(StreamEventType.ERROR, { error: error as Error });
      throw error;
    }
  }

  async startStream(): Promise<void> {
    if (!this.peerConnection) {
      throw new Error('Not connected');
    }

    this.setState(StreamState.STREAMING);

    // 创建 Offer
    const offer = await this.peerConnection.createOffer();
    await this.peerConnection.setLocalDescription(offer);

    // 开始音频分析
    this.startAudioAnalysis();

    console.log('[WebRTC] Stream started, offer created');
  }

  stopStream(): void {
    if (this.stream) {
      this.stream.getAudioTracks().forEach(track => track.enabled = false);
    }
    this.setState(StreamState.CONNECTED);
  }

  disconnect(): void {
    if (this.peerConnection) {
      this.peerConnection.close();
      this.peerConnection = null;
    }
    this.setState(StreamState.IDLE);
  }

  /**
   * 处理远端 SDP 响应（信令）
   * 在实际应用中，需要通过服务端中转
   */
  async handleAnswer(answer: RTCSessionDescriptionInit): Promise<void> {
    if (this.peerConnection) {
      await this.peerConnection.setRemoteDescription(new RTCSessionDescription(answer));
    }
  }

  /**
   * 获取本地 SDP
   */
  getLocalDescription(): RTCSessionDescriptionInit | null {
    return this.peerConnection?.localDescription?.toJSON() || null;
  }
}

/**
 * RTMP 音频流（通过 Electron + FFmpeg）
 * 在 Electron 环境下通过 IPC 调用主进程 FFmpeg 推流
 */
export class RTMPAudioStream extends BaseAudioStream {
  private ffmpegProcess: any = null;
  private rtmpUrl: string = '';
  private streamId: string = '';
  private useWebAudio: boolean = true;
  private audioProcessor: AudioWorkletProcessor | null = null;

  protected mp3Path: string | null = null;
  protected mp3StartOffset: number = 30;  // MP3 播放起始位置（秒）

  constructor(config: AudioStreamConfig = {}) {
    super(config);
    // 检测是否为 Electron 环境
    this.useWebAudio = typeof window !== 'undefined' && !(window as any).electronAPI;
  }

  async connect(url: string, mp3Path?: string, mp3StartOffset: number = 30): Promise<void> {
    this.setState(StreamState.CONNECTING);
    this.rtmpUrl = url;
    this.mp3Path = mp3Path || null;
    this.mp3StartOffset = mp3StartOffset;

    try {
      await this.initAudioContext();

      // 如果没有指定 MP3 文件，才获取麦克风
      if (!this.mp3Path) {
        this.stream = await this.getMicrophone();
      }

      this.setState(StreamState.CONNECTED);
    } catch (error) {
      this.setState(StreamState.ERROR);
      this.emit(StreamEventType.ERROR, { error: error as Error });
      throw error;
    }
  }

  async startStream(): Promise<void> {
    if (!this.mp3Path && !this.stream) {
      throw new Error('Not connected');
    }

    this.setState(StreamState.STREAMING);

    if (this.useWebAudio) {
      // 浏览器环境：使用 MediaRecorder（仅录制，无法推 RTMP）
      await this.startMediaRecorder();
      console.warn('[RTMP] Browser environment: Using MediaRecorder (no actual RTMP streaming)');
    } else {
      // Electron 环境：通过 IPC 调用主进程 FFmpeg
      // 如果有 MP3 路径，传入文件路径和起始偏移
      await this.startFFmpeg(this.mp3Path || undefined, this.mp3StartOffset);
    }

    this.startAudioAnalysis();
  }

  /**
   * Electron 环境启动 FFmpeg
   * @param mp3Path 可选的 MP3 文件路径，如果提供则播放该文件而不是麦克风
   * @param startOffsetSeconds MP3 播放起始位置（秒），默认30秒
   */
  private async startFFmpeg(mp3Path?: string, startOffsetSeconds: number = 30): Promise<void> {
    if (!(window as any).electronAPI?.startRTMPStream) {
      throw new Error('Electron API not available');
    }

    console.log('[RTMP] Starting FFmpeg for', this.rtmpUrl);

    const audioContext = this.audioContext!;

    // 如果提供了 MP3 文件路径，播放文件；否则使用麦克风
    if (mp3Path) {
      await this.startMp3Stream(audioContext, mp3Path, startOffsetSeconds);
    } else if (this.stream) {
      await this.startMicrophoneStream(audioContext);
    }
  }

  /**
   * 直接读取 AAC 文件并推送到 RTMP（不经过浏览器解码）
   */
  async startAACFileStream(filePath: string, loop: boolean = false): Promise<void> {
    if (!(window as any).electronAPI?.startRTMPFromFile) {
      throw new Error('Electron API startRTMPFromFile not available');
    }

    console.log('[AAC] Starting direct AAC file stream to', this.rtmpUrl);

    try {
      const result = await (window as any).electronAPI.startRTMPFromFile({
        filePath: filePath,
        rtmpUrl: this.rtmpUrl,
        outputSampleRate: 16000,
        outputChannels: 1,
        bitrate: '32k',
        loop: loop,
      });

      if (result.success) {
        this.streamId = result.streamId;
        console.log('[AAC] Stream started successfully, streamId:', this.streamId);
        this.setState(StreamState.STREAMING);
      } else {
        console.error('[AAC] Failed to start stream:', result.error);
        throw new Error(result.error);
      }
    } catch (error) {
      console.error('[AAC] Error starting AAC stream:', error);
      throw error;
    }
  }

  /**
   * 播放 MP3 文件并循环推送
   * @param startOffsetSeconds 从第几秒开始播放，默认30秒
   */
  private async startMp3Stream(audioContext: AudioContext, mp3Path: string, startOffsetSeconds: number = 30): Promise<void> {
    console.log('[RTMP] Loading MP3 file:', mp3Path);

    let audioBuffer: AudioBuffer;
    try {
      // 通过 Electron IPC 读取文件
      const result = await (window as any).electronAPI.readFile(mp3Path);
      if (!result.success) {
        throw new Error(`Failed to read MP3: ${result.error}`);
      }
      audioBuffer = await audioContext.decodeAudioData(result.data);
      console.log('[RTMP] MP3 loaded, duration:', audioBuffer.duration, 's, sampleRate:', audioBuffer.sampleRate);

      // 确保起始位置不超过音频长度
      const effectiveOffset = Math.min(startOffsetSeconds, audioBuffer.duration);
      console.log('[RTMP] Will start playback from second:', effectiveOffset);
    } catch (error) {
      console.error('[RTMP] Failed to load MP3:', error);
      throw error;
    }

    let streamStarted = false;
    let streamId = '';
    let sourceNode: AudioBufferSourceNode | null = null;
    let isLooping = true;
    let frameCount = 0;
    let totalFrameCount = 0;
    let lastLogTime = Date.now();

    const playAudio = (offset: number = startOffsetSeconds) => {
      if (!isLooping) return;

      sourceNode = audioContext.createBufferSource();
      sourceNode.buffer = audioBuffer;
      sourceNode.loop = false; // 我们自己控制循环

      const processor = audioContext.createScriptProcessor(4096, 1, 1);
      sourceNode.connect(processor);
      processor.connect(audioContext.destination);

      processor.onaudioprocess = async (event) => {
        const inputData = event.inputBuffer.getChannelData(0);

        // 将 Float32 转换为 Int16
        const int16Data = new Int16Array(inputData.length);
        for (let i = 0; i < inputData.length; i++) {
          const s = Math.max(-1, Math.min(1, inputData[i]));
          int16Data[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
        }

        // 启动 FFmpeg 推流（只启动一次）
        if (!streamStarted) {
          streamStarted = true;

          try {
            // MP3 文件的实际采样率作为输入
            const mp3SampleRate = audioBuffer.sampleRate;
            console.log('[RTMP] MP3 sample rate:', mp3SampleRate);

            const result = await (window as any).electronAPI.startRTMPStream({
              rtmpUrl: this.rtmpUrl,
              inputSampleRate: mp3SampleRate,  // MP3 实际采样率（如 44100）
              inputChannels: 2,               // MP3 通常是立体声
              outputSampleRate: 16000,         // 输出 16kHz
              outputChannels: 1,               // 输出单声道
              bitrate: '32k',
            });

            if (result.success) {
              this.streamId = result.streamId || Date.now().toString();
              streamId = this.streamId;
              console.log('[RTMP] FFmpeg stream started successfully, streamId:', this.streamId);
            } else {
              console.error('[RTMP] FFmpeg start failed:', result.error);
              streamStarted = false;
              return;
            }
          } catch (error) {
            console.error('[RTMP] Error starting stream:', error);
            streamStarted = false;
            return;
          }
        }

        // 发送音频数据
        if (streamStarted && this.streamId) {
          try {
            const arrayBuffer = int16Data.buffer.slice(
              int16Data.byteOffset,
              int16Data.byteOffset + int16Data.byteLength
            );
            await (window as any).electronAPI.sendRTMPAudio(this.streamId, arrayBuffer);
            frameCount++;

            // 每秒打印一次状态
            const now = Date.now();
            const totalFrames = totalFrameCount + frameCount;
            if (now - lastLogTime >= 1000) {
              console.log(`[RTMP] Streaming OK, total frames: ${totalFrames}, this second: ${frameCount}, streamId: ${streamId}`);
              totalFrameCount += frameCount;
              frameCount = 0;
              lastLogTime = now;
            }
          } catch (error) {
            console.error('[RTMP] Error sending audio:', error);
          }
        }
      };

      (this as any)._audioProcessor = processor;

      // 播放结束时触发下一次播放（循环）
      sourceNode.onended = () => {
        processor.disconnect();
        if (isLooping) {
          console.log('[RTMP] MP3 ended, looping...');
          // 延迟一小段时间后重新播放，从头开始
          setTimeout(() => {
            if (isLooping) {
              playAudio(0);  // 循环时从头开始播放
            }
          }, 100);
        }
      };

      // 从指定偏移位置开始播放（秒）
      sourceNode.start(0, offset);
    };

    // 开始播放（从第15秒开始）
    playAudio(startOffsetSeconds);

    (this as any)._isLooping = () => isLooping;
  }

  /**
   * 使用麦克风输入
   */
  private async startMicrophoneStream(audioContext: AudioContext): Promise<void> {
    const source = audioContext.createMediaStreamSource(this.stream!);

    // 创建 ScriptProcessorNode 用于获取原始音频数据
    const bufferSize = 2048;
    const processor = audioContext.createScriptProcessor(bufferSize, 1, 1);
    source.connect(processor);
    processor.connect(audioContext.destination);

    let streamStarted = false;
    let streamId = '';

    processor.onaudioprocess = async (event) => {
      const inputData = event.inputBuffer.getChannelData(0);

      // 将 Float32 转换为 Int16
      const int16Data = new Int16Array(inputData.length);
      for (let i = 0; i < inputData.length; i++) {
        const s = Math.max(-1, Math.min(1, inputData[i]));
        int16Data[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
      }

      // 启动 FFmpeg 推流（只启动一次）
      if (!streamStarted) {
        streamStarted = true;

        try {
          // 麦克风采样率由 audioContext.sampleRate 决定
          const micSampleRate = audioContext.sampleRate;
          console.log('[RTMP] Microphone sample rate:', micSampleRate);

          const result = await (window as any).electronAPI.startRTMPStream({
            rtmpUrl: this.rtmpUrl,
            inputSampleRate: micSampleRate,   // 麦克风采样率
            inputChannels: 1,                // ScriptProcessor 输出单声道
            outputSampleRate: 16000,          // 输出 16kHz
            outputChannels: 1,               // 输出单声道
            bitrate: '32k',
          });

          if (result.success) {
            this.streamId = result.streamId || Date.now().toString();
            streamId = this.streamId;
            console.log('[RTMP] FFmpeg stream started successfully, streamId:', this.streamId);
          } else {
            console.error('[RTMP] FFmpeg start failed:', result.error);
            streamStarted = false;
            return;
          }
        } catch (error) {
          console.error('[RTMP] Error starting stream:', error);
          streamStarted = false;
          return;
        }
      }

      // 发送音频数据
      if (streamStarted && this.streamId) {
        try {
          const arrayBuffer = int16Data.buffer.slice(
            int16Data.byteOffset,
            int16Data.byteOffset + int16Data.byteLength
          );
          await (window as any).electronAPI.sendRTMPAudio(this.streamId, arrayBuffer);
        } catch (error) {
          console.error('[RTMP] Error sending audio:', error);
        }
      }
    };

    (this as any)._audioProcessor = processor;
  }

  /**
   * 使用 MediaRecorder（适用于录制到文件或某些 RTMP 服务器）
   * 注意：原生 MediaRecorder 不支持直接输出 RTMP
   */
  private async startMediaRecorder(): Promise<void> {
    const mediaRecorder = new MediaRecorder(this.stream!, {
      mimeType: 'audio/webm;codecs=opus',
      audioBitsPerSecond: this.config.bitrate,
    });

    mediaRecorder.ondataavailable = async (event) => {
      if (event.data.size > 0) {
        // 数据处理（可用于后续转换或发送）
        console.log('[MediaRecorder] Data available:', event.data.size);
      }
    };

    mediaRecorder.start(100); // 每 100ms 触发一次

    // 存储 recorder 引用
    (this as any)._mediaRecorder = mediaRecorder;
  }

  stopStream(): void {
    // 停止音频处理器
    if ((this as any)._audioProcessor) {
      (this as any)._audioProcessor.disconnect();
      (this as any)._audioProcessor = null;
    }

    // 停止 MediaRecorder
    if ((this as any)._mediaRecorder) {
      (this as any)._mediaRecorder.stop();
    }

    // 停止 FFmpeg 进程
    if (this.streamId && (window as any).electronAPI?.stopRTMPStream) {
      (window as any).electronAPI.stopRTMPStream(this.streamId);
      console.log('[RTMP] FFmpeg stream stopped');
    }

    this.setState(StreamState.CONNECTED);
  }

  disconnect(): void {
    this.stopStream();
    this.setState(StreamState.IDLE);
  }
}

/**
 * 音频流管理器
 * 统一管理不同协议的音频流
 */
export class AudioStreamManager {
  private streams: Map<StreamProtocol, BaseAudioStream> = new Map();
  private currentProtocol: StreamProtocol | null = null;

  /**
   * 创建流
   */
  createStream(protocol: StreamProtocol, config?: AudioStreamConfig): BaseAudioStream {
    let stream: BaseAudioStream;

    switch (protocol) {
      case StreamProtocol.WEBRTC:
        stream = new WebRTCAudioStream(config);
        break;
      case StreamProtocol.RTMP:
        stream = new RTMPAudioStream(config);
        break;
      default:
        throw new Error(`Unknown protocol: ${protocol}`);
    }

    this.streams.set(protocol, stream);
    this.currentProtocol = protocol;
    return stream;
  }

  /**
   * 获取当前流
   */
  getCurrentStream(): BaseAudioStream | null {
    return this.currentProtocol ? this.streams.get(this.currentProtocol) || null : null;
  }

  /**
   * 销毁所有流
   */
  destroyAll(): void {
    this.streams.forEach(stream => stream.destroy());
    this.streams.clear();
    this.currentProtocol = null;
  }
}

// 导出
export const audioStreamManager = new AudioStreamManager();
