# EasyTier 共享节点（信令 + 中继）部署

PCL CE 的服务器大厅用 EasyTier 打洞；打洞失败时流量经共享节点中继。共享节点就是一个 `easytier-core` 进程，不需要自己写服务端。

## 1. 安装 EasyTier

从 [EasyTier Releases](https://github.com/EasyTier/EasyTier/releases) 下载 Linux x86_64 包（建议与 PCL CE 内置版本一致，当前为 2.6.4），解压后把 `easytier-core` 放到 `/usr/local/bin/easytier-core` 并 `chmod +x`。

## 2. 配置 systemd

```bash
sudo cp deploy/easytier-relay.service /etc/systemd/system/easytier-relay.service
sudo nano /etc/systemd/system/easytier-relay.service   # 把 CHANGE_ME 换成自己的 relay secret
sudo systemctl daemon-reload
sudo systemctl enable --now easytier-relay
sudo systemctl status easytier-relay
```

## 3. 放行端口

- `11010/tcp`
- `11010/udp`

例如 ufw：

```bash
sudo ufw allow 11010/tcp
sudo ufw allow 11010/udp
```

## 4. 说明

- 共享节点**不要**加 `--private-mode`，否则只有同网络能连它；用 `--relay-network-whitelist "scaffolding-mc-*"` 限定只给 PCL 房间网络转发。
- 中继只转发加密流量（AES-GCM），看不到内容。
- 如果房间网络名不是 `scaffolding-mc-*`，相应调整 `--relay-network-whitelist`。

## 5. 客户端配置

PCL CE：打开 **设置 → 联机**，在「中继服务器」和「房间目录地址」中填写：

```text
中继服务器：tcp://<VPS>:11010;udp://<VPS>:11010
房间目录地址：http://<VPS>:8787
```

也可以继续用环境变量（优先级高于设置）：

```
MC_ROOM_LIST_API=http://<VPS>:8787
MC_ROOM_RELAY=tcp://<VPS>:11010;udp://<VPS>:11010
```

专用服务器脚本：

```bash
node scripts/host-easytier.mjs \
  --api http://<VPS>:8787 \
  --relay tcp://<VPS>:11010 \
  --easytier /path/to/easytier-core \
  --name "ATM10SKY 空岛测试房" \
  --host nusky \
  --version 1.21.1 \
  --modpack "ATM10SKY 2.5.0" \
  --port 25565 \
  --max-players 8
```

脚本会生成一个 `U/XXXX-XXXX-XXXX-XXXX` 房间码，启动 EasyTier host，并把房间登记到目录；`Ctrl+C` 时自动删除房间并结束 EasyTier。

## 6. 房间目录

`node server.mjs`（或 `docker compose up`，见仓库根目录）监听 `8787`。它与共享节点可以在同一台 VPS 上。

## 7. 本地测试注意

在 Windows 本机同时跑 relay 和 host/member 时，EasyTier 的 peer 地址不要写 `tcp://127.0.0.1:11010`（当前 2.6.4 会报 `WSAEADDRNOTAVAIL / AddrNotAvailable`）；请改用本机局域网或公网 IP，例如 `tcp://192.168.1.10:11010`。VPS 部署时填 VPS 的公网 IP 即可。
