# Linux 安装

MSM 本体是纯 Node.js 产物，**一个安装包同时支持 x86_64 和 ARM64**（armbian / 树莓派等）。

## 依赖

- systemd（服务管理）
- curl 或 wget（仅当需要自动下载 Node 时）

**Node.js 无需手动安装**：安装脚本会先检测系统 Node（>= 22.5），若缺失则自动下载官方预编译 Node 并内嵌到 `/usr/local/msm/node`，不污染系统环境。

## 安装

```bash
curl -L -o msm-linux.tar.gz \
  https://github.com/casselluu/msf/releases/latest/download/msm-linux-*.tar.gz

msm_extract_dir="$(mktemp -d)"
tar -xzf msm-linux.tar.gz -C "$msm_extract_dir"
sudo "$msm_extract_dir"/msm-*/install.sh
```

安装脚本默认完成：

- 检测/内嵌 Node.js（>= 22.5，含 `node:sqlite`）
- 安装后端到 `/usr/local/msm/bin`
- 安装 WebUI 到 `/usr/local/msm/web`
- 复制配置模板到 `/usr/local/msm/templates`
- 初始化数据目录 `/opt/msm`
- 安装 systemd 服务 `msm.service`
- 创建 `/usr/local/bin/msm` 入口

自定义参数：

```bash
sudo ./install.sh --prefix /usr/local/msm --data-dir /opt/msm --host 0.0.0.0 --port 7777
```

指定 Node 版本（可选）：

```bash
sudo NODE_VERSION=v22.14.0 ./install.sh
```

## 启动

```bash
sudo systemctl start msm
sudo systemctl status msm
```

Web 界面：`http://<服务器IP>:7777`，默认账号 `admin` / `admin123456`。

## 放置组件二进制

MosDNS 与 Mihomo 二进制需要用户自行准备，放入：

```bash
/opt/msm/data/binaries/mosdns/mosdns
/opt/msm/data/binaries/mihomo/mihomo
```

也可以直接在 WebUI 的「更新管理」页面一键下载对应架构的 MosDNS / Mihomo。

## AdGuard Home

AdGuard Home 由 MSM 统一管理（与 MosDNS / Mihomo 一样通过 `spawn` 子进程方式），二进制默认位于 `/opt/AdGuardHome/AdGuardHome`，可通过环境变量 `MSM_ADGUARD_DIR` 自定义：

```bash
# 自定义 AdGuard 目录
echo "MSM_ADGUARD_DIR=/custom/path" >> /etc/systemd/system/msm.service.d/env.conf
systemctl daemon-reload && systemctl restart msm
```

放置好 AdGuard 二进制后，MSM 启动时会自动拉起它，并在 WebUI 中提供：

- 服务管理（启动 / 停止 / 重启）
- 去广告保护开关
- DNS 统计与热门域名
- 查询日志
- 黑白名单过滤规则管理

> **注意**：如果 AdGuard Home 之前由 systemd 管理（如 `AdGuardHome.service`），请先停用避免端口冲突：
> ```bash
> sudo systemctl stop AdGuardHome
> sudo systemctl disable AdGuardHome
> ```

## 服务自恢复

MSM 作为 systemd 服务运行，开机后会自动拉起 **AdGuard Home、MosDNS、Mihomo** 三个服务。单个服务启动失败不影响其他服务，可在 WebUI 服务管理页手动重试。

## 卸载

```bash
sudo ./uninstall.sh --prefix /usr/local/msm --data-dir /opt/msm [--purge]
```

加 `--purge` 会同时删除数据目录。
