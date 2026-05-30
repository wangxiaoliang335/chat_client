import { create } from 'zustand';
import { v4 as uuidv4 } from 'uuid';
import type { Room, RoomMember, UserRole } from '../types/api';
import { WSMessageType } from '../ws/websocket';
import { wsClient } from '../ws/websocket';
import { translationClientManager, TranslationTextData, TranslationMessageType } from '../ws/translationWebSocket';
import { api } from '../api/chatroom';
import { audioStreamManager, StreamProtocol, StreamState } from '../audio/AudioStream';

interface User {
  user_id: string;
  nickname?: string;
}

interface TranslationMessage {
  id: string;
  requestId: string;
  sourceUser: string;
  originalText: string;
  translatedText: string;
  sourceLang: string;
  targetLang: string;
  timestamp: number;
}

interface ChatRoomState {
  // 服务器配置
  serverUrl: string;
  setServerUrl: (url: string) => void;

  // 当前用户
  currentUser: User | null;
  setCurrentUser: (user: User | null) => void;

  // 房间列表
  rooms: Room[];
  setRooms: (rooms: Room[]) => void;
  fetchRooms: () => Promise<void>;

  // 当前房间
  currentRoom: Room | null;
  setCurrentRoom: (room: Room | null) => void;
  joinRoom: (roomId: string, role: UserRole) => Promise<void>;
  leaveRoom: () => Promise<void>;

  // 房间成员
  members: RoomMember[];
  setMembers: (members: RoomMember[]) => void;
  fetchMembers: () => Promise<void>;

  // 正在说话的用户
  speakingUsers: string[];
  setSpeakingUsers: (users: string[]) => void;

  // 翻译
  translationStreams: Map<string, string>;
  addTranslationStream: (userId: string, url: string) => void;
  removeTranslationStream: (userId: string) => void;

  // 翻译文本消息
  translationMessages: TranslationMessage[];
  addTranslationMessage: (message: TranslationMessage) => void;
  clearTranslationMessages: () => void;

  // WebSocket 状态
  wsConnected: boolean;
  setWsConnected: (connected: boolean) => void;
  connectWebSocket: (roomId: string) => Promise<void>;
  disconnectWebSocket: () => void;

  // 翻译 WebSocket
  translationWsConnected: boolean;
  connectTranslationWebSocket: () => void;
  disconnectTranslationWebSocket: () => void;

  // 音频推流
  streamState: StreamState;
  setStreamState: (state: StreamState) => void;
  streamProtocol: StreamProtocol;
  setStreamProtocol: (protocol: StreamProtocol) => void;
  startSpeaking: (rtmpUrl?: string) => Promise<void>;
  stopSpeaking: () => void;

  // 权限
  canPublish: boolean;
  setCanPublish: (can: boolean) => void;
  checkPublishPermission: () => Promise<void>;

  // UI 状态
  isLoading: boolean;
  setIsLoading: (loading: boolean) => void;
  error: string | null;
  setError: (error: string | null) => void;

  // 敲门申请（房主用）
  knockRequests: Map<string, { user_id: string; message: string }>;
  addKnockRequest: (roomId: string, userId: string, message: string) => void;
  removeKnockRequest: (roomId: string) => void;

  // 重置状态
  reset: () => void;
}

const initialState = {
  serverUrl: 'http://47.107.33.154:8085',
  currentUser: null,
  rooms: [],
  currentRoom: null,
  members: [],
  speakingUsers: [],
  translationStreams: new Map(),
  translationMessages: [],
  wsConnected: false,
  translationWsConnected: false,
  streamState: StreamState.IDLE,
  streamProtocol: StreamProtocol.WEBRTC,
  canPublish: false,
  isLoading: false,
  error: null,
  knockRequests: new Map(),
};

export const useChatRoomStore = create<ChatRoomState>((set, get) => ({
  ...initialState,

  setServerUrl: (url) => {
    api.setBaseURL(url);
    set({ serverUrl: url });
  },

  setCurrentUser: (user) => set({ currentUser: user }),

  setRooms: (rooms) => set({ rooms }),

  fetchRooms: async () => {
    try {
      set({ isLoading: true, error: null });
      const response = await api.getRooms();
      console.log('[Store] fetchRooms 响应:', response);
      
      // 兼容 {code: 0, data: {rooms: []}} 和 {status: 'ok', rooms: []} 格式
      let rooms = [];
      if (response.code === 0 && response.data?.rooms) {
        rooms = response.data.rooms;
      } else if (response.status === 'ok' && response.rooms) {
        rooms = response.rooms;
      } else if (Array.isArray(response.data)) {
        rooms = response.data;
      } else if (Array.isArray(response)) {
        rooms = response;
      }
      
      console.log('[Store] 获取到的房间列表:', rooms);
      set({ rooms });
    } catch (error: any) {
      console.error('[Store] fetchRooms 错误:', error);
      set({ error: error.message });
    } finally {
      set({ isLoading: false });
    }
  },

  setCurrentRoom: (room) => set({ currentRoom: room }),

  joinRoom: async (roomId, role) => {
    const { currentUser } = get();
    if (!currentUser) {
      set({ error: '请先登录' });
      return;
    }

    try {
      set({ isLoading: true, error: null });
      console.log('[Store] joinRoom 开始:', { roomId, role, userId: currentUser.user_id });
      
      const response = await api.joinRoom(roomId, {
        user_id: currentUser.user_id,
        role,
      });
      console.log('[Store] joinRoom API 响应:', response);

      // 兼容 {code: 0} 和 {status: 'ok'}
      if (response.code === 0 || response.status === 'ok') {
        console.log('[Store] 加入房间 API 成功');
        
        // 获取房间信息（如果 getRoom 失败，使用 joinRoom 返回的数据）
        console.log('[Store] 开始获取房间信息:', roomId);
        let roomData = null;
        try {
          const roomResponse = await api.getRoom(roomId);
          console.log('[Store] getRoom 原始响应:', roomResponse);
          
          // 兼容两种响应格式
          if (roomResponse.code === 0 || roomResponse.status === 'ok') {
            // 服务器返回 {status: 'ok', room: {...}}，房间对象在 room 字段里
            roomData = roomResponse.data?.room || roomResponse.room || roomResponse.data || roomResponse;
            console.log('[Store] 房间数据:', roomData);
          }
        } catch (roomError) {
          console.warn('[Store] getRoom 失败，使用备用数据:', roomError);
          // 如果 getRoom 失败，从 joinRoom 响应和已有数据构建房间信息
          roomData = {
            room_id: roomId,
            name: roomId, // 备用名称
          };
        }
        
        if (roomData) {
          console.log('[Store] 设置 currentRoom:', roomData);
          set({ currentRoom: roomData });
        } else {
          console.error('[Store] roomData 为空，未设置 currentRoom');
        }
        
        // 获取成员列表
        console.log('[Store] 开始获取成员列表');
        await get().fetchMembers();
        console.log('[Store] 成员列表获取完成');
        
        // 连接 WebSocket
        console.log('[Store] 开始连接 WebSocket');
        await get().connectWebSocket(roomId);
        console.log('[Store] WebSocket 连接完成');

        // 连接翻译 WebSocket
        console.log('[Store] 开始连接翻译 WebSocket');
        get().connectTranslationWebSocket();
      } else {
        console.error('[Store] 加入房间失败:', response);
      }
    } catch (error: any) {
      console.error('[Store] joinRoom 捕获错误:', error);
      set({ error: error.message });
    } finally {
      console.log('[Store] joinRoom finally, 关闭 loading');
      set({ isLoading: false });
    }
  },

  leaveRoom: async () => {
    const { currentRoom, currentUser } = get();
    if (!currentRoom || !currentUser) return;

    try {
      await api.leaveRoom(currentRoom.room_id, {
        user_id: currentUser.user_id,
      });
    } catch (error) {
      console.error('Leave room error:', error);
    } finally {
      get().disconnectTranslationWebSocket();
      get().disconnectWebSocket();
      set({
        currentRoom: null,
        members: [],
        speakingUsers: [],
        translationStreams: new Map(),
        translationMessages: [],
        canPublish: false,
      });
    }
  },

  setMembers: (members) => set({ members }),

  fetchMembers: async () => {
    const { currentRoom } = get();
    if (!currentRoom) return;

    try {
      const response = await api.getRoomMembers(currentRoom.room_id);
      console.log('[Store] getRoomMembers 响应:', response);
      
      // 兼容 {code: 0, data: {members: []}} 和 {status: 'ok', members: []} 格式
      let members = [];
      if (response.code === 0 && response.data?.members) {
        members = response.data.members;
      } else if (response.status === 'ok' && response.members) {
        members = response.members;
      }
      
      console.log('[Store] 成员列表:', members);
      set({ members });
    } catch (error) {
      console.error('Fetch members error:', error);
    }
  },

  setSpeakingUsers: (users) => set({ speakingUsers: users }),

  addTranslationStream: (userId, url) => {
    set((state) => {
      const newStreams = new Map(state.translationStreams);
      newStreams.set(userId, url);
      return { translationStreams: newStreams };
    });
  },

  removeTranslationStream: (userId) => {
    set((state) => {
      const newStreams = new Map(state.translationStreams);
      newStreams.delete(userId);
      return { translationStreams: newStreams };
    });
  },

  translationMessages: [],
  addTranslationMessage: (message) => {
    set((state) => ({
      translationMessages: [...state.translationMessages.slice(-49), message], // 保留最近50条
    }));
  },
  clearTranslationMessages: () => set({ translationMessages: [] }),

  setWsConnected: (connected) => set({ wsConnected: connected }),

  connectWebSocket: async (roomId) => {
    const { currentUser, serverUrl } = get();
    if (!currentUser) return;

    try {
      set({ isLoading: true });

      // 直接构建 WebSocket URL（根据文档格式）
      const wsBase = serverUrl.replace('http://', 'ws://').replace('https://', 'wss://').replace(':8085', ':8086');
      const wsUrl = `ws://47.107.33.154:8086/ws?room=${roomId}&user=${currentUser.user_id}`;
      console.log('[Store] WebSocket 连接地址:', wsUrl);

      // 清理旧监听器
      wsClient.clearListeners();

        // 注册事件监听
        wsClient.on(WSMessageType.USER_JOINED, (msg) => {
          console.log('[WebSocket] 用户加入:', msg);
          get().fetchMembers();
        });

        wsClient.on(WSMessageType.USER_LEFT, (msg) => {
          console.log('[WebSocket] 用户离开:', msg);
          get().fetchMembers();
        });

        wsClient.on(WSMessageType.USER_SPEAKING_START, (msg) => {
          console.log('[WebSocket] 用户开始说话:', msg);
          get().setSpeakingUsers([...get().speakingUsers, msg.user_id]);
        });

        wsClient.on(WSMessageType.USER_SPEAKING_STOP, (msg) => {
          console.log('[WebSocket] 用户停止说话:', msg);
          set({
            speakingUsers: get().speakingUsers.filter(id => id !== msg.user_id),
          });
        });

        wsClient.on(WSMessageType.MUTED, (msg) => {
          console.log('[WebSocket] 被禁言:', msg);
          if (msg.user_id === get().currentUser?.user_id) {
            get().setCanPublish(false);
            get().stopSpeaking();
          }
        });

        wsClient.on(WSMessageType.UNMUTED, (msg) => {
          console.log('[WebSocket] 被解除禁言:', msg);
          if (msg.user_id === get().currentUser?.user_id) {
            get().checkPublishPermission();
          }
        });

        wsClient.on(WSMessageType.KNOCK, (msg) => {
          console.log('[WebSocket] 敲门请求:', msg);
          get().addKnockRequest(msg.room_id, msg.knocker_id, msg.message || '');
        });

        // 连接 WebSocket
        console.log('[Store] 开始连接 WebSocket:', wsUrl);
        await wsClient.connect(wsUrl);

        // 发送订阅消息
        wsClient.subscribe(roomId, currentUser.user_id);

        set({ wsConnected: true });
    } catch (error: any) {
      console.error('[Store] WebSocket 连接失败:', error);
      set({ error: error.message, wsConnected: false });
    } finally {
      set({ isLoading: false });
    }
  },

  disconnectWebSocket: () => {
    const { currentRoom } = get();
    if (currentRoom) {
      wsClient.unsubscribe(currentRoom.room_id);
    }
    wsClient.disconnect();
    set({ wsConnected: false });
  },

  translationWsConnected: false,

  connectTranslationWebSocket: () => {
    const { currentUser, currentRoom } = get();
    if (!currentUser || !currentRoom) {
      console.warn('[Store] Cannot connect translation WS: missing user or room');
      return;
    }

    console.log('[Store] Connecting translation WebSocket for user:', currentUser.user_id, 'room:', currentRoom.room_id);

    const client = translationClientManager.getClient(currentUser.user_id, currentRoom.room_id);

    // 监听翻译文本消息
    client.on(TranslationMessageType.TRANSLATION_TEXT, (data: TranslationTextData) => {
      console.log('[Store] Received translation text:', data);
      get().addTranslationMessage({
        id: uuidv4(),
        requestId: data.request_id,
        sourceUser: data.source_user,
        originalText: data.original_text,
        translatedText: data.translated_text,
        sourceLang: data.source_lang,
        targetLang: data.target_lang,
        timestamp: data.timestamp,
      });
    });

    // 监听连接成功
    client.on(TranslationMessageType.CONNECTED, () => {
      console.log('[Store] Translation WebSocket connected');
      set({ translationWsConnected: true });
    });

    // 监听订阅成功
    client.on(TranslationMessageType.SUBSCRIBED, (data) => {
      console.log('[Store] Translation WebSocket subscribed:', data);
    });

    // 监听原始语音文本
    client.on(TranslationMessageType.ORIGINAL_SPEECH_TEXT, (data) => {
      console.log('[Store] Received original speech text:', data);
    });

    // 如果未连接，则连接
    if (!client.isConnected()) {
      client.connect();
    } else {
      set({ translationWsConnected: true });
    }
  },

  disconnectTranslationWebSocket: () => {
    const { currentUser, currentRoom } = get();
    if (currentUser && currentRoom) {
      translationClientManager.removeClient(currentUser.user_id, currentRoom.room_id);
    }
    set({ translationWsConnected: false });
  },

  setStreamState: (state) => set({ streamState: state }),

  setStreamProtocol: (protocol) => set({ streamProtocol: protocol }),

  startSpeaking: async (rtmpUrl, mp3Path?, mp3StartOffset: number = 30) => {
    const { streamProtocol, canPublish, currentUser, currentRoom } = get();

    if (!canPublish) {
      set({ error: '没有发言权限' });
      return;
    }

    try {
      const stream = audioStreamManager.createStream(streamProtocol);

      // 监听状态变化
      stream.on(StreamState.STREAMING, () => set({ streamState: StreamState.STREAMING }));

      const url = rtmpUrl || `rtmp://47.107.33.154/live/${currentRoom?.room_id}_${currentUser?.user_id}`;
      await stream.connect(url, mp3Path, mp3StartOffset);
      await stream.startStream();

      set({ streamState: StreamState.STREAMING });
    } catch (error: any) {
      set({ error: error.message, streamState: StreamState.ERROR });
    }
  },

  stopSpeaking: () => {
    const stream = audioStreamManager.getCurrentStream();
    if (stream) {
      stream.stopStream();
      stream.disconnect();
      stream.destroy();
    }
    set({ streamState: StreamState.CONNECTED });
  },

  setCanPublish: (can) => set({ canPublish: can }),

  checkPublishPermission: async () => {
    const { currentRoom, currentUser } = get();
    if (!currentRoom || !currentUser) return;

    try {
      const response = await api.checkPublishPermission(currentRoom.room_id, currentUser.user_id);
      console.log('[Store] checkPublishPermission 响应:', response);
      
      // 兼容 {code: 0, data: {can_publish: true}} 和 {status: 'ok', can_publish: true} 格式
      const canPublish = response.data?.can_publish ?? response.can_publish ?? false;
      
      if (response.code === 0 || response.status === 'ok') {
        set({ canPublish });
        console.log('[Store] canPublish 设置为:', canPublish);
      }
    } catch (error) {
      console.error('Check permission error:', error);
    }
  },

  setIsLoading: (loading) => set({ isLoading: loading }),

  setError: (error) => set({ error }),

  addKnockRequest: (roomId, userId, message) => {
    set((state) => {
      const newRequests = new Map(state.knockRequests);
      newRequests.set(roomId, { user_id: userId, message });
      return { knockRequests: newRequests };
    });
  },

  removeKnockRequest: (roomId) => {
    set((state) => {
      const newRequests = new Map(state.knockRequests);
      newRequests.delete(roomId);
      return { knockRequests: newRequests };
    });
  },

  reset: () => {
    get().disconnectWebSocket();
    audioStreamManager.destroyAll();
    set(initialState);
  },
}));

// 便捷的 hook：初始化游客用户
export function initGuestUser() {
  const userId = `guest_${uuidv4().substring(0, 8)}`;
  useChatRoomStore.getState().setCurrentUser({ user_id: userId });
  return userId;
}
