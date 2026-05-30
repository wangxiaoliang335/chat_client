import React, { useEffect, useState } from 'react';
import { useChatRoomStore } from '../store/chatroom';
import { api } from '../api/chatroom';
import type { Room } from '../types/api';
import './RoomList.css';

interface RoomListProps {
  onJoinRoom: (roomId: string) => void;
}

export const RoomList: React.FC<RoomListProps> = ({ onJoinRoom }) => {
  const {
    rooms,
    fetchRooms,
    isLoading,
    error,
    currentUser,
    serverUrl,
  } = useChatRoomStore();

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [createLoading, setCreateLoading] = useState(false);

  useEffect(() => {
    fetchRooms();
    // 定时刷新房间列表
    const interval = setInterval(fetchRooms, 10000);
    return () => clearInterval(interval);
  }, [fetchRooms]);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    console.log('[RoomList] handleCreateRoom called');
    if (!newRoomName.trim() || !currentUser) {
      console.log('[RoomList] 验证失败:', { newRoomName: newRoomName.trim(), currentUser });
      return;
    }

    setCreateLoading(true);
    console.log('[RoomList] 开始创建房间:', { roomName: newRoomName.trim(), userId: currentUser.user_id });
    
    try {
      const roomId = `room_${Date.now()}`;
      console.log('[RoomList] 发送 API 请求:', { roomId });
      const response = await api.createRoom({
        room_id: roomId,
        owner_id: currentUser.user_id,
        name: newRoomName.trim(),
      });

      console.log('[RoomList] API 响应:', response);

      // 兼容两种响应格式: {code: 0} 或 {status: 'ok'}
      if (response.code === 0 || response.status === 'ok') {
        console.log('[RoomList] 创建成功，开始执行后续操作');
        
        console.log('[RoomList] 1. 关闭弹窗');
        setShowCreateModal(false);
        
        console.log('[RoomList] 2. 清空输入框');
        setNewRoomName('');
        
        console.log('[RoomList] 3. 刷新房间列表');
        try {
          await fetchRooms();
          console.log('[RoomList] 3. 刷新房间列表完成');
        } catch (err) {
          console.error('[RoomList] 3. 刷新房间列表失败:', err);
        }
        
        console.log('[RoomList] 4. 加入房间:', roomId);
        try {
          await onJoinRoom(roomId);
          console.log('[RoomList] 4. 加入房间完成');
        } catch (err) {
          console.error('[RoomList] 4. 加入房间失败:', err);
        }
        
        console.log('[RoomList] 所有操作完成');
      } else {
        console.error('[RoomList] 创建失败:', response);
        alert(`创建失败: ${response.message || response.error || '未知错误'}`);
      }
    } catch (error: any) {
      console.error('[RoomList] 创建房间错误:', error);
      console.error('[RoomList] 错误详情:', error?.response?.data);
      alert(`网络错误: ${error.message || '无法连接到服务器'}`);
    } finally {
      setCreateLoading(false);
    }
  };

  const handleKnockRoom = async (roomId: string) => {
    if (!currentUser) return;

    try {
      const response = await api.knockRoom(roomId, {
        user_id: currentUser.user_id,
        message: '申请加入房间',
      });

      if (response.code === 0) {
        alert('敲门成功，请等待房主同意');
      }
    } catch (error) {
      console.error('Knock room error:', error);
    }
  };

  return (
    <div className="room-list-container">
      <header className="room-list-header">
        <h2>房间列表</h2>
        <div className="header-info">
          <span className="server-badge">{serverUrl}</span>
          <span className="user-badge">{currentUser?.user_id}</span>
        </div>
      </header>

      <div className="room-list-actions">
        <button
          className="btn-create"
          onClick={() => {
            console.log('[RoomList] 创建按钮被点击');
            setShowCreateModal(true);
          }}
        >
          创建房间
        </button>
        <button className="btn-refresh" onClick={fetchRooms}>
          刷新
        </button>
      </div>

      {error && <div className="error-banner">{error}</div>}

      {isLoading && rooms.length === 0 ? (
        <div className="loading">加载中...</div>
      ) : rooms.length === 0 ? (
        <div className="empty-state">
          <p>暂无房间</p>
          <p>点击"创建房间"创建一个新房间</p>
        </div>
      ) : (
        <div className="rooms-grid">
          {rooms.map((room) => (
            <RoomCard
              key={room.room_id}
              room={room}
              currentUserId={currentUser?.user_id}
              onJoin={() => onJoinRoom(room.room_id)}
              onKnock={() => handleKnockRoom(room.room_id)}
            />
          ))}
        </div>
      )}

      {showCreateModal && (
        <div className="modal-overlay" onClick={() => setShowCreateModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>创建房间</h3>
            <form onSubmit={handleCreateRoom}>
              <div className="form-group">
                <label>房间名称</label>
                <input
                  type="text"
                  value={newRoomName}
                  onChange={(e) => setNewRoomName(e.target.value)}
                  placeholder="输入房间名称"
                  autoFocus
                />
              </div>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-cancel"
                  onClick={() => setShowCreateModal(false)}
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="btn-confirm"
                  disabled={createLoading || !newRoomName.trim()}
                >
                  {createLoading ? '创建中...' : '创建'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

interface RoomCardProps {
  room: Room;
  currentUserId?: string;
  onJoin: () => void;
  onKnock: () => void;
}

const RoomCard: React.FC<RoomCardProps> = ({ room, currentUserId, onJoin, onKnock }) => {
  const isOwner = room.owner_id === currentUserId;

  return (
    <div className="room-card">
      <div className="room-info">
        <h3 className="room-name">{room.name}</h3>
        <div className="room-meta">
          <span className="member-count">
            <svg viewBox="0 0 24 24" width="16" height="16">
              <path fill="currentColor" d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/>
            </svg>
            {room.member_count || 0}
          </span>
          {room.allow_speak !== false && (
            <span className="allow-speak">可发言</span>
          )}
        </div>
        <p className="room-id">ID: {room.room_id}</p>
      </div>
      <div className="room-actions">
        {isOwner ? (
          <button className="btn-join" onClick={onJoin}>
            进入管理
          </button>
        ) : (
          <>
            <button className="btn-join" onClick={onJoin}>
              直接加入
            </button>
            <button className="btn-knock" onClick={onKnock}>
              敲门
            </button>
          </>
        )}
      </div>
    </div>
  );
};
