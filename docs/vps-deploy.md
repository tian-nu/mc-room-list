# VPS 部署与服务器配置

服务器大厅需要两个服务，都放在同一台有公网 IP 的 Linux VPS 上即可：

| 服务 | 端口 | 作用 |
| --- | --- | --- |
| `mc-room-list` | `8787/tcp` | 房间目录：登记、查询、心跳、过期 |
| `easytier-core` 共享节点 | `11010/tcp` + `11010/udp` | 发现、打洞、打洞失败时中继 |

房主和玩家不需要公网 IP，也不需要路由器端口映射。

## 1. 准备

Ubuntu 22.04 / 24.04，root 或 sudo，Node.js 20+（推荐 22）：

```bash
sudo apt update
sudo apt install -y git curl
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v
```

拉取房间目录仓库：

```bash
sudo git clone https://github.com/tian-nu/mc-room-list.git /opt/mc-room-list
```

## 2. 部署房间目录（mc-room-list）

```bash
sudo cp /opt/mc-room-list/deploy/mc-room-list.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now mc-room-list
sudo systemctl status mc-room-list
curl http://127.0.0.1:8787/api/health
```

看到 `{"ok":true,...}` 即成功。修改端口或 TTL 可编辑 `/etc/systemd/system/mc-room-list.service` 里的 `Environment=`，然后 `sudo systemctl daemon-reload && sudo systemctl restart mc-room-list`。

## 3. 部署 EasyTier 共享节点（relay）

从 [EasyTier Releases](https://github.com/EasyTier/EasyTier/releases) 下载 Linux x86_64 包（建议与 PCL CE 内置版本一致，当前为 2.6.4），解压后安装：

```bash
sudo install -m 755 easytier-core /usr/local/bin/easytier-core
```

复制 systemd 单元并把 `CHANGE_ME` 换成自己的 relay secret：

```bash
sudo cp /opt/mc-room-list/deploy/easytier-relay.service /etc/systemd/system/
sudo nano /etc/systemd/system/easytier-relay.service
sudo systemctl daemon-reload
sudo systemctl enable --now easytier-relay
sudo systemctl status easytier-relay
```

共享节点**不要**加 `--private-mode`；示例单元已经带上 `--relay-network-whitelist "scaffolding-mc-*"`，只给 PCL 房间网络转发。中继只转发加密流量（AES-GCM）。

## 4. 放行防火墙 / 安全组

VPS 的 ufw 或云厂商安全组至少放行：

- `8787/tcp` — 房间目录（PCL 和房主脚本要访问）
- `11010/tcp` — EasyTier 共享节点
- `11010/udp` — EasyTier 共享节点

ufw 示例：

```bash
sudo ufw allow 8787/tcp
sudo ufw allow 11010/tcp
sudo ufw allow 11010/udp
sudo ufw reload
```

## 5. 配置 PCL CE

打开 **设置 → 联机**，填两项：

- **中继服务器**：`tcp://<VPS_IP>:11010;udp://<VPS_IP>:11010`
- **房间目录地址**：`http://<VPS_IP>:8787`

保存后重新创建或加入房间即可；普通联机大厅需要重启。设置写入 `Config.Link` 的 `LinkRelayServer` 和 `LinkRoomListApi`，不需要设置环境变量。

环境变量仍然可用，且优先级高于设置：

```text
MC_ROOM_LIST_API=http://<VPS_IP>:8787
MC_ROOM_RELAY=tcp://<VPS_IP>:11010;udp://<VPS_IP>:11010
```

> 房间目录是明文 HTTP。公开部署时建议在 VPS 上用 Caddy/Nginx 套 HTTPS 并只开放 443；这时 PCL 的「房间目录地址」填 `https://<域名>`。如果只是自己和朋友使用，也可以只允许自己的 IP 访问 8787。

## 6. 启动专用服务器房

在运行 Minecraft 服务端（或任意能访问目录服务的机器）上执行：

```bash
node scripts/host-easytier.mjs \
  --api http://<VPS_IP>:8787 \
  --relay "tcp://<VPS_IP>:11010;udp://<VPS_IP>:11010" \
  --easytier /usr/local/bin/easytier-core \
  --name "ATM10SKY 空岛测试房" \
  --host nusky \
  --version 1.21.1 \
  --modpack "ATM10SKY 2.5.0" \
  --port 25565 \
  --max-players 8
```

脚本会生成 `U/XXXX-XXXX-XXXX-XXXX` 房间码，启动 EasyTier host，并把房间登记到目录；`Ctrl+C` 时自动删除房间并结束 EasyTier。`--api` 和 `--relay` 也可以不写，此时使用脚本的默认值（`http://127.0.0.1:8787` 和公共节点），但生产环境建议显式写 VPS。

## 7. 排查

```bash
sudo systemctl status mc-room-list easytier-relay
sudo journalctl -u mc-room-list -n 100 --no-pager
sudo journalctl -u easytier-relay -n 100 --no-pager
ss -lntup | grep -E '8787|11010'
curl http://127.0.0.1:8787/api/health
```

- 客户端访问不到目录：先在客户端 `curl http://<VPS_IP>:8787/api/health`，检查防火墙和安全组。
- EasyTier 一直重连：检查 `11010/tcp` 和 `11010/udp` 是否都放行；看 `journalctl -u easytier-relay` 是否有 `new connection accepted`。
- 本机测试时不要用 `tcp://127.0.0.1:11010` 作为 peer 地址（EasyTier 2.6.4 在 Windows 本机会报 `AddrNotAvailable`），用本机局域网或公网 IP；VPS 部署用公网 IP 没有这个问题。
