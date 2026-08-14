import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, apiData } from "../lib/api";

interface ServiceStatus {
  name: string;
  displayName: string;
  installed: boolean;
  running: boolean;
  pid: number | null;
  status: string;
}

export function DashboardPage() {
  const [services, setServices] = useState<ServiceStatus[]>([]);
  const [version, setVersion] = useState("");

  useEffect(() => {
    const load = async () => {
      try {
        const res = await api("/api/v1/services");
        setServices(apiData<ServiceStatus[]>(res, []));
      } catch {
        /* ignore */
      }
      try {
        const res = await api("/api/v1/version");
        setVersion(apiData<{ version: string }>(res).version);
      } catch {
        /* ignore */
      }
    };
    load();
    const id = window.setInterval(load, 5000);
    return () => window.clearInterval(id);
  }, []);

  const runningCount = services.filter((s) => s.running).length;

  return (
    <>
      <div className="page-header">
        <h1>仪表盘</h1>
        <p>MSM 控制面 {version ? `v${version}` : ""}</p>
      </div>

      <div className="grid-2">
        <div className="card">
          <h2>服务概览</h2>
          <p className="text-muted">
            运行中 <span className="text-success">{runningCount}</span> / {services.length}
          </p>
          <table>
            <thead>
              <tr>
                <th>服务</th>
                <th>状态</th>
                <th>PID</th>
              </tr>
            </thead>
            <tbody>
              {services.map((s) => (
                <tr key={s.name}>
                  <td>{s.displayName}</td>
                  <td>
                    <span className={`badge ${s.running ? "running" : s.installed ? "stopped" : "missing"}`}>
                      {s.running ? "运行中" : s.installed ? "已停止" : "未安装"}
                    </span>
                  </td>
                  <td>{s.pid ?? "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-md">
            <Link to="/services" className="btn">
              管理服务
            </Link>
          </div>
        </div>

        <div className="card">
          <h2>快速入口</h2>
          <div className="flex gap-sm" style={{ flexWrap: "wrap" }}>
            <Link to="/lists" className="btn">
              白名单 / 黑名单
            </Link>
            <Link to="/lists" className="btn">
              客户端分流控制
            </Link>
            <Link to="/logs" className="btn">
              日志查询
            </Link>
            <Link to="/config" className="btn">
              配置管理
            </Link>
            <Link to="/updates" className="btn">
              更新管理
            </Link>
          </div>
          <div className="mt-md text-muted" style={{ fontSize: 13 }}>
            <p>MosDNS 负责 DNS 分流（:53），Mihomo 负责 fakeip 代理（DNS :6666）。</p>
            <p>客户端默认不走代理；将客户端 IP 加入「指定客户端代理」名单后，该客户端流量会走 MosDNS 分流与 Mihomo fakeip。</p>
          </div>
        </div>
      </div>
    </>
  );
}
