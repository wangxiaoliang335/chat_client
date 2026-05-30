import { useEffect, useState, useRef, useCallback } from 'react';
import { useChatRoomStore } from '../store/chatroom';
import { api } from '../api/chatroom';
import { StreamState, StreamProtocol, RTMPAudioStream } from '../audio/AudioStream';
import { TranslationPlayer } from './TranslationPlayer';
import './ChatRoom.css';

interface TranslationStream {
  requestId: string;
  streamName: string;
  streamUrl?: string;  // API 返回的完整流地址 (rtmp://)
  toLang: string;
  sourceUser: string;
}

interface ChatRoomViewProps {
  onLeave: () => void;
}

export const ChatRoomView: React.FC<ChatRoomViewProps> = ({ onLeave }) => {
  const {
    currentRoom,
    currentUser,
    members,
    speakingUsers,
    wsConnected,
    streamState,
    streamProtocol,
    setStreamProtocol,
    setStreamState,
    setError,
    canPublish,
    checkPublishPermission,
    startSpeaking,
    stopSpeaking,
    fetchMembers,
    error,
    knockRequests,
    removeKnockRequest,
    serverUrl,
    translationMessages,
    translationWsConnected,
  } = useChatRoomStore();

  const [showTranslationModal, setShowTranslationModal] = useState(false);
  const [selectedUser, setSelectedUser] = useState('');
  const [sourceLang, setSourceLang] = useState('auto');
  const [targetLang, setTargetLang] = useState('zh');
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDevice, setSelectedDevice] = useState('');
  const [rtmpUrl, setRtmpUrl] = useState('');
  const [translationStreams, setTranslationStreams] = useState<TranslationStream[]>([]);
  const [showTranslationMessages, setShowTranslationMessages] = useState(true);
  const audioLevelRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    checkPublishPermission();
    fetchMembers();

    // 获取音频设备
    navigator.mediaDevices.enumerateDevices().then((devices) => {
      const audioInputs = devices.filter((d) => d.kind === 'audioinput');
      setAudioDevices(audioInputs);
      if (audioInputs.length > 0) {
        setSelectedDevice(audioInputs[0].deviceId);
      }
    });

    // 监听敲门请求
    const knockEntry = Array.from(knockRequests.entries())[0];
    if (knockEntry) {
      setShowTranslationModal(true);
      setSelectedUser(knockEntry[1].user_id);
    }
  }, [checkPublishPermission, fetchMembers]);

  // 自动滚动到最新翻译消息
  useEffect(() => {
    if (showTranslationMessages && messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [translationMessages, showTranslationMessages]);

  // 格式化时间戳
  const formatTime = (timestamp: number) => {
    const date = new Date(timestamp * 1000);
    return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  };

  const handleToggleSpeaking = async () => {
    if (streamState === StreamState.STREAMING) {
      stopSpeaking();
    } else {
      const url = rtmpUrl || `rtmp://47.107.33.154/live/${currentRoom?.room_id}_${currentUser?.user_id}`;
      // 直接使用 startAACFileStream 方法推送 AAC 文件
      const aacPath = 'E:\\Tmp\\test.aac';
      const rtmpStream = new RTMPAudioStream();
      try {
        await rtmpStream.connect(url);
        await rtmpStream.startAACFileStream(aacPath, true); // true = 循环播放
        setStreamState(StreamState.STREAMING);
      } catch (error) {
        console.error('[ChatRoom] startAACFileStream error:', error);
        setError((error as Error).message);
      }
    }
  };

  const handleKnockAccept = async (userId: string) => {
    try {
      await api.joinRoom(currentRoom!.room_id, { user_id: userId, role: 'member' });
      removeKnockRequest(currentRoom!.room_id);
      fetchMembers();
    } catch (error) {
      console.error('Accept knock error:', error);
    }
  };

  const handleKnockReject = (userId: string) => {
    removeKnockRequest(currentRoom!.room_id);
  };

  const handleRequestTranslation = async () => {
    if (!selectedUser || !currentRoom || !currentUser) return;

    console.log('[ChatRoom] 开始翻译: source=', selectedUser, 'target=', currentUser.user_id, 'to_lang=', targetLang);
    try {
      // 使用 startTranslation 而不是 requestTranslation
      const response = await api.startTranslation({
        room_id: currentRoom.room_id,
        source_user: selectedUser,
        target_user: currentUser.user_id,
        to_lang: targetLang,
        source_lang: sourceLang,
      });
      console.log('[ChatRoom] startTranslation 响应:', response);

      // 兼容 {code: 0, data: {request_id: '...'}} 和 {status: 'ok', request_id: '...'} 格式
      const requestId = response.data?.request_id || response.request_id;
      
      if ((response.code === 0 || response.status === 'ok') && requestId) {
        console.log('[ChatRoom] 翻译开始成功, request_id:', requestId);

        // 从 API 响应获取 stream_url（rtmp:// 格式）
        // 客户端将其转换为 HTTP-FLV 地址进行播放
        const rawStreamUrl = response.data?.stream_url || '';
        
        // 添加到翻译流列表，自动播放
        const newStream: TranslationStream = {
          requestId: requestId,
          streamName: `translation_${selectedUser}_${targetLang}`,
          streamUrl: rawStreamUrl,  // 保存原始 rtmp:// URL
          toLang: targetLang,
          sourceUser: selectedUser,
        };

        setTranslationStreams(prev => [...prev, newStream]);
        setShowTranslationModal(false);
      } else {
        console.error('[ChatRoom] 翻译请求失败:', response);
      }
    } catch (error) {
      console.error('Translation request error:', error);
    }
  };

  const handleCancelTranslation = async (requestId: string) => {
    try {
      const stream = translationStreams.find(s => s.requestId === requestId);
      if (!stream) return;

      console.log('[ChatRoom] 停止翻译:', requestId);
      await api.stopTranslation({ request_id: requestId });

      // 停止播放并移除
      setTranslationStreams(prev => prev.filter(s => s.requestId !== requestId));
      console.log('[ChatRoom] 翻译已停止:', requestId);
    } catch (error) {
      console.error('Cancel translation error:', error);
    }
  };

  const handleTranslationEnded = useCallback((requestId: string) => {
    console.log('[ChatRoom] Translation stream ended:', requestId);
    setTranslationStreams(prev => prev.filter(s => s.requestId !== requestId));
  }, []);

  if (!currentRoom) {
    return <div className="loading">加载中...</div>;
  }

  return (
    <div className="chat-room">
      {/* 顶部栏 */}
      <header className="chat-header">
        <div className="header-left">
          <button className="btn-back" onClick={onLeave}>
            <svg viewBox="0 0 24 24" width="20" height="20">
              <path fill="currentColor" d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/>
            </svg>
            返回
          </button>
          <h2>{currentRoom.name}</h2>
        </div>
        <div className="header-right">
          <span className={`ws-status ${wsConnected ? 'connected' : 'disconnected'}`}>
            {wsConnected ? '已连接' : '未连接'}
          </span>
          <span className="user-info">{currentUser?.user_id}</span>
        </div>
      </header>

      <div className="chat-body">
        {/* 左侧：成员列表 */}
        <aside className="members-panel">
          <div className="panel-header">
            <h3>房间成员 ({members.length})</h3>
          </div>
          <div className="members-list">
            {members.map((member) => (
              <div
                key={member.user_id}
                className={`member-item ${speakingUsers.includes(member.user_id) ? 'speaking' : ''}`}
              >
                <div className="member-avatar">
                  {member.user_id.charAt(0).toUpperCase()}
                </div>
                <div className="member-info">
                  <span className="member-name">
                    {member.user_id}
                    {member.user_id === currentUser?.user_id && ' (我)'}
                  </span>
                  <span className="member-role">{member.role}</span>
                </div>
                {speakingUsers.includes(member.user_id) && (
                  <div className="speaking-indicator">
                    <span></span><span></span><span></span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </aside>

        {/* 中间：语音控制区 */}
        <main className="voice-panel">
          {/* 敲门请求 */}
          {Array.from(knockRequests.values()).length > 0 && (
            <div className="knock-notification">
              <h4>有人敲门</h4>
              {Array.from(knockRequests.values()).map((req) => (
                <div key={req.user_id} className="knock-item">
                  <span>{req.user_id}</span>
                  <span className="knock-message">{req.message}</span>
                  <div className="knock-actions">
                    <button onClick={() => handleKnockAccept(req.user_id)}>接受</button>
                    <button onClick={() => handleKnockReject(req.user_id)}>拒绝</button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* 音频可视化 */}
          <div className="audio-visualizer" ref={audioLevelRef}>
            <div className={`mic-icon ${streamState === StreamState.STREAMING ? 'active' : ''}`}>
              <svg viewBox="0 0 24 24" width="64" height="64">
                <path fill="currentColor" d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.91-3c-.49 0-.9.36-.98.85C16.52 14.2 14.47 16 12 16s-4.52-1.8-4.93-4.15c-.08-.49-.49-.85-.98-.85-.61 0-1.09.54-1 1.14.49 3 2.89 5.35 5.91 5.78V20c0 .55.45 1 1 1s1-.45 1-1v-2.08c3.02-.43 5.42-2.78 5.91-5.78.1-.6-.39-1.14-1-1.14z"/>
              </svg>
            </div>
            <p className="status-text">
              {streamState === StreamState.IDLE && '点击开始说话'}
              {streamState === StreamState.CONNECTING && '连接中...'}
              {streamState === StreamState.CONNECTED && '准备就绪'}
              {streamState === StreamState.STREAMING && '正在说话...'}
              {streamState === StreamState.ERROR && '连接错误'}
            </p>
          </div>

          {/* 控制选项 */}
          <div className="voice-controls">
            <div className="control-group">
              <label>推流协议</label>
              <div className="protocol-selector">
                <button
                  className={streamProtocol === StreamProtocol.WEBRTC ? 'active' : ''}
                  onClick={() => setStreamProtocol(StreamProtocol.WEBRTC)}
                >
                  WebRTC
                </button>
                <button
                  className={streamProtocol === StreamProtocol.RTMP ? 'active' : ''}
                  onClick={() => setStreamProtocol(StreamProtocol.RTMP)}
                >
                  RTMP
                </button>
              </div>
            </div>

            <div className="control-group">
              <label>麦克风</label>
              <select
                value={selectedDevice}
                onChange={(e) => setSelectedDevice(e.target.value)}
              >
                {audioDevices.map((device) => (
                  <option key={device.deviceId} value={device.deviceId}>
                    {device.label || '麦克风'}
                  </option>
                ))}
              </select>
            </div>

            {streamProtocol === StreamProtocol.RTMP && (
              <div className="control-group">
                <label>RTMP 地址</label>
                <input
                  type="text"
                  value={rtmpUrl}
                  onChange={(e) => setRtmpUrl(e.target.value)}
                  placeholder={`rtmp://47.107.33.154/live/${currentRoom.room_id}`}
                />
              </div>
            )}

            <div className="control-group">
              <label>发言状态</label>
              <div className={`permission-badge ${canPublish ? 'allowed' : 'denied'}`}>
                {canPublish ? '可以发言' : '已被禁言'}
              </div>
            </div>
          </div>

          {/* 发言按钮 */}
          <button
            className={`speak-btn ${streamState === StreamState.STREAMING ? 'active' : ''} ${!canPublish ? 'disabled' : ''}`}
            onClick={handleToggleSpeaking}
            disabled={!canPublish}
          >
            {streamState === StreamState.STREAMING ? '停止发言' : '开始说话'}
          </button>

          {error && <div className="error-message">{error}</div>}

          {/* 翻译按钮 */}
          <button
            className="btn-translation"
            onClick={() => setShowTranslationModal(true)}
          >
            申请翻译
          </button>

          {/* 活跃翻译流列表 */}
          {translationStreams.length > 0 && (
            <div className="translation-streams">
              <h4>活跃翻译</h4>
              {translationStreams.map((stream) => (
                <div key={stream.requestId} className="translation-stream-item">
                  <span>{stream.sourceUser} → {stream.toLang}</span>
                  <button
                    className="btn-stop-translation"
                    onClick={() => handleCancelTranslation(stream.requestId)}
                  >
                    停止
                  </button>
                </div>
              ))}
            </div>
          )}
        </main>

        {/* 右侧：信息面板 */}
        <aside className="info-panel">
          <div className="panel-header">
            <h3>房间信息</h3>
          </div>
          <div className="room-details">
            <div className="detail-item">
              <span className="label">房间ID</span>
              <span className="value">{currentRoom.room_id}</span>
            </div>
            <div className="detail-item">
              <span className="label">房主</span>
              <span className="value">{currentRoom.owner_id}</span>
            </div>
            <div className="detail-item">
              <span className="label">成员数</span>
              <span className="value">{currentRoom.member_count || members.length}</span>
            </div>
            <div className="detail-item">
              <span className="label">服务器</span>
              <span className="value">{serverUrl}</span>
            </div>
          </div>

          {/* 翻译消息面板 */}
          <div className="translation-messages-panel">
            <div className="panel-header translation-header">
              <h3>翻译消息</h3>
              <div className="translation-status">
                <span className={`ws-indicator ${translationWsConnected ? 'connected' : 'disconnected'}`}></span>
                <span>{translationWsConnected ? '已连接' : '未连接'}</span>
              </div>
            </div>
            <div className="translation-messages-list">
              {translationMessages.length === 0 ? (
                <div className="no-messages">等待翻译文本...</div>
              ) : (
                translationMessages.map((msg) => (
                  <div key={msg.id} className="translation-message-item">
                    <div className="message-header">
                      <span className="source-user">{msg.sourceUser}</span>
                      <span className="timestamp">{formatTime(msg.timestamp)}</span>
                    </div>
                    <div className="message-content">
                      <div className="original-text">{msg.originalText}</div>
                      <div className="arrow">↓</div>
                      <div className="translated-text">{msg.translatedText}</div>
                    </div>
                    <div className="message-footer">
                      <span className="lang-tag">{msg.sourceLang} → {msg.targetLang}</span>
                    </div>
                  </div>
                ))
              )}
              <div ref={messagesEndRef} />
            </div>
            {translationMessages.length > 0 && (
              <button
                className="btn-clear-messages"
                onClick={() => useChatRoomStore.getState().clearTranslationMessages()}
              >
                清空消息
              </button>
            )}
          </div>
        </aside>
      </div>

      {/* 翻译申请弹窗 */}
      {showTranslationModal && (
        <div className="modal-overlay" onClick={() => setShowTranslationModal(false)}>
          <div className="modal translation-modal" onClick={(e) => e.stopPropagation()}>
            <h3>申请翻译</h3>
            <div className="form-group">
              <label>选择用户</label>
              <select
                value={selectedUser}
                onChange={(e) => setSelectedUser(e.target.value)}
              >
                <option value="">请选择</option>
                {members.filter(m => m.user_id !== currentUser?.user_id).map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.user_id} ({m.role})
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>源语言</label>
              <select value={sourceLang} onChange={(e) => setSourceLang(e.target.value)}>
                <option value="auto">自动检测</option>
                <option value="en">英语</option>
                <option value="zh">中文</option>
                <option value="ja">日语</option>
                <option value="ko">韩语</option>
                <option value="es">西班牙语</option>
                <option value="fr">法语</option>
              </select>
            </div>
            <div className="form-group">
              <label>目标语言</label>
              <select value={targetLang} onChange={(e) => setTargetLang(e.target.value)}>
                <option value="zh">中文</option>
                <option value="en">英语</option>
                <option value="ja">日语</option>
                <option value="ko">韩语</option>
                <option value="es">西班牙语</option>
                <option value="fr">法语</option>
              </select>
            </div>
            <div className="modal-actions">
              <button className="btn-cancel" onClick={() => setShowTranslationModal(false)}>
                取消
              </button>
              <button
                className="btn-confirm"
                onClick={handleRequestTranslation}
                disabled={!selectedUser}
              >
                申请
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 翻译音频播放器 */}
      <TranslationPlayer
        serverUrl="http://47.107.33.154:8089"
        streams={translationStreams}
        onStreamEnded={handleTranslationEnded}
      />
    </div>
  );
};
