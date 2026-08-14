import { useEffect, useState } from "react";
import { api, apiData } from "../lib/api";

type UpdateKind = "self" | "mosdns" | "mihomo";

interface UpdateInfo {
  kind: UpdateKind;
  current: string;
  latest: string;
  hasUpdate: boolean;
  releaseNotes?: string;
  assetName?: string;
  assetSize?: number;
}

interface CurrentVersions {
  self: { current: string };
  mosdns: { current: string };
  mihomo: { current: string };
}

const KIND_META: Record<UpdateKind, { label: string; desc: string }> = {
  self: { label: "MSM 本体", desc: "控制面程序本体（需重启生效）" },
  mosdns: { label: "MosDNS", desc: "DNS 分流核心" },
  mihomo: { label: "Mihomo", desc: "fakeip 代理核心" },
};

const ALL_KINDS: UpdateKind[] = ["self", "mosdns", "mihomo"];

export function UpdatesPage() {
  const [versions, setVersions] = useState<CurrentVersions | null>(null);
  const [infos, setInfos] = useState<Record<UpdateKind, UpdateInfo | null>>({
    self: null,
    mosdns: null,
    mihomo: null,
  });
  const [checking, setChecking] = useState<UpdateKind | null>(null);
  const [applying, setApplying] = useState<UpdateKind | null>(null);
  const [msg, setMsg] = useState("");

  const loadVersions = async () => {
    try {
      const res = await api("/api/v1/updates");
      setVersions(apiData<CurrentVersions>(res));
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    loadVersions();
  }, []);

  const check = async (kind: UpdateKind) => {
    setChecking(kind);
    setMsg("");
    try {
      const res = await api(`/api/v1/updates/${kind}/check`);
      const info = apiData<UpdateInfo>(res);
      setInfos((prev) => ({ ...prev, [kind]: info }));
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setChecking(null);
    }
  };

  const apply = async (kind: UpdateKind) => {
    if (!window.confirm(`确定要更新 ${KIND_META[kind].label} 吗？`)) return;
    setApplying(kind);
    setMsg("");
    try {
      const res = await api(`/api/v1/updates/${kind}/apply`, { method: "POST" });
      if (res.success === false) throw new Error(res.error || "更新失败");
      const result = apiData<any>(res);
      setMsg(result.message || "更新完成");
      await loadVersions();
      if (kind !== "self") {
        // 组件更新后重新检查，刷新最新版本信息
        await check(kind);
      }
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setApplying(null);
    }
  };

  return (
    <>
      <div className="page-header">
        <h1>更新管理</h1>
        <p>检查并更新 MSM 本体、MosDNS、Mihomo</p>
      </div>

      {msg && <p className="mt-sm">{msg}</p>}

      <div className="flex gap-md" style={{ marginBottom: 16 }}>
        <button className="btn primary" onClick={() => ALL_KINDS.forEach((k) => check(k))} disabled={!!checking}>
          {checking ? "检查中…" : "全部检查更新"}
        </button>
      </div>

      {ALL_KINDS.map((kind) => {
        const meta = KIND_META[kind];
        const info = infos[kind];
        const current = versions?.[kind]?.current ?? "-";
        const hasUpdate = info?.hasUpdate ?? false;
        return (
          <div className="card" key={kind}>
            <div className="flex-between">
              <div>
                <h2 style={{ margin: 0 }}>{meta.label}</h2>
                <p className="text-muted" style={{ fontSize: 12, margin: "4px 0 0" }}>
                  {meta.desc}
                </p>
              </div>
              <span className={`badge ${hasUpdate ? "info" : "stopped"}`}>
                {hasUpdate ? "有更新" : info ? "已是最新" : "未检查"}
              </span>
            </div>

            <div className="mt-md flex gap-md" style={{ flexWrap: "wrap" }}>
              <div>
                <label>当前版本</label>
                <span>{current}</span>
              </div>
              <div>
                <label>最新版本</label>
                <span>{info?.latest || "-"}</span>
              </div>
              {info?.assetName && (
                <div>
                  <label>更新包</label>
                  <span className="text-muted" style={{ fontSize: 12 }}>
                    {info.assetName}
                    {info.assetSize ? `（${formatBytes(info.assetSize)}）` : ""}
                  </span>
                </div>
              )}
            </div>

            {info?.releaseNotes && info.releaseNotes.length < 500 && (
              <details className="mt-sm">
                <summary className="text-muted" style={{ cursor: "pointer", fontSize: 12 }}>
                  更新说明
                </summary>
                <pre className="text-muted" style={{ fontSize: 12, whiteSpace: "pre-wrap" }}>
                  {info.releaseNotes}
                </pre>
              </details>
            )}

            <div className="flex gap-sm mt-md">
              <button className="btn" onClick={() => check(kind)} disabled={checking === kind}>
                {checking === kind ? "检查中…" : "检查更新"}
              </button>
              <button
                className="btn primary"
                onClick={() => apply(kind)}
                disabled={applying === kind || !hasUpdate}
              >
                {applying === kind ? "更新中…" : "立即更新"}
              </button>
            </div>
          </div>
        );
      })}

      <div className="card">
        <h2>说明</h2>
        <ul className="text-muted" style={{ fontSize: 13, paddingLeft: 18 }}>
          <li>MSM 本体更新后会自动重启控制面（systemd 会自动拉起）。</li>
          <li>MosDNS / Mihomo 更新时会先停止服务、替换二进制、再重新启动。</li>
          <li>更新需要服务器能访问 GitHub。</li>
        </ul>
      </div>
    </>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
