# mc-room-list

实验性 Minecraft 联机房间列表服务器：一个房间目录 API + 一个网页列表。

![mc-room-list 页面](docs/screenshot.jpg)

> **重要：PCL2 官方版当前联机页不支持自定义房间列表服务器。**
> 这个项目先做独立的房间目录，用来验证“注册房间 → 查询房间 → 加入”的协议；
> 还没有直接接进 PCL 官方版。后续可以做配套客户端，或 fork 启动器接入。

## 现在能做什么

- 房主注册房间，拿到只返回一次的 `hostToken`
- 房主定时心跳续期；默认 120 秒没有心跳就过期
- 所有人查询公开房间，按版本、整合包、标签、关键字筛选
- 房主修改/删除自己的房间
- 自带一个深色网页，每 5 秒刷新
- 零依赖：只需要 Node.js 20+

## 快速开始

```bash
node server.mjs
```

打开 `http://127.0.0.1:8787/`。

另开一个终端注册测试房间：

```bash
node demo/register-demo.mjs
```

按 `Ctrl+C` 会删除测试房间。

运行测试：

```bash
npm test
```

## API

### 健康检查

```http
GET /api/health
```

### 注册房间

```http
POST /api/rooms
Content-Type: application/json
```

```json
{
  "name": "ATM10SKY 空岛测试房",
  "host": "nusky",
  "version": "1.21.1",
  "modpack": "ATM10SKY 2.5.0",
  "address": "10.66.66.1:25565",
  "port": 25565,
  "players": 1,
  "maxPlayers": 8,
  "description": "房间目录 API 的测试房间",
  "tags": ["ATM10SKY", "NeoForge"],
  "joinCode": "",
  "visibility": "public"
}
```

返回：

```json
{
  "room": { "id": "uuid", "name": "..." },
  "hostToken": "只返回一次，保存好",
  "ttlMs": 120000,
  "heartbeatIntervalMs": 30000
}
```

`address` 和 `joinCode` 至少填一个。`address` 建议填虚拟地址（例如 `10.66.66.1:25565`），不要把公网 IP 直接放进房间目录。

### 列出房间

```http
GET /api/rooms?version=1.21.1&modpack=ATM10&tag=NeoForge&q=空岛&limit=50&offset=0
```

返回：

```json
{
  "items": [],
  "total": 0,
  "limit": 50,
  "offset": 0,
  "ttlMs": 120000
}
```

只返回 `visibility: "public"` 的房间。

### 查看单个房间

```http
GET /api/rooms/:id
```

### 心跳

```http
POST /api/rooms/:id/heartbeat
Authorization: Bearer <hostToken>
```

### 修改 / 删除

```http
PATCH /api/rooms/:id
Authorization: Bearer <hostToken>
Content-Type: application/json

{ "players": 3 }
```

```http
DELETE /api/rooms/:id
Authorization: Bearer <hostToken>
```

## 环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `PORT` | `8787` | 监听端口 |
| `HOST` | `0.0.0.0` | 监听地址 |
| `ROOM_TTL_SECONDS` | `120` | 房间无心跳过期时间 |
| `MAX_ROOMS` | `500` | 最大同时存在的房间数 |

## Docker

```bash
docker compose up --build
```

或者：

```bash
docker build -t mc-room-list .
docker run --rm -p 8787:8787 mc-room-list
```

## 安全与限制

- 当前数据全部存在内存里，重启就清空；适合实验。
- `hostToken` 只返回一次，服务端只保存哈希；不要提交到 Git。
- 没有用户系统、没有密码保护、没有 HTTPS。放到公网前请套反向代理（HTTPS）并加限流。
- 房间地址会公开显示；不要把不想公开的公网 IP 填进去。
- `Access-Control-Allow-Origin: *` 是为了方便本地实验；正式部署请收紧。
- 生产化可以考虑 SQLite/Redis、账号、房间密码、举报和审核。

## 和 PCL 的关系

PCL2 官方版的联机页使用房间码/EasyTier，当前没有“填服务器地址 → 公共房间列表”的入口。
PCL CE 使用 Scaffolding + EasyTier 和“大厅编号”，同样没有公共房间目录。

所以这个仓库先做**独立房间目录**，不是 PCL 插件。后续两条路：

1. 做一个配套客户端（`p2p-mc` 之类），负责房间列表、打洞和隧道；
2. fork PCL CE / 对应启动器，把“房间列表”页面和后端接起来。

更详细的源码调研见 [docs/pcl-notes.md](docs/pcl-notes.md)。

## 路线图

- [x] 房间注册/查询/心跳/修改/删除
- [x] 网页房间列表
- [x] 零依赖 Node 实现 + 测试
- [ ] 配套客户端：创建房间、心跳、加入房间
- [ ] PCL 页面接入（需要 fork 或配套程序）
- [ ] 持久化数据库、账号和审核
- [ ] 中继/打洞/隧道集成

## License

MIT
