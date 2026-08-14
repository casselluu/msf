import { useEffect, useState } from "react";
import { api, apiData } from "../lib/api";

interface ServiceStatus {
  name: string;
  displayName: string;
  installed: boolean;
  running: boolean;
  pid: number | null;
  status: string;
}

export function ServicesPage() {
  const [services, setServices] = useState<ServiceStatus[]>([]);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");

  const load = async () => {
    try {
      const res = await api("/api/v1/services");
      setServices(apiData<ServiceStatus[]>(res, []));
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    load();
    const id = window.setInterval(load, 5000);
    return () => window.clearInterval(id);
  }, []);

  const runAction = async (name: string, action: "start" | "stop" | "restart") => {
    setBusy(`${name}:${action}`);
    setMsg("");
    try {
      const res = await api(`/api/v1/services/${name}/${action}`, { method: "POST" });
      if (res.success === false) throw new Error(res.error || "操作失败");
      setMsg(`${name} ${action} 成功`);
      await load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy("");
    }
  };

  const actionLabel = (a: string) =>
    a === "start" ? "启动" : a === "stop" ? "停止" : "重启";

  return (
    <>
      <div className="page-header">
        <h1>服务管理</h1>
        <p>管理 MosDNS 与 Mihomo 进程</p>
      </div>

      {msg && <p className="mt-sm">{msg}</p>}

      {services.map((s) => (
        <div className="card" key={s.name}>
          <div className="flex-between">
            <div>
              <h2 style={{ margin: 0 }}>{s.displayName}</h2>
              <span className={`badge ${s.running ? "running" : s.installed ? "stopped" : "missing"}`}>
                {s.running ? "运行中" : s.installed ? "已停止" : "未安装"}
              </span>
              {s.pid && <span className="text-muted" style={{ marginLeft: 8 }}>PID {s.pid}</span>}
            </div>
            <div className="flex gap-sm">
              <button
                className="btn success sm"
                disabled={!!busy || s.running}
                onClick={() => runAction(s.name, "start")}
              >
                {busy === `${s.name}:start` ? "…" : "启动"}
              </button>
              <button
                className="btn danger sm"
                disabled={!!busy || !s.running}
                onClick={() => runAction(s.name, "stop")}
              >
                {busy === `${s.name}:stop` ? "…" : "停止"}
              </button>
              <button
                className="btn sm"
                disabled={!!busy}
                onClick={() => runAction(s.name, "restart")}
              >
                {busy === `${s.name}:restart` ? "…" : "重启"}
              </button>
            </div>
          </div>
        </div>
      ))}

      <div className="card">
        <h2>说明</h2>
        <p className="text-muted" style={{ fontSize: 13 }}>
          MosDNS 二进制位于 <code>data/binaries/mosdns/mosdns</code>，Mihomo 二进制位于{" "}
          <code>data/binaries/mihomo/mihomo</code>。未安装时请将对应二进制文件放入相应目录后重启控制面。
        </p>
      </div>
    </>
  );
}
