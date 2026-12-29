# PCL 联机机制调研

调研时间：2026-12-29。查看的是 OpenPCL 整理的 PCL2 源码和 PCL CE 源码，不是官方仓库的正式 API 文档。

## PCL2

- 联机页 `PageLinkMain.xaml.vb` 当前直接调用 `Pcl2Taowa.Host()` / `Pcl2Taowa.Join()`。
- `Pcl2Taowa` 使用 EasyTier，房主创建房间后生成房间码，好友输入房间码加入。
- 设置页的“自定义节点”是 EasyTier 节点，不是房间目录服务器。
- 没有公共房间列表，也没有“输入一个大厅服务器地址查询房间”的功能。

参考：

- [OpenPCL PageLinkMain.xaml.vb](https://github.com/CortexaX/OpenPCL/blob/main/Plain%20Craft%20Launcher%202/Pages/PageLink/PageLinkMain.xaml.vb)
- [OpenPCL ModTaowa.vb](https://github.com/CortexaX/OpenPCL/blob/main/Plain%20Craft%20Launcher%202/Modules/ModTaowa.vb)
- [OpenPCL PageSetupLink.xaml](https://github.com/CortexaX/OpenPCL/blob/main/Plain%20Craft%20Launcher%202/Pages/PageSetup/PageSetupLink.xaml)
- [PCLHelp issue #437](https://github.com/Meloong-Git/PCLHelp/issues/437)

## PCL CE

- 使用 Scaffolding + EasyTier，与 HMCL、FCL 等通过“大厅编号”互通。
- `LobbyInfoProvider.ParseCode` 把大厅编号解析成网络名、密码和端口；没有公共房间目录。
- `LobbyService.DiscoverWorldAsync` 只扫描本机 Minecraft 的 UDP 局域网广播。
- `Secrets.LinkServers` 是构建时配置的公告/中继列表，不是用户可填的房间服务器。

参考：

- [PCL CE 联机文档](https://docs.pclc.cc/ce/feature/multiplayer)
- [LobbyInfoProvider.cs](https://github.com/PCL-Community/PCL-CE/blob/dev/PCL.Core/Link/Lobby/LobbyInfoProvider.cs)
- [LobbyService.cs](https://github.com/PCL-Community/PCL-CE/blob/dev/PCL.Core/Link/Lobby/LobbyService.cs)
- [Secrets.cs](https://github.com/PCL-Community/PCL-CE/blob/dev/PCL.Core/App/Secrets.cs)

## 结论

“填服务器地址 → 看公共房间列表 → 点击加入”不是 PCL 当前的内置能力。要做出来需要：

1. 房间目录服务（本仓库）；
2. 配套客户端或启动器 fork，负责注册、查询、房间码/公网地址交换和隧道；
3. 后续再接 P2P 打洞或中继。

## “PCL 只做界面，客户端外挂”可行吗

可行，而且这是比较合理的双进程架构：

```text
PCL 联机页（插件 / fork，只负责界面）
        │ 127.0.0.1 上的 HTTP/WebSocket
        ▼
mc-room-helper（后台进程：房间列表、心跳、打洞、WireGuard）
        │
        ▼
mc-room-list（VPS 房间目录）
```

但“PCL 只做界面”不等于更简单：

- 相比把打洞/WireGuard 全写进 PCL：更简单，helper 可以用 Python/Node 写，崩溃隔离，现有脚本能复用。
- 相比独立 Web/CLI 工具：更难，仍然要解决 PCL 页面接入、插件打包和更新。

官方 PCL2 没有公开插件 API。当前可选的 UI 接入方式：

- **PCL Harmony**：第三方注入器，支持官方 PCL 和 PCL CE；通过 Harmony Hook 加页面/控件。适合原型，但依赖注入，PCL 更新可能失效，也容易被安全软件误报。
- **PCL2-Nex**：基于 PCL CE/PCL 源码的插件化分支，提供插件 SDK；更干净，但用户要换到 Nex。
- **fork PCL CE**：最可控，但需要 C#/.NET 开发和长期跟上游同步。

参考：

- [PCL Harmony](https://github.com/Gu-ZT/PCL-Harmony)
- [PCL2-Nex](https://github.com/PCL-Nex-Developer/PCL2-Nex)
- [PCL2-EasytierPlugin](https://github.com/PCL-Nex-Developer/PCL2-EasytierPlugin)
