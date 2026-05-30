import React, { useState } from 'react';
import { useChatRoomStore, initGuestUser } from '../store/chatroom';
import './Login.css';

interface LoginProps {
  onLogin: () => void;
}

export const Login: React.FC<LoginProps> = ({ onLogin }) => {
  const [userId, setUserId] = useState('');
  const [nickname, setNickname] = useState('');
  const { serverUrl, setServerUrl, setCurrentUser, error, setError } = useChatRoomStore();

  const handleQuickJoin = () => {
    const guestId = initGuestUser();
    onLogin();
  };

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId.trim()) {
      setError('请输入用户ID');
      return;
    }
    setCurrentUser({ user_id: userId.trim(), nickname: nickname.trim() });
    onLogin();
  };

  return (
    <div className="login-container">
      <div className="login-card">
        <h1 className="login-title">语音聊天室</h1>
        <p className="login-subtitle">加入实时语音对话</p>

        <form onSubmit={handleLogin} className="login-form">
          <div className="form-group">
            <label htmlFor="server">服务器地址</label>
            <input
              id="server"
              type="text"
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
              placeholder="http://localhost:8085"
            />
          </div>

          <div className="form-group">
            <label htmlFor="userId">用户ID</label>
            <input
              id="userId"
              type="text"
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              placeholder="输入你的用户ID"
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="nickname">昵称（可选）</label>
            <input
              id="nickname"
              type="text"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="输入你的昵称"
            />
          </div>

          {error && <div className="error-message">{error}</div>}

          <button type="submit" className="btn-primary">
            进入聊天室
          </button>
        </form>

        <div className="divider">
          <span>或者</span>
        </div>

        <button onClick={handleQuickJoin} className="btn-secondary">
          快速进入（游客）
        </button>
      </div>
    </div>
  );
};
