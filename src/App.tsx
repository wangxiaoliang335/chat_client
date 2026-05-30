import React, { useState } from 'react';
import { Login } from './components/Login';
import { RoomList } from './components/RoomList';
import { ChatRoomView } from './components/ChatRoom';
import { useChatRoomStore } from './store/chatroom';
import './App.css';

const App: React.FC = () => {
  const [currentView, setCurrentView] = useState<'login' | 'rooms' | 'chat'>('login');
  const { currentUser, joinRoom, leaveRoom } = useChatRoomStore();

  const handleLogin = () => {
    setCurrentView('rooms');
  };

  const handleJoinRoom = async (roomId: string) => {
    await joinRoom(roomId, 'member');
    setCurrentView('chat');
  };

  const handleLeaveRoom = async () => {
    await leaveRoom();
    setCurrentView('rooms');
  };

  return (
    <div className="app">
      {currentView === 'login' && <Login onLogin={handleLogin} />}
      {currentView === 'rooms' && (
        <RoomList onJoinRoom={handleJoinRoom} />
      )}
      {currentView === 'chat' && (
        <ChatRoomView onLeave={handleLeaveRoom} />
      )}
    </div>
  );
};

export default App;
