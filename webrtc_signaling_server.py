"""
WebRTC 信令服务器
用于处理 WebRTC 连接的 offer/answer/ICE candidates 交换

使用方法:
1. 将此文件添加到你的 Python 服务器项目中
2. 在主服务器文件中引入并注册 WebSocket 路由
3. 确保 CORS 配置允许 WebSocket 连接

示例 FastAPI 使用:
```python
from fastapi import FastAPI, WebSocket
from webrtc_signaling import WebRTCSignalingServer

app = FastAPI()
signaling = WebRTCSignalingServer()

@app.websocket("/ws/webrtc")
async def webrtc_websocket(websocket: WebSocket):
    await signaling.handle_connection(websocket)
```
"""

import json
import asyncio
from typing import Dict, Set, Optional
from dataclasses import dataclass, field
from enum import Enum
import logging

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


class MessageType(Enum):
    OFFER = "webrtc_offer"
    ANSWER = "webrtc_answer"
    ICE_CANDIDATE = "webrtc_ice-candidate"
    JOIN = "webrtc_join"
    LEAVE = "webrtc_leave"
    ERROR = "webrtc_error"


@dataclass
class PeerConnection:
    """管理单个用户的对等连接"""
    user_id: str
    websocket: any
    room_id: str = ""
    ice_candidates: list = field(default_factory=list)

    async def send(self, message: dict):
        """发送消息到客户端"""
        try:
            await self.websocket.send_json(message)
        except Exception as e:
            logger.error(f"Failed to send to {self.user_id}: {e}")

    async def send_offer(self, offer: dict, from_user_id: str):
        await self.send({
            "type": "webrtc_offer",
            "user_id": from_user_id,
            "payload": offer
        })

    async def send_answer(self, answer: dict, from_user_id: str):
        await self.send({
            "type": "webrtc_answer",
            "user_id": from_user_id,
            "payload": answer
        })

    async def send_ice_candidate(self, candidate: dict, from_user_id: str):
        await self.send({
            "type": "webrtc_ice-candidate",
            "user_id": from_user_id,
            "payload": candidate
        })


class WebRTCSignalingServer:
    """
    WebRTC 信令服务器
    处理房间内的 WebRTC 连接信令交换
    """

    def __init__(self):
        # 存储活跃连接: {user_id: PeerConnection}
        self.connections: Dict[str, PeerConnection] = {}
        # 存储房间成员: {room_id: Set[user_id]}
        self.rooms: Dict[str, Set[str]] = {}
        # 锁用于线程安全
        self._lock = asyncio.Lock()

    async def handle_connection(self, websocket) -> None:
        """
        处理新的 WebSocket 连接
        """
        peer: Optional[PeerConnection] = None

        try:
            # 等待连接
            await websocket.accept()

            # 持续处理消息
            while True:
                data = await websocket.receive_json()
                await self._handle_message(websocket, data)

        except Exception as e:
            logger.error(f"WebSocket error: {e}")
        finally:
            # 清理连接
            if peer:
                await self._cleanup_peer(peer)

    async def _handle_message(self, websocket, data: dict):
        """处理接收到的消息"""
        msg_type = data.get("type", "")
        user_id = data.get("user_id", "")
        room_id = data.get("room_id", "")
        target_user_id = data.get("target_user_id")
        payload = data.get("payload", {})

        logger.info(f"Received {msg_type} from {user_id} in room {room_id}")

        if msg_type == "webrtc_join":
            await self._handle_join(websocket, user_id, room_id)

        elif msg_type == "webrtc_leave":
            await self._handle_leave(user_id)

        elif msg_type == "webrtc_offer":
            await self._forward_message(user_id, target_user_id, "offer", payload)

        elif msg_type == "webrtc_answer":
            await self._forward_message(user_id, target_user_id, "answer", payload)

        elif msg_type == "webrtc_ice-candidate":
            await self._forward_message(user_id, target_user_id, "ice-candidate", payload)

    async def _handle_join(self, websocket, user_id: str, room_id: str):
        """处理用户加入房间"""
        async with self._lock:
            # 创建 PeerConnection
            peer = PeerConnection(
                user_id=user_id,
                websocket=websocket,
                room_id=room_id
            )

            # 添加到连接列表
            self.connections[user_id] = peer

            # 添加到房间
            if room_id not in self.rooms:
                self.rooms[room_id] = set()
            self.rooms[room_id].add(user_id)

            logger.info(f"User {user_id} joined room {room_id}")

            # 通知房间内其他用户
            await self._broadcast_to_room(room_id, {
                "type": "webrtc_join",
                "user_id": user_id
            }, exclude_user=user_id)

    async def _handle_leave(self, user_id: str):
        """处理用户离开"""
        async with self._lock:
            if user_id in self.connections:
                peer = self.connections[user_id]
                room_id = peer.room_id

                # 从房间移除
                if room_id in self.rooms:
                    self.rooms[room_id].discard(user_id)
                    if not self.rooms[room_id]:
                        del self.rooms[room_id]

                # 从连接列表移除
                del self.connections[user_id]

                logger.info(f"User {user_id} left room {room_id}")

                # 通知房间内其他用户
                await self._broadcast_to_room(room_id, {
                    "type": "webrtc_leave",
                    "user_id": user_id
                })

    async def _forward_message(
        self,
        from_user_id: str,
        to_user_id: str,
        msg_type: str,
        payload: dict
    ):
        """转发消息给指定用户"""
        if to_user_id not in self.connections:
            logger.warning(f"Target user {to_user_id} not found")
            # 发送错误消息
            if from_user_id in self.connections:
                await self.connections[from_user_id].send({
                    "type": "webrtc_error",
                    "payload": f"User {to_user_id} not found"
                })
            return

        target_peer = self.connections[to_user_id]
        forward_type = f"webrtc_{msg_type}"

        await target_peer.send({
            "type": forward_type,
            "user_id": from_user_id,
            "payload": payload
        })

        logger.info(f"Forwarded {msg_type} from {from_user_id} to {to_user_id}")

    async def _broadcast_to_room(
        self,
        room_id: str,
        message: dict,
        exclude_user: Optional[str] = None
    ):
        """向房间内所有用户广播消息"""
        if room_id not in self.rooms:
            return

        for user_id in self.rooms[room_id]:
            if user_id != exclude_user and user_id in self.connections:
                await self.connections[user_id].send(message)

    async def _cleanup_peer(self, peer: PeerConnection):
        """清理断开连接的 Peer"""
        await self._handle_leave(peer.user_id)

    async def get_room_users(self, room_id: str) -> list:
        """获取房间内的用户列表"""
        if room_id in self.rooms:
            return list(self.rooms[room_id])
        return []

    def get_stats(self) -> dict:
        """获取服务器统计信息"""
        return {
            "total_connections": len(self.connections),
            "total_rooms": len(self.rooms),
            "rooms": {
                room_id: len(users)
                for room_id, users in self.rooms.items()
            }
        }


# FastAPI 集成示例
"""
在你的 FastAPI 应用中添加以下代码:

from fastapi import FastAPI, WebSocket
from webrtc_signaling import WebRTCSignalingServer

app = FastAPI()
signaling = WebRTCSignalingServer()

# WebRTC 信令 WebSocket 端点
@app.websocket("/ws/webrtc")
async def webrtc_signaling(websocket: WebSocket):
    await signaling.handle_connection(websocket)

# 获取房间用户列表
@app.get("/api/webrtc/room/{room_id}/users")
async def get_room_users(room_id: str):
    return await signaling.get_room_users(room_id)

# 获取服务器状态
@app.get("/api/webrtc/stats")
async def get_stats():
    return signaling.get_stats()
"""

# aiohttp 集成示例
"""
在你的 aiohttp 应用中添加以下代码:

from aiohttp import web
from webrtc_signaling import WebRTCSignalingServer

signaling = WebRTCSignalingServer()

async def webrtc_handler(request):
    ws = web.WebSocketResponse()
    await ws.prepare(request)
    await signaling.handle_connection(ws)
    return ws

app.router.add_get('/ws/webrtc', webrtc_handler)
"""

# Flask-SocketIO 集成示例
"""
在你的 Flask 应用中添加以下代码:

from flask import Flask
from flask_socketio import SocketIO, emit
from webrtc_signaling import WebRTCSignalingServer

app = Flask(__name__)
socketio = SocketIO(app, cors_allowed_origins="*")
signaling = WebRTCSignalingServer()

@socketio.on('connect')
def handle_connect():
    print("WebRTC client connected")

@socketio.on('webrtc_join')
def handle_join(data):
    # 处理加入房间
    pass

@socketio.on('webrtc_offer')
def handle_offer(data):
    # 转发 offer
    socketio.emit('webrtc_offer', data, room=data.get('target_user_id'))

@socketio.on('webrtc_answer')
def handle_answer(data):
    # 转发 answer
    socketio.emit('webrtc_answer', data, room=data.get('target_user_id'))

@socketio.on('webrtc_ice-candidate')
def handle_ice_candidate(data):
    # 转发 ICE candidate
    socketio.emit('webrtc_ice-candidate', data, room=data.get('target_user_id'))
"""


if __name__ == "__main__":
    # 测试服务器
    import uvicorn

    app = FastAPI()

    @app.get("/")
    async def root():
        return {"message": "WebRTC Signaling Server"}

    @app.websocket("/ws/webrtc")
    async def webrtc_websocket(websocket: WebSocket):
        signaling = WebRTCSignalingServer()
        await signaling.handle_connection(websocket)

    uvicorn.run(app, host="0.0.0.0", port=8000)
