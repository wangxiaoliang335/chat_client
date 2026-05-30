# 语音聊天室客户端

基于 Electron + React + TypeScript 开发的语音聊天室客户端，支持 RTMP 和 WebRTC 协议推流。

## 功能特性

- **房间管理**: 创建、加入、离开房间
- **用户管理**: 游客快速进入、注册用户登录
- **实时通信**: WebSocket 实时推送用户事件
- **语音推流**: 支持 WebRTC 和 RTMP 协议
- **翻译功能**: 申请翻译、获取翻译流
- **敲门系统**: 访客敲门、房主审批
- **权限管理**: 发言权限控制

## 技术栈

- **框架**: Electron 27
- **前端**: React 18 + TypeScript 5
- **状态管理**: Zustand
- **HTTP 客户端**: Axios
- **WebSocket**: 原生 WebSocket API
- **音视频**: WebRTC + MediaRecorder
- **构建工具**: Vite + Electron Builder

## 项目结构

```
voice-chatroom-client/
├── electron/           # Electron 主进程
│   ├── main.ts        # 主进程入口
│   └── preload.ts     # 预加载脚本
├── src/
│   ├── api/           # API 客户端
│   │   └── chatroom.ts
│   ├── audio/         # 音频流处理
│   │   └── AudioStream.ts
│   ├── components/    # React 组件
│   │   ├── Login.tsx
│   │   ├── RoomList.tsx
│   │   └── ChatRoom.tsx
│   ├── store/         # 状态管理
│   │   └── chatroom.ts
│   ├── types/         # 类型定义
│   │   ├── api.ts
│   │   └── electron.d.ts
│   ├── ws/            # WebSocket 客户端
│   │   └── websocket.ts
│   ├── App.tsx
│   └── main.tsx
├── package.json
├── tsconfig.json
└── vite.config.ts
```

## 安装运行

```bash
# 安装依赖
npm install

# 开发模式
npm run dev

# 构建
npm run build

# 打包
npm run package
```

## API 接口

本客户端实现了文档中的所有 16 个 HTTP 接口：

| 功能 | 方法 | 路径 |
|------|------|------|
| 创建房间 | POST | `/api/v1/room` |
| 获取房间 | GET | `/api/v1/room/<room_id>` |
| 房间列表 | GET | `/api/v1/rooms` |
| 删除房间 | DELETE | `/api/v1/room/<room_id>` |
| 加入房间 | POST | `/api/v1/room/<room_id>/join` |
| 离开房间 | POST | `/api/v1/room/<room_id>/leave` |
| 成员列表 | GET | `/api/v1/room/<room_id>/members` |
| 发布权限 | GET | `/api/v1/room/<room_id>/check-publish` |
| 说话状态 | GET | `/api/v1/room/<room_id>/speaking` |
| 申请翻译 | POST | `/api/v1/translation/request` |
| 取消翻译 | POST | `/api/v1/translation/cancel` |
| 获取流 | GET | `/api/v1/translation/streams/<room_id>/<user_id>` |
| WebSocket地址 | POST | `/api/v1/ws/subscribe` |
| WS状态 | GET | `/api/v1/ws/status` |
| 敲门 | POST | `/api/v1/room/<room_id>/knock` |
| 健康检查 | GET | `/health` |

## WebSocket 消息

### 接收消息

- `connected` - 连接成功
- `subscribed` - 订阅成功
- `user_joined` - 用户加入
- `user_left` - 用户离开
- `user_speaking_start` - 开始说话
- `user_speaking_stop` - 停止说话
- `muted` - 被禁言
- `unmuted` - 解除禁言
- `kicked` - 被踢出
- `translation_text` - 翻译文本
- `translation_started` - 翻译开始
- `translation_stopped` - 翻译停止
- `knock` - 有人敲门
- `knock_accepted` - 敲门被接受
- `knock_rejected` - 敲门被拒绝

### 发送消息

- `subscribe` - 订阅房间
- `unsubscribe` - 取消订阅
- `ping` - 心跳

## 推流协议

### WebRTC

原生 WebRTC 支持，适合低延迟场景：

```typescript
import { StreamProtocol } from './audio/AudioStream';

const stream = audioStreamManager.createStream(StreamProtocol.WEBRTC);
await stream.connect('wss://your-server/');
await stream.startStream();
```

### RTMP

通过 FFmpeg 推送，需要安装 FFmpeg：

```typescript
// Electron 主进程需要配置 FFmpeg 路径
// 渲染进程通过 IPC 调用
```

## 配置

默认服务器地址：`http://localhost:8085`

可在登录界面修改服务器地址。

## 注意事项

1. 麦克风权限需要在系统设置中授权
2. RTMP 推流需要安装 FFmpeg 并配置到系统 PATH
3. WebRTC 需要有效的 STUN/TURN 服务器配置
