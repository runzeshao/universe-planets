<div align="center">

# 🌌 宇宙星球 · Universe

**每个人都是宇宙中的一颗星球，星球就是你的云空间。**

*A shared 3D universe where every user is a planet — explore, fly, and share files across the cosmos.*

[![Node.js](https://img.shields.io/badge/Node.js-18+-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![Three.js](https://img.shields.io/badge/Three.js-r160-black?logo=three.js)](https://threejs.org)
[![Socket.io](https://img.shields.io/badge/Socket.io-4.x-010101?logo=socket.io)](https://socket.io)
[![License](https://img.shields.io/badge/License-MIT-blue)](LICENSE)

[**在线体验 →**](#) &nbsp;·&nbsp; [功能介绍](#-功能) &nbsp;·&nbsp; [快速启动](#-快速启动)

</div>

---

## ✨ 这是什么？

注册后，你会在 3D 宇宙中拥有一颗专属星球。你的星球就是你的个人云空间：上传文件，文件会以**星云卡片**的形式漂浮在你的星球轨道上。其他人可以在宇宙中飞行，靠近你的星球查看你分享的文件。

> 把枯燥的网盘变成一个可以探索的宇宙。

---

## 🚀 功能

### 🪐 沉浸式 3D 宇宙
- 所有用户的星球共存于同一个实时 3D 空间（Three.js + WebGL）
- 每颗星球有独特的颜色、大小、光晕、卫星和云层
- 飞近星球时自动加载文件星云，远离时自动卸载

### 📂 文件星云系统
- 上传文件后，文件以 3D 卡片形式绕星球轨道旋转
- 支持图片、视频、音频、PDF 全屏沉浸式预览
- 公开文件 / 私有文件分区管理，500MB 免费空间

### ✋ 手势飞行控制
- 开启摄像头后，用手势控制镜头在宇宙中飞行
- 基于 [MediaPipe Tasks Vision](https://ai.google.dev/edge/mediapipe/solutions/vision/gesture_recognizer) 的实时手势识别

| 手势 | 动作 |
|------|------|
| ☝️ 食指→方向 | 左 / 右 / 上 / 下移动 |
| ✊ 握拳 | 持续前进 |
| 🖕 中指 | 持续后退 |
| 🤌 三指捏合 | 确认 / 打开文件 |
| ✌️ 剪刀手 | 返回宇宙全景 |
| 👍 大拇指 | 收藏星球 |

### 🌐 实时多人
- Socket.io 实时同步：别人创建星球、上传文件，你立刻在宇宙中看到
- 访客记录、星球收藏、消息通知系统

---

## 🛠 技术栈

| 层 | 技术 |
|---|---|
| 3D 渲染 | Three.js r160 (WebGL) |
| 手势识别 | MediaPipe Tasks Vision 0.10.3 |
| 实时通信 | Socket.io 4.x |
| 后端 | Node.js + Express |
| AI 星球生成 | xAI Grok API |
| 存储 | JSON 文件持久化（可替换为任意数据库） |

---

## ⚡ 快速启动

### 前置条件
- Node.js 18+
- 支持 WebGL 的现代浏览器

### 1. 克隆项目

```bash
git clone https://github.com/YOUR_USERNAME/universe-planets.git
cd universe-planets
```

### 2. 安装依赖

```bash
npm install
```

### 3. 配置环境变量

```bash
cp .env.example .env
```

编辑 `.env`：

```env
PORT=4000
JWT_SECRET=自定义一个随机字符串
GROK_API_KEY=你的 xAI API Key（可选，用于 AI 星球描述生成）
```

### 4. 启动

```bash
npm start
```

打开浏览器访问 **http://localhost:4000**，注册账号，创造你的星球 🪐

---

## 🗂 项目结构

```
universe-planets/
├── universe.html      # 完整前端（Three.js 场景、手势、UI）
├── server.js          # Express + Socket.io 后端
├── package.json
├── .env.example       # 环境变量模板
└── README.md
```

---

## 🎮 操作说明

| 操作 | 说明 |
|------|------|
| 点击画面 | 锁定鼠标，进入飞行模式 |
| WASD | 前后左右飞行 |
| Q / E | 上升 / 下降 |
| 鼠标滚轮 | 调整飞行速度 |
| F | 对准星球/文件按 F 查看详情 |
| Tab | 返回宇宙全景 |
| ESC | 解锁鼠标 |

---

## 📄 License

MIT © 2024

---

<div align="center">

**如果这个项目对你有启发，欢迎 ⭐ Star**

</div>
