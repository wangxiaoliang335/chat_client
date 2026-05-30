import { EventEmitter } from 'eventemitter3';

export interface TranslationTextData {
  target_user: string;
  request_id: string;
  room_id: string;
  source_user: string;
  original_text: string;
  translated_text: string;
  source_lang: string;
  target_lang: string;
  timestamp: number;
}

export interface OriginalSpeechData {
  room_id: string;
  source_user: string;
  original_text: string;
  source_lang: string;
  timestamp: number;
}

export enum TranslationMessageType {
  PING = 'ping',
  PONG = 'pong',
  SUBSCRIBE = 'subscribe',
  SUBSCRIBED = 'subscribed',
  TRANSLATION_TEXT = 'translation_text',
  ORIGINAL_SPEECH_TEXT = 'original_speech_text',
  CACHED_TEXTS = 'cached_texts',
  CONNECTED = 'connected',
}

type TranslationEventType = 
  | TranslationMessageType.TRANSLATION_TEXT
  | TranslationMessageType.ORIGINAL_SPEECH_TEXT
  | TranslationMessageType.SUBSCRIBED
  | TranslationMessageType.CONNECTED;

export class TranslationWebSocket extends EventEmitter {
  private ws: WebSocket | null = null;
  private serverHost: string;
  private userId: string;
  private roomId: string;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private reconnectDelay = 3000;
  private isManualClose = false;

  constructor(serverHost: string, userId: string, roomId: string) {
    super();
    this.serverHost = serverHost;
    this.userId = userId;
    this.roomId = roomId;
  }

  connect(): void {
    const wsUrl = `ws://${this.serverHost}/ws?user_id=${this.userId}&room=${this.roomId}`;
    console.log('[TranslationWS] Connecting to:', wsUrl);

    this.isManualClose = false;
    this.ws = new WebSocket(wsUrl);

    this.ws.onopen = () => {
      console.log(`[TranslationWS] WebSocket connected (attempt #${this.reconnectAttempts || 1})`);
      this.reconnectAttempts = 0;
      this.subscribe();
      this.startHeartbeat();
      this.emit(TranslationMessageType.CONNECTED);
    };

    this.ws.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);
        this.handleMessage(message);
      } catch (error) {
        console.error('[TranslationWS] Failed to parse message:', error);
      }
    };

    this.ws.onerror = (error) => {
      console.error('[TranslationWS] WebSocket error:', error);
    };

    this.ws.onclose = (event) => {
      console.log('[TranslationWS] WebSocket closed, code:', event.code, 'reason:', event.reason);
      this.stopHeartbeat();

      if (!this.isManualClose) {
        this.scheduleReconnect();
      }
    };
  }

  private subscribe(): void {
    this.send({
      type: TranslationMessageType.SUBSCRIBE,
      data: {
        user_id: this.userId,
        room_id: this.roomId,
      },
    });
  }

  private send(data: object): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(data));
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      this.send({ type: TranslationMessageType.PING });
    }, 30000); // 每30秒心跳一次
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
    }

    this.reconnectAttempts++;
    const delay = Math.min(this.reconnectDelay * Math.min(this.reconnectAttempts, 10), 30000);
    console.log(`[TranslationWS] Scheduling reconnect #${this.reconnectAttempts} in ${delay}ms`);

    this.reconnectTimer = setTimeout(() => {
      console.log(`[TranslationWS] Attempting reconnect #${this.reconnectAttempts}...`);
      this.connect();
    }, delay);
  }

  private handleMessage(message: { type: string; data?: any }): void {
    const { type, data } = message;

    // 打印所有接收到的推送消息
    console.log('[TranslationWS] 收到推送消息:', JSON.stringify(message, null, 2));

    switch (type) {
      case TranslationMessageType.CONNECTED:
        console.log('[TranslationWS] 服务已连接:', data?.message);
        this.emit(TranslationMessageType.CONNECTED, data);
        break;

      case TranslationMessageType.SUBSCRIBED:
        console.log('[TranslationWS] 已订阅房间:', data?.room_id || this.roomId);
        this.emit(TranslationMessageType.SUBSCRIBED, data);
        break;

      case TranslationMessageType.TRANSLATION_TEXT:
        console.log('[TranslationWS] 收到翻译文本:', data);
        if (data && data.translated_text) {
          this.emit(TranslationMessageType.TRANSLATION_TEXT, data as TranslationTextData);
        } else {
          console.warn('[TranslationWS] translation_text 消息缺少必要字段:', data);
        }
        break;

      case TranslationMessageType.ORIGINAL_SPEECH_TEXT:
        console.log('[TranslationWS] 收到原始语音文本:', data);
        if (data && data.original_text) {
          this.emit(TranslationMessageType.ORIGINAL_SPEECH_TEXT, data as OriginalSpeechData);
        } else {
          console.warn('[TranslationWS] original_speech_text 消息缺少必要字段:', data);
        }
        break;

      case TranslationMessageType.CACHED_TEXTS:
        console.log('[TranslationWS] 收到缓存文本:', data);
        if (data?.texts && Array.isArray(data.texts)) {
          data.texts.forEach((text: TranslationTextData) => {
            this.emit(TranslationMessageType.TRANSLATION_TEXT, text);
          });
        }
        break;

      case TranslationMessageType.PONG:
        console.log('[TranslationWS] 心跳响应');
        break;

      default:
        console.log('[TranslationWS] 未知消息类型:', type, '数据:', data);
    }
  }

  disconnect(): void {
    this.isManualClose = true;
    this.stopHeartbeat();

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }
}

// 单例管理器
class TranslationClientManager {
  private clients: Map<string, TranslationWebSocket> = new Map();
  private serverHost: string = '47.107.33.154:8086';

  getClient(userId: string, roomId: string): TranslationWebSocket {
    const key = `${userId}:${roomId}`;
    
    let client = this.clients.get(key);
    if (!client) {
      client = new TranslationWebSocket(this.serverHost, userId, roomId);
      this.clients.set(key, client);
    }
    return client;
  }

  removeClient(userId: string, roomId: string): void {
    const key = `${userId}:${roomId}`;
    const client = this.clients.get(key);
    if (client) {
      client.disconnect();
      this.clients.delete(key);
    }
  }

  disconnectAll(): void {
    this.clients.forEach((client) => client.disconnect());
    this.clients.clear();
  }
}

export const translationClientManager = new TranslationClientManager();
