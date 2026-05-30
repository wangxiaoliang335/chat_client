/**
 * 通用响应格式
 */
export interface ApiResponse<T = any> {
  code: number;
  message: string;
  data: T;
}

/**
 * 通用错误码
 */
export enum ErrorCode {
  SUCCESS = 0,
  BAD_REQUEST = 400,
  FORBIDDEN = 403,
  NOT_FOUND = 404,
  CONFLICT = 409,
}

/**
 * 用户角色
 */
export type UserRole = 'owner' | 'member' | 'visitor';

/**
 * 用户状态
 */
export type UserStatus = 'normal' | 'muted' | 'kicked';

/**
 * 房间信息
 */
export interface Room {
  room_id: string;
  name: string;
  owner_id: string;
  member_count?: number;
  allow_speak?: boolean;
}

/**
 * 房间成员
 */
export interface RoomMember {
  user_id: string;
  role: UserRole;
  status: UserStatus;
}

/**
 * 翻译流
 */
export interface TranslationStream {
  type: 'original' | 'translation';
  url?: string;
  source_user?: string;
  to_lang?: string;
}

/**
 * WebSocket 消息基类
 */
export interface WSMessage {
  type: string;
  [key: string]: any;
}

// ============ 房间管理 API ============

/**
 * 创建房间
 */
export interface CreateRoomRequest {
  room_id: string;
  owner_id: string;
  name: string;
}

/**
 * 加入房间
 */
export interface JoinRoomRequest {
  user_id: string;
  role: UserRole;
}

/**
 * 离开房间
 */
export interface LeaveRoomRequest {
  user_id: string;
}

/**
 * 敲门申请
 */
export interface KnockRequest {
  user_id: string;
  message?: string;
}

// ============ 翻译 API ============

/**
 * 申请翻译
 */
export interface TranslationRequest {
  room_id: string;
  source_user: string;
  target_user: string;
  to_lang: string;
  source_lang?: string; // 源语言，不传默认为 "auto"
}

/**
 * 取消翻译
 */
export interface CancelTranslationRequest {
  request_id?: string;
  room_id?: string;
  source_user?: string;
  target_user?: string;
  to_lang?: string;
}

// ============ WebSocket API ============

/**
 * 订阅 WebSocket
 */
export interface WSSubscribeRequest {
  room_id: string;
  user_id: string;
}
