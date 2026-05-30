/**
 * WebRTC 信令服务
 * 处理 WebRTC 连接的信令交换（offer/answer/ICE candidates）
 */

import { WSClient, wsClient, WSMessageType } from '../ws/websocket';

export interface SignalingMessage {
  type: 'offer' | 'answer' | 'ice-candidate' | 'join' | 'leave' | 'error';
  roomId: string;
  userId?: string;
  targetUserId?: string;
  payload?: RTCSessionDescriptionInit | RTCIceCandidateInit | any;
}

export interface WebRTCSignalConfig {
  serverUrl: string;
  roomId: string;
  userId: string;
  onOffer?: (offer: RTCSessionDescriptionInit, fromUserId: string) => void;
  onAnswer?: (answer: RTCSessionDescriptionInit, fromUserId: string) => void;
  onIceCandidate?: (candidate: RTCIceCandidate, fromUserId: string) => void;
  onUserJoined?: (userId: string) => void;
  onUserLeft?: (userId: string) => void;
  onError?: (error: Error) => void;
  onConnected?: () => void;
  onDisconnected?: () => void;
}

export class WebRTCSignalingClient {
  private client: WSClient;
  private config: WebRTCSignalConfig;
  private reconnectAttempts: number = 0;
  private maxReconnectAttempts: number = 5;
  private reconnectDelay: number = 1000;

  constructor(config: WebRTCSignalConfig, client?: WSClient) {
    this.config = config;
    this.client = client || new WSClient();
  }

  /**
   * 连接到信令服务器
   */
  async connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.client.connect(this.config.serverUrl)
        .then(() => {
          console.log('[WebRTC Signaling] Connected to server');
          this.reconnectAttempts = 0;

          // 发送加入房间消息
          this.sendMessage({
            type: 'join',
            roomId: this.config.roomId,
            userId: this.config.userId,
          });

          // 监听 WebRTC 相关消息
          this.client.on('*', (message: any) => {
            if (message.type?.startsWith('webrtc_')) {
              this.handleMessage(message);
            }
          });

          this.config.onConnected?.();
          resolve();
        })
        .catch(reject);

      this.client.on('error', (error: any) => {
        console.error('[WebRTC Signaling] Error:', error);
        this.config.onError?.(error);
      });
    });
  }

  /**
   * 断开连接
   */
  disconnect(): void {
    this.reconnectAttempts = this.maxReconnectAttempts;

    if (this.client.isConnected()) {
      this.sendMessage({
        type: 'leave',
        roomId: this.config.roomId,
        userId: this.config.userId,
      });
    }

    this.client.disconnect();
  }

  /**
   * 发送 Offer
   */
  sendOffer(offer: RTCSessionDescriptionInit, targetUserId: string): void {
    console.log('[WebRTC Signaling] Sending offer to', targetUserId);
    this.sendMessage({
      type: 'offer',
      roomId: this.config.roomId,
      userId: this.config.userId,
      targetUserId: targetUserId,
      payload: offer,
    });
  }

  /**
   * 发送 Answer
   */
  sendAnswer(answer: RTCSessionDescriptionInit, targetUserId: string): void {
    console.log('[WebRTC Signaling] Sending answer to', targetUserId);
    this.sendMessage({
      type: 'answer',
      roomId: this.config.roomId,
      userId: this.config.userId,
      targetUserId: targetUserId,
      payload: answer,
    });
  }

  /**
   * 发送 ICE Candidate
   */
  sendIceCandidate(candidate: RTCIceCandidate, targetUserId: string): void {
    this.sendMessage({
      type: 'ice-candidate',
      roomId: this.config.roomId,
      userId: this.config.userId,
      targetUserId: targetUserId,
      payload: candidate.toJSON(),
    });
  }

  /**
   * 发送消息
   */
  private sendMessage(message: SignalingMessage): void {
    if (this.client.isConnected()) {
      this.client.send({
        type: `webrtc_${message.type}`,
        ...message,
      });
    } else {
      console.warn('[WebRTC Signaling] Not connected, cannot send message');
    }
  }

  /**
   * 处理收到的消息
   */
  private handleMessage(message: any): void {
    const msgType = message.type?.replace('webrtc_', '') as SignalingMessage['type'];
    const data = { ...message };

    if (!msgType) return;

    console.log('[WebRTC Signaling] Received message:', msgType, 'from', data.user_id);

    switch (msgType) {
      case 'offer':
        if (data.user_id !== this.config.userId) {
          this.config.onOffer?.(data.payload as RTCSessionDescriptionInit, data.user_id);
        }
        break;

      case 'answer':
        if (data.user_id !== this.config.userId) {
          this.config.onAnswer?.(data.payload as RTCSessionDescriptionInit, data.user_id);
        }
        break;

      case 'ice-candidate':
        if (data.user_id !== this.config.userId) {
          const candidate = new RTCIceCandidate(data.payload as RTCIceCandidateInit);
          this.config.onIceCandidate?.(candidate, data.user_id);
        }
        break;

      case 'join':
        if (data.user_id !== this.config.userId) {
          console.log('[WebRTC Signaling] User joined:', data.user_id);
          this.config.onUserJoined?.(data.user_id);
        }
        break;

      case 'leave':
        if (data.user_id !== this.config.userId) {
          console.log('[WebRTC Signaling] User left:', data.user_id);
          this.config.onUserLeft?.(data.user_id);
        }
        break;

      case 'error':
        console.error('[WebRTC Signaling] Server error:', data.payload);
        this.config.onError?.(new Error(data.payload));
        break;
    }
  }

  /**
   * 检查是否已连接
   */
  isConnected(): boolean {
    return this.client.isConnected();
  }
}
