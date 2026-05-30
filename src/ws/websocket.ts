import type { WSMessage } from '../types/api';

/**
 * WebSocket 消息类型（与服务器匹配）
 */
export enum WSMessageType {
  // 连接相关
  CONNECTED = 'connected',
  SUBSCRIBED = 'subscribed',

  // 用户事件 (与服务器 member_joined/member_left 匹配)
  USER_JOINED = 'member_joined',
  USER_LEFT = 'member_left',
  USER_SPEAKING_START = 'user_speaking_start',
  USER_SPEAKING_STOP = 'user_speaking_stop',

  // 权限事件
  MUTED = 'muted',
  UNMUTED = 'unmuted',
  KICKED = 'kicked',

  // 翻译事件
  TRANSLATION_TEXT = 'translation_text',
  TRANSLATION_STARTED = 'translation_started',
  TRANSLATION_STOPPED = 'translation_stopped',

  // 敲门事件
  KNOCK = 'knock',
  KNOCK_ACCEPTED = 'knock_accepted',
  KNOCK_REJECTED = 'knock_rejected',
}

/**
 * 客户端发送的消息类型
 */
export enum ClientMessageType {
  SUBSCRIBE = 'subscribe',
  UNSUBSCRIBE = 'unsubscribe',
  PING = 'ping',
}

/**
 * WebSocket 事件监听器
 */
export type WSEventListener = (message: WSMessage) => void;

/**
 * WebSocket 连接状态
 */
export enum WSConnectionState {
  CONNECTING = 'connecting',
  CONNECTED = 'connected',
  DISCONNECTED = 'disconnected',
  ERROR = 'error',
}

/**
 * WebSocket 客户端
 */
export class WSClient {
  private ws: WebSocket | null = null;
  private url: string = '';
  private listeners: Map<string, Set<WSEventListener>> = new Map();
  private reconnectAttempts: number = 0;
  private maxReconnectAttempts: number = 5;
  private reconnectDelay: number = 3000;
  private pingInterval: number | null = null;
  private pingIntervalMs: number = 30000;
  private state: WSConnectionState = WSConnectionState.DISCONNECTED;

  /**
   * 连接到 WebSocket 服务器
   */
  connect(url: string): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        resolve();
        return;
      }

      this.url = url;
      this.state = WSConnectionState.CONNECTING;

      try {
        this.ws = new WebSocket(url);

        this.ws.onopen = () => {
          console.log('[WS] Connected to', url);
          this.state = WSConnectionState.CONNECTED;
          this.reconnectAttempts = 0;
          this.startPing();
          resolve();
        };

        this.ws.onmessage = (event) => {
          try {
            const message: WSMessage = JSON.parse(event.data);
            this.handleMessage(message);
          } catch (e) {
            console.error('[WS] Failed to parse message:', e);
          }
        };

        this.ws.onerror = (error) => {
          console.error('[WS] Error:', error);
          this.state = WSConnectionState.ERROR;
        };

        this.ws.onclose = () => {
          console.log('[WS] Disconnected');
          this.state = WSConnectionState.DISCONNECTED;
          this.stopPing();
          this.attemptReconnect();
        };
      } catch (error) {
        this.state = WSConnectionState.ERROR;
        reject(error);
      }
    });
  }

  /**
   * 断开连接
   */
  disconnect(): void {
    this.maxReconnectAttempts = 0; // 防止自动重连
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.stopPing();
  }

  /**
   * 订阅房间
   */
  subscribe(roomId: string, userId: string): void {
    this.send({
      type: ClientMessageType.SUBSCRIBE,
      room_id: roomId,
      user_id: userId,
    });
  }

  /**
   * 取消订阅
   */
  unsubscribe(roomId: string): void {
    this.send({
      type: ClientMessageType.UNSUBSCRIBE,
      room_id: roomId,
    });
  }

  /**
   * 发送消息
   */
  private send(data: object): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(data));
    }
  }

  /**
   * 处理接收到的消息
   */
  private handleMessage(message: WSMessage): void {
    const { type } = message;

    // 打印所有接收到的推送消息
    console.log('[WS] 收到推送消息:', JSON.stringify(message, null, 2));

    // 触发特定类型监听器
    const typeListeners = this.listeners.get(type);
    if (typeListeners) {
      typeListeners.forEach(listener => listener(message));
    }

    // 触发全局监听器
    const allListeners = this.listeners.get('*');
    if (allListeners) {
      allListeners.forEach(listener => listener(message));
    }
  }

  /**
   * 添加事件监听器
   */
  on(event: string, listener: WSEventListener): void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(listener);
  }

  /**
   * 移除事件监听器
   */
  off(event: string, listener: WSEventListener): void {
    const eventListeners = this.listeners.get(event);
    if (eventListeners) {
      eventListeners.delete(listener);
    }
  }

  /**
   * 清除所有监听器
   */
  clearListeners(): void {
    this.listeners.clear();
  }

  /**
   * 启动心跳
   */
  private startPing(): void {
    this.pingInterval = window.setInterval(() => {
      this.send({ type: ClientMessageType.PING });
    }, this.pingIntervalMs);
  }

  /**
   * 停止心跳
   */
  private stopPing(): void {
    if (this.pingInterval !== null) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }

  /**
   * 尝试重连
   */
  private attemptReconnect(): void {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      console.log('[WS] Max reconnect attempts reached');
      return;
    }

    this.reconnectAttempts++;
    console.log(`[WS] Attempting reconnect (${this.reconnectAttempts}/${this.maxReconnectAttempts})...`);

    setTimeout(() => {
      if (this.url) {
        this.connect(this.url).catch(console.error);
      }
    }, this.reconnectDelay);
  }

  /**
   * 获取连接状态
   */
  getState(): WSConnectionState {
    return this.state;
  }

  /**
   * 是否已连接
   */
  isConnected(): boolean {
    return this.state === WSConnectionState.CONNECTED;
  }
}

// 导出单例
export const wsClient = new WSClient();
