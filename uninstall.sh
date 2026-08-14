#!/usr/bin/env bash
# MSM 卸载脚本
set -euo pipefail

PREFIX="${PREFIX:-/usr/local/msm}"
DATA_DIR="${DATA_DIR:-/opt/msm}"
SERVICE_NAME="msm"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --prefix) PREFIX="$2"; shift 2 ;;
    --data-dir) DATA_DIR="$2"; shift 2 ;;
    --purge) PURGE=1; shift ;;
    -h|--help)
      echo "用法: uninstall.sh [--prefix PATH] [--data-dir PATH] [--purge]"
      exit 0
      ;;
    *) echo "未知参数: $1"; exit 1 ;;
  esac
done

if [[ $EUID -ne 0 ]]; then
  echo "错误: 需要 root 权限运行"
  exit 1
fi

# 停止并移除 systemd 服务
if systemctl list-unit-files | grep -q "^$SERVICE_NAME"; then
  systemctl stop "$SERVICE_NAME" 2>/dev/null || true
  systemctl disable "$SERVICE_NAME" 2>/dev/null || true
  rm -f "/etc/systemd/system/$SERVICE_NAME.service"
  systemctl daemon-reload
fi

# 移除安装目录与符号链接
rm -rf "$PREFIX"
rm -f /usr/local/bin/msm

# 可选清除数据目录
if [[ -n "${PURGE:-}" ]]; then
  echo "==> 清除数据目录: $DATA_DIR"
  rm -rf "$DATA_DIR"
else
  echo "==> 保留数据目录: $DATA_DIR（如需删除请加 --purge）"
fi

echo "==> 卸载完成"
