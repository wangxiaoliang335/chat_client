import { useEffect, useRef, useState, useCallback } from 'react';
import flvjs from 'flv.js';

// 确保 flvjs 在 window 上可用（某些场景需要）
if (typeof window !== 'undefined') {
  (window as any).flvjs = flvjs;
}

// 静默替换 console.warn 来隐藏 flv.js 的静音帧警告
const originalWarn = console.warn;
console.warn = function(...args: any[]) {
  // 过滤掉 MP4Remuxer 的静音帧警告
  if (typeof args[0] === 'string' && args[0].includes('Large audio timestamp gap')) {
    return; // 不打印静音帧警告
  }
  originalWarn.apply(console, args);
};

// 获取带时间戳的日志前缀（本地时间）
const logTime = () => {
  const now = new Date();
  const h = now.getHours().toString().padStart(2, '0');
  const m = now.getMinutes().toString().padStart(2, '0');
  const s = now.getSeconds().toString().padStart(2, '0');
  const ms = now.getMilliseconds().toString().padStart(3, '0');
  return `${h}:${m}:${s}.${ms}`;
};

interface TranslationStream {
  requestId: string;
  streamName: string;
  streamUrl?: string;  // API 返回的完整流地址
  toLang: string;
  sourceUser: string;
}

interface TranslationPlayerProps {
  serverUrl: string;
  streams: TranslationStream[];
  onStreamEnded?: (requestId: string) => void;
}

export const TranslationPlayer: React.FC<TranslationPlayerProps> = ({
  serverUrl,
  streams,
  onStreamEnded,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const playersRef = useRef<Map<string, any>>(new Map());
  const [playingStreams, setPlayingStreams] = useState<Set<string>>(new Set());

  // stopStream 定义在 playStream 之前，因为 playStream 需要引用它
  const stopStream = useCallback((requestId: string) => {
    const player = playersRef.current.get(requestId);
    if (player) {
      // 清理统计 interval
      if ((player as any).statsInterval) {
        clearInterval((player as any).statsInterval);
      }

      player.pause();
      player.unload();
      player.detachMediaElement();
      player.destroy();
      playersRef.current.delete(requestId);
      setPlayingStreams(prev => {
        const next = new Set(prev);
        next.delete(requestId);
        return next;
      });

      // 移除视频元素
      const video = document.getElementById(`translation-video-${requestId}`);
      if (video && containerRef.current) {
        containerRef.current.removeChild(video);
      }

      console.log(`[${logTime()}] [TranslationPlayer] Playback stopped:`, requestId);
      onStreamEnded?.(requestId);
    }
  }, [onStreamEnded]);

  const playStream = useCallback((stream: TranslationStream) => {
    console.log(`[${logTime()}] [TranslationPlayer] playStream called:`, {
      requestId: stream.requestId,
      streamName: stream.streamName,
      toLang: stream.toLang,
      sourceUser: stream.sourceUser
    });

    if (playersRef.current.has(stream.requestId)) {
      console.log(`[${logTime()}] [TranslationPlayer] Already playing:`, stream.requestId);
      return;
    }

    const container = containerRef.current;
    if (!container) {
      console.error(`[${logTime()}] [TranslationPlayer] Container not available`);
      return;
    }

    if (!flvjs.isSupported()) {
      console.error(`[${logTime()}] [TranslationPlayer] flv.js is not supported in this browser`);
      return;
    }

    // 构建播放地址
    // 优先使用 API 返回的 stream_url，否则使用旧的命名方式
    let playUrl: string;
    if (stream.streamUrl) {
      // 从 serverUrl 提取协议和域名（不含端口），用于替换 localhost
      // serverUrl 格式: http://47.107.33.154:8089
      const serverBase = serverUrl.split(':')[0] + ':' + serverUrl.split(':')[1] + ':8089';
      
      // 将 rtmp://localhost:1935/live/xxx 转换为服务器外网地址
      playUrl = stream.streamUrl
        .replace('rtmp://localhost:1935', serverBase);
      console.log(`[${logTime()}] [TranslationPlayer] Using API stream_url, converted to:`, playUrl);
    } else {
      // 旧的备用方式：基于 streamName 构建
      playUrl = `${serverUrl}/live/${stream.streamName}.flv`;
      console.log(`[${logTime()}] [TranslationPlayer] Using legacy streamName, URL:`, playUrl);
    }
    console.log(`[${logTime()}] [TranslationPlayer] Creating player for URL:`, playUrl);

    // 创建视频元素
    const video = document.createElement('video');
    video.id = `translation-video-${stream.requestId}`;
    video.style.width = '0px';
    video.style.height = '0px';
    video.style.position = 'absolute';
    video.style.opacity = '0';
    video.style.pointerEvents = 'none';
    video.muted = false;
    video.volume = 1.0;
    video.setAttribute('playsinline', '');
    container.appendChild(video);
    console.log(`[${logTime()}] [TranslationPlayer] Video element created:`, video.id);

    const player = flvjs.createPlayer({
      type: 'flv',
      url: playUrl,
      isLive: true,
      hasAudio: true,
      hasVideo: false,
      enableWorker: false,
      enableStashBuffer: true,
      stashInitialSize: 384,
      fixAudioTimestampGap: false,
      lazyLoad: true,
      autoCleanupSourceBuffer: true,
      autoCleanupMinBackwardDuration: 3,
    });
    console.log(`[${logTime()}] [TranslationPlayer] flv player created`);

    let retryCount = 0;
    let retryDelay = 2000;
    let maxRetries = 100;

    const doRetry = () => {
      if (!playersRef.current.has(stream.requestId)) return;
      if (retryCount >= maxRetries) {
        console.log(`[${logTime()}] [TranslationPlayer] Max retries (${maxRetries}) reached for:`, stream.requestId);
        stopStream(stream.requestId);
        return;
      }

      retryCount++;
      console.log(`[${logTime()}] [TranslationPlayer] Retrying #${retryCount}/${maxRetries} in ${retryDelay}ms...`);
      player.unload();
      player.load();
      retryDelay = Math.min(retryDelay * 1.5, 30000);
    };

    player.on(flvjs.Events.ERROR, (errType: any, errDetail: any) => {
      console.error(`[${logTime()}] [TranslationPlayer] ERROR:`, {
        type: errType,
        detail: errDetail,
        requestId: stream.requestId
      });

      if (errType === flvjs.ErrorTypes.NETWORK_ERROR) {
        console.log(`[${logTime()}] [TranslationPlayer] Network error, scheduling retry...`);
        setTimeout(doRetry, retryDelay);
      }
    });

    player.on(flvjs.Events.LOADING_COMPLETE, () => {
      console.log(`[${logTime()}] [TranslationPlayer] Loading complete:`, stream.requestId);
    });

    player.on(flvjs.Events.MEDIA_INFO, (mediaInfo: any) => {
      console.log(`[${logTime()}] [TranslationPlayer] Media info:`, {
        requestId: stream.requestId,
        mediaInfo: mediaInfo
      });
    });

    player.on(flvjs.Events.RECOVERED_EARLY_EOF, () => {
      console.log(`[${logTime()}] [TranslationPlayer] Stream recovered after early EOF:`, stream.requestId);
    });

    // 监听缓冲状态
    player.on(flvjs.Events.STATISTICS_INFO, (info: any) => {
      if (info && info.speed === 0) {
        console.log(`[${logTime()}] [TranslationPlayer] Speed=0 detected, possible buffer stall`);
      }
    });

    player.attachMediaElement(video);
    console.log(`[${logTime()}] [TranslationPlayer] Media element attached`);

    player.load();
    console.log(`[${logTime()}] [TranslationPlayer] Player loaded`);

    // 定期打印统计信息（仅音频）
    let lastStatsTime = Date.now();
    let lastTsAudio = 0;
    const statsInterval = setInterval(() => {
      if (player && player.statisticsInfo) {
        const stats = player.statisticsInfo;
        const now = Date.now();
        const elapsed = now - lastStatsTime;
        lastStatsTime = now;

        // 检测是否有数据在流动
        const tsAudioDelta = (stats.tsAudio || 0) - lastTsAudio;
        lastTsAudio = stats.tsAudio || 0;

        console.log(`[${logTime()}] [TranslationPlayer] Stats [${stream.requestId.substring(0, 8)}]:`, {
          audioDataRate: stats.audioDataRate ? `${stats.audioDataRate.toFixed(2)} kb/s` : 'N/A',
          audioBytes: stats.audioBytes ? `${(stats.audioBytes / 1024).toFixed(2)} KB` : 'N/A',
          tsAudio: stats.tsAudio || 0,
          tsAudioDelta: tsAudioDelta,  // 新增：每秒音频时间戳增量
          bufferLatency: stats.latency ? `${stats.latency.toFixed(0)}ms` : 'N/A',
          speed: stats.speed ? `${stats.speed.toFixed(2)}x` : 'N/A',
          elapsed: `${elapsed}ms`
        });
      } else {
        const playerState = {
          attached: !!player.attached,
          readyState: video?.readyState,  // 0=没有数据, 1=有数据但未足够, 2=有足够数据, 3=有完整数据
          networkState: video?.networkState,  // 0=未初始化, 1=正在加载, 2=加载完成, 3=加载错误
          buffered: video?.buffered?.length ? `${video.buffered.length} ranges` : 'empty',
          currentTime: video?.currentTime ? `${(video.currentTime * 1000).toFixed(0)}ms` : '0ms',
          paused: video?.paused
        };
        console.log(`[${logTime()}] [TranslationPlayer] No stats [${stream.requestId.substring(0, 8)}], player state:`, playerState);
      }
    }, 2000);

    // 保存 interval 引用以便清理
    (player as any).statsInterval = statsInterval;

    player.play()
      .then(() => {
        console.log(`[${logTime()}] [TranslationPlayer] Play promise resolved:`, stream.requestId);
      })
      .catch((err: any) => {
        console.error(`[${logTime()}] [TranslationPlayer] Play promise rejected:`, {
          requestId: stream.requestId,
          error: err
        });
      });

    playersRef.current.set(stream.requestId, player);
    setPlayingStreams(prev => new Set([...prev, stream.requestId]));
    console.log(`[${logTime()}] [TranslationPlayer] Playback started:`, stream.requestId);
  }, [serverUrl, stopStream]);

  // 监听 streams 变化，自动播放/停止
  useEffect(() => {
    console.log(`[${logTime()}] [TranslationPlayer] Streams updated:`, {
      incomingStreams: streams.map(s => ({
        requestId: s.requestId,
        streamName: s.streamName,
        toLang: s.toLang,
        sourceUser: s.sourceUser
      })),
      totalCount: streams.length
    });

    const currentIds = new Set(streams.map(s => s.requestId));
    const playingIds = new Set(playersRef.current.keys());

    console.log(`[${logTime()}] [TranslationPlayer] Stream diff:`, {
      toStart: streams.filter(s => !playingIds.has(s.requestId)).map(s => s.requestId),
      toStop: [...playingIds].filter(id => !currentIds.has(id))
    });

    // 启动新流
    streams.forEach(stream => {
      if (!playingIds.has(stream.requestId)) {
        console.log(`[${logTime()}] [TranslationPlayer] Starting new stream:`, stream.requestId, stream.streamName);
        playStream(stream);
      }
    });

    // 停止已移除的流
    playingIds.forEach(requestId => {
      if (!currentIds.has(requestId)) {
        console.log(`[${logTime()}] [TranslationPlayer] Stopping removed stream:`, requestId);
        stopStream(requestId);
      }
    });
  }, [streams, playStream, stopStream]);

  // 组件卸载时清理
  useEffect(() => {
    return () => {
      playersRef.current.forEach((player, requestId) => {
        // 清理统计 interval
        if ((player as any).statsInterval) {
          clearInterval((player as any).statsInterval);
        }
        player.pause();
        player.unload();
        player.detachMediaElement();
        player.destroy();
      });
      playersRef.current.clear();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: '0px',
        height: '0px',
        overflow: 'hidden',
        zIndex: -1,
      }}
    />
  );
};
