import axios, { AxiosInstance, AxiosError } from 'axios';
import type {
  ApiResponse,
  Room,
  RoomMember,
  TranslationStream,
  CreateRoomRequest,
  JoinRoomRequest,
  LeaveRoomRequest,
  KnockRequest,
  TranslationRequest,
  CancelTranslationRequest,
  WSSubscribeRequest,
} from '../types/api';

/**
 * 聊天室 API 客户端
 * 实现了文档中的所有 HTTP 接口
 */
export class ChatRoomAPI {
  private client: AxiosInstance;

  constructor(baseURL: string = 'http://47.107.33.154:8085') {
    this.client = axios.create({
      baseURL,
      timeout: 10000,
      headers: {
        'Content-Type': 'application/json',
      },
    });

    // 响应拦截器：统一处理错误
    this.client.interceptors.response.use(
      (response) => response,
      (error: AxiosError) => {
        console.error('API Error:', error.message);
        return Promise.reject(error);
      }
    );
  }

  // ============ 房间管理 ============

  /**
   * 创建房间
   * POST /api/v1/room
   */
  async createRoom(data: CreateRoomRequest): Promise<ApiResponse<Room>> {
    const response = await this.client.post<ApiResponse<Room>>('/api/v1/room', data);
    return response.data;
  }

  /**
   * 获取房间信息
   * GET /api/v1/room/<room_id>
   */
  async getRoom(roomId: string): Promise<ApiResponse<Room>> {
    const response = await this.client.get<ApiResponse<Room>>(`/api/v1/room/${roomId}`);
    return response.data;
  }

  /**
   * 获取所有房间
   * GET /api/v1/rooms
   */
  async getRooms(): Promise<ApiResponse<{ rooms: Room[]; total: number }>> {
    const response = await this.client.get('/api/v1/rooms');
    return response.data;
  }

  /**
   * 删除房间（仅房主）
   * DELETE /api/v1/room/<room_id>?operator_id=<owner_id>
   */
  async deleteRoom(roomId: string, ownerId: string): Promise<ApiResponse> {
    const response = await this.client.delete(`/api/v1/room/${roomId}`, {
      params: { operator_id: ownerId },
    });
    return response.data;
  }

  // ============ 用户管理 ============

  /**
   * 加入房间
   * POST /api/v1/room/<room_id>/join
   */
  async joinRoom(roomId: string, data: JoinRoomRequest): Promise<ApiResponse> {
    const response = await this.client.post(`/api/v1/room/${roomId}/join`, data);
    return response.data;
  }

  /**
   * 离开房间
   * POST /api/v1/room/<room_id>/leave
   */
  async leaveRoom(roomId: string, data: LeaveRoomRequest): Promise<ApiResponse> {
    const response = await this.client.post(`/api/v1/room/${roomId}/leave`, data);
    return response.data;
  }

  /**
   * 获取房间成员
   * GET /api/v1/room/<room_id>/members
   */
  async getRoomMembers(roomId: string): Promise<ApiResponse<{ member_count: number; members: RoomMember[] }>> {
    const response = await this.client.get(`/api/v1/room/${roomId}/members`);
    return response.data;
  }

  // ============ 权限管理 ============

  /**
   * 检查发布权限
   * GET /api/v1/room/<room_id>/check-publish?user_id=<user_id>
   */
  async checkPublishPermission(roomId: string, userId: string): Promise<ApiResponse<{ can_publish: boolean; status: string }>> {
    const response = await this.client.get(`/api/v1/room/${roomId}/check-publish`, {
      params: { user_id: userId },
    });
    return response.data;
  }

  /**
   * 获取正在说话的用户
   * GET /api/v1/room/<room_id>/speaking
   */
  async getSpeakingUsers(roomId: string): Promise<ApiResponse<{ speaking_users: string[] }>> {
    const response = await this.client.get(`/api/v1/room/${roomId}/speaking`);
    return response.data;
  }

  // ============ 翻译功能 ============

  /**
   * 开始翻译
   * POST /api/v1/translation/start
   */
  async startTranslation(data: TranslationRequest): Promise<ApiResponse<{ request_id: string }>> {
    const response = await this.client.post('/api/v1/translation/start', data);
    return response.data;
  }

  /**
   * 停止翻译
   * POST /api/v1/translation/stop
   */
  async stopTranslation(data: { request_id: string }): Promise<ApiResponse> {
    const response = await this.client.post('/api/v1/translation/stop', data);
    return response.data;
  }

  /**
   * 获取用户可用流
   * GET /api/v1/translation/streams/<room_id>/<user_id>
   */
  async getUserStreams(roomId: string, userId: string): Promise<ApiResponse<{ streams: TranslationStream[] }>> {
    const response = await this.client.get(`/api/v1/translation/streams/${roomId}/${userId}`);
    return response.data;
  }

  // ============ WebSocket ============

  /**
   * 获取 WebSocket 连接地址
   * POST /api/v1/ws/subscribe
   */
  async getWsUrl(data: WSSubscribeRequest): Promise<ApiResponse<{ ws_url: string }>> {
    const response = await this.client.post('/api/v1/ws/subscribe', data);
    return response.data;
  }

  /**
   * WebSocket 连接状态
   * GET /api/v1/ws/status
   */
  async getWsStatus(): Promise<ApiResponse<{ total_connections: number; active_rooms: number }>> {
    const response = await this.client.get('/api/v1/ws/status');
    return response.data;
  }

  // ============ 敲门 ============

  /**
   * 敲门请求加入
   * POST /api/v1/room/<room_id>/knock
   */
  async knockRoom(roomId: string, data: KnockRequest): Promise<ApiResponse<{ owner_id: string }>> {
    const response = await this.client.post(`/api/v1/room/${roomId}/knock`, data);
    return response.data;
  }

  // ============ 健康检查 ============

  /**
   * 服务健康检查
   * GET /health
   */
  async healthCheck(): Promise<{ status: string }> {
    const response = await this.client.get('/health');
    return response.data;
  }

  /**
   * 设置 baseURL（可动态切换服务器）
   */
  setBaseURL(url: string): void {
    this.client.defaults.baseURL = url;
  }
}

// 导出单例
export const api = new ChatRoomAPI();
