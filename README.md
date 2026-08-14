# msm

一个面向 **MosDNS + Mihomo** 工作流的轻量开源管理工具，提供：

- **AdGuard Home**（前置）做去广告（占用 `:53`）
- **MosDNS** 做 fakeip 出国判断分流（入口 `:5354`）
- **Mihomo** 负责 fakeip 代理（DNS `:6666`，fake-ip `28.0.0.0/8`）
- 基于 **SQLite** 的 Web 控制面

## 功能

- 服务管理：启动 / 停止 / 重启 **AdGuard Home、MosDNS、Mihomo** 三个服务（统一由 MSM 进程管理，开机自动拉起）
- AdGuard Home 集成：运行状态、保护开关、DNS 统计、查询日志、黑白名单规则管理
- 更新管理：一键检查/更新 MSM 本体、MosDNS、Mihomo
- 日志查询：按服务、级别、关键字过滤
- 名单管理：
  - 白名单（国内直连 realip）
  - 黑名单（屏蔽域名）
  - 指定客户端代理（走 MosDNS 分流 + Mihomo fakeip）
  - 指定客户端直连（绕过代理）
- 配置管理：系统设置、Mihomo / MosDNS YAML 配置编辑

## 架构

```
终端（DHCP 指定 AdGuard Home 为 DNS）
  → AdGuard Home :53（去广告）
    → MosDNS :5354（fakeip 出国判断分流）
        ├─ 国内域名 → 国内 DNS（realip）
        └─ 国外域名 → Mihomo DNS :6666 → fake-ip 28.0.0.0/8 → 代理
```

端口分配：

| 服务 | 端口 | 说明 |
|---|---|---|
| adguard | `53` | AdGuard Home DNS 入口（去广告） |
| msm | `7777` | Web 管理界面 |
| mosdns | `5354` | MosDNS DNS 入口（AdGuard Home 上游） |
| mosdns | `9099` | MosDNS API |
| mihomo | `6666` | Mihomo DNS 监听 |
| mihomo | `9090` | 外部控制器 |
| mihomo | `7890/7891/7892` | HTTP / SOCKS / Mixed 代理 |
| mihomo | `7896/7877` | TProxy / Redirect（nftables 模式） |

## 目录结构

```
msm/
├── server/          # Node.js 后端（TypeScript）
│   ├── src/         # 源码
│   └── templates/   # MosDNS / Mihomo 配置模板
├── web/             # React 前端（精简版）
├── install.sh       # 安装脚本（Linux tarball/systemd）
├── uninstall.sh     # 卸载脚本
└── Makefile         # 构建脚本
```

## 构建

要求 Node.js >= 22.5（内置 `node:sqlite`）。

```bash
make build
```

或手动：

```bash
cd server && npm install && npm run build
cd ../web && npm install && npm run build
```

## 安装

```bash
sudo ./install.sh --data-dir /opt/msm
sudo systemctl start msm
```

安装脚本会自动检测系统 Node（>= 22.5，内置 `node:sqlite`），缺失时自动下载官方预编译 Node 并内嵌到 `/usr/local/msm/node`，**无需手动安装 Node**。

Web 界面：`http://<服务器IP>:7777`，默认账号 `admin` / `admin123456`。

将 MosDNS / Mihomo 二进制放入对应目录（或直接在 WebUI「更新管理」一键下载）：

```bash
/opt/msm/data/binaries/mosdns/mosdns
/opt/msm/data/binaries/mihomo/mihomo
```

### AdGuard Home

AdGuard Home 由 MSM 统一管理，需要将二进制放到 `/opt/AdGuardHome/AdGuardHome`（可通过环境变量 `MSM_ADGUARD_DIR` 自定义目录）。MSM 会像管理 MosDNS/Mihomo 一样管理它的启停，并在 WebUI 中提供去广告控制、DNS 统计、查询日志与规则管理。

> 若 AdGuard Home 此前由 systemd 管理，请先 `systemctl disable AdGuardHome` 并停止它，避免与 MSM 冲突。

## 本地开发

```bash
# 后端
cd server && npm run dev
# 前端（代理 /api 到 7777）
cd web && npm run dev
```

## 免责声明

本项目仅用于网络、DNS、流量转发及开源软件部署与管理相关的技术研究、交流和分享。不提供代理节点、订阅、账号或访问凭据。使用者必须遵守适用法律法规并自行承担使用风险。
