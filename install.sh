#!/usr/bin/env bash
# MSM 安装脚本（Linux）
# 安装控制面到 /usr/local/msm，数据目录默认 /opt/msm
# 自动检测 Node.js，缺失时下载官方预编译 Node 内嵌到安装目录
set -euo pipefail

PREFIX="${PREFIX:-/usr/local/msm}"
DATA_DIR="${DATA_DIR:-/opt/msm}"
SERVICE_NAME="msm"
BIN_DIR="${PREFIX}/bin"
WEB_DIR="${PREFIX}/web"
TPL_DIR="${PREFIX}/templates"
NODE_DIR="${PREFIX}/node"
NODE_MIN_VERSION="22.5.0"

usage() {
  cat <<EOF
用法: install.sh [选项]

选项:
  --prefix PATH      安装目录（默认 /usr/local/msm）
  --data-dir PATH    数据目录（默认 /opt/msm）
  --host HOST        监听地址（默认 0.0.0.0）
  --port PORT        Web 端口（默认 7777）

EOF
}

HOST="0.0.0.0"
PORT="7777"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --prefix) PREFIX="$2"; shift 2 ;;
    --data-dir) DATA_DIR="$2"; shift 2 ;;
    --host) HOST="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "未知参数: $1"; usage; exit 1 ;;
  esac
done

if [[ $EUID -ne 0 ]]; then
  echo "错误: 需要 root 权限运行"
  exit 1
fi

# ---------- 工具函数 ----------
version_ge() {
  # 比较版本号 a >= b
  [[ "$(printf '%s\n%s\n' "$2" "$1" | sort -V | head -n1)" == "$2" ]]
}

detect_arch() {
  local arch
  arch="$(uname -m)"
  case "$arch" in
    x86_64|amd64) echo "x64" ;;
    aarch64|arm64) echo "arm64" ;;
    armv7l) echo "armv7l" ;;
    *)
      echo "不支持的 CPU 架构: $arch" >&2
      exit 1
      ;;
  esac
}

# 查找系统可用的 node（>= 22.5.0）
find_system_node() {
  local candidate candidates=()
  if command -v node >/dev/null 2>&1; then candidates+=("$(command -v node)"); fi
  if command -v nodejs >/dev/null 2>&1; then candidates+=("$(command -v nodejs)"); fi
  for candidate in "${candidates[@]}"; do
    local ver
    if ver="$("$candidate" --version 2>/dev/null)"; then
      ver="${ver#v}"
      if version_ge "$ver" "$NODE_MIN_VERSION"; then
        echo "$candidate"
        return 0
      fi
    fi
  done
  return 1
}

# 下载并内嵌官方 Node（静态免 glibc 依赖）
install_embedded_node() {
  local arch node_version node_url node_tgz tmp
  arch="$(detect_arch)"
  node_version="${NODE_VERSION:-v22.14.0}"
  node_tgz="node-${node_version}-linux-${arch}.tar.xz"
  node_url="https://nodejs.org/dist/${node_version}/${node_tgz}"
  tmp="$(mktemp -d)"

  echo "==> 下载 Node.js ${node_version} (linux-${arch}) ..."
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL "$node_url" -o "$tmp/$node_tgz"
  elif command -v wget >/dev/null 2>&1; then
    wget -q "$node_url" -O "$tmp/$node_tgz"
  else
    echo "错误: 需要 curl 或 wget 下载 Node" >&2
    rm -rf "$tmp"
    exit 1
  fi

  echo "==> 解压 Node 到 $NODE_DIR ..."
  rm -rf "$NODE_DIR"
  mkdir -p "$PREFIX"
  tar -xJf "$tmp/$node_tgz" -C "$tmp"
  # 官方包内结构: node-v22.14.0-linux-x64/{bin,include,lib,share}
  local extracted
  extracted="$(find "$tmp" -maxdepth 1 -type d -name 'node-*linux-*' | head -n1)"
  if [[ -z "$extracted" ]]; then
    echo "错误: Node 包结构异常" >&2
    rm -rf "$tmp"
    exit 1
  fi
  mv "$extracted" "$NODE_DIR"
  rm -rf "$tmp"
  echo "    内嵌 Node 安装完成: $NODE_DIR/bin/node"
}

echo "==> 安装 MSM 控制面"
echo "    安装目录: $PREFIX"
echo "    数据目录: $DATA_DIR"

# ---------- 处理 Node.js ----------
SYSTEM_NODE=""
if NODE_BIN="$(find_system_node)"; then
  SYSTEM_NODE="$NODE_BIN"
  echo "==> 使用系统 Node: $SYSTEM_NODE ($("$SYSTEM_NODE" --version))"
fi

mkdir -p "$PREFIX"

if [[ -z "$SYSTEM_NODE" ]]; then
  # 系统无可用 Node，内嵌官方 Node
  install_embedded_node
  NODE_BIN="${NODE_DIR}/bin/node"
else
  NODE_BIN="$SYSTEM_NODE"
fi

# ---------- 安装目录 ----------
mkdir -p "$BIN_DIR" "$WEB_DIR/dist" "$TPL_DIR"

# 复制文件（脚本与 server/ web/ 同级）
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC_DIR="$SCRIPT_DIR"

if [[ -d "$SRC_DIR/server/dist" ]]; then
  cp -R "$SRC_DIR/server/dist/." "$BIN_DIR/"
else
  echo "警告: 未找到 server/dist，跳过（请先构建后端）"
fi

if [[ -d "$SRC_DIR/web/dist" ]]; then
  cp -R "$SRC_DIR/web/dist/." "$WEB_DIR/dist/"
else
  echo "警告: 未找到 web/dist，跳过（请先构建前端）"
fi

if [[ -d "$SRC_DIR/server/templates" ]]; then
  cp -R "$SRC_DIR/server/templates/." "$TPL_DIR/"
fi

# ---------- 创建启动入口 ----------
cat > "$PREFIX/msm" <<EOF
#!/usr/bin/env bash
exec "$NODE_BIN" "$BIN_DIR/index.js" \\
  --config "$DATA_DIR" \\
  --host "$HOST" \\
  --port "$PORT" \\
  "\$@"
EOF
chmod 0755 "$PREFIX/msm"
ln -sf "$PREFIX/msm" /usr/local/bin/msm

# ---------- 创建数据目录 ----------
mkdir -p "$DATA_DIR"

# ---------- 安装 systemd 服务 ----------
SYSTEMD_DIR="/etc/systemd/system"
cat > "$SYSTEMD_DIR/$SERVICE_NAME.service" <<EOF
[Unit]
Description=msm 控制面（MosDNS 分流 + Mihomo fakeip）
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=root
WorkingDirectory=$PREFIX
Environment=MSM_DATA_DIR=$DATA_DIR
ExecStart=$PREFIX/msm
Restart=on-failure
RestartSec=2
TimeoutStopSec=30
LimitNOFILE=1048576

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable "$SERVICE_NAME" >/dev/null 2>&1 || true

echo ""
echo "==> 安装完成"
echo "    启动服务:  systemctl start $SERVICE_NAME"
echo "    Web 界面:  http://<服务器IP>:$PORT"
echo "    默认账号:  admin / admin123456（首次登录后请修改密码）"
echo "    数据目录:  $DATA_DIR"
if [[ -n "$SYSTEM_NODE" ]]; then
  echo "    Node 运行时: 系统自带 ($SYSTEM_NODE)"
else
  echo "    Node 运行时: 已内嵌 ($NODE_DIR)"
fi
echo ""
echo "    将 MosDNS 二进制放入:  $DATA_DIR/data/binaries/mosdns/mosdns"
echo "    将 Mihomo 二进制放入:  $DATA_DIR/data/binaries/mihomo/mihomo"
