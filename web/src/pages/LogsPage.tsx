import { useEffect, useRef, useState } from "react";
import { api, apiData } from "../lib/api";

interface LogEntry {
  time: string;
  level: string;
  message: string;
  raw: string;
}

type Service = "msm" | "mosdns" | "mihomo";

const SERVICES: { value: Service; label: string }[] = [
  { value: "msm", label: "MSM" },
  { value: "mosdns", label: "MosDNS" },
  { value: "mihomo", label: "Mihomo" },
];

const LEVELS = ["all", "ERROR", "WARN", "INFO", "DEBUG"];

export function LogsPage() {
  const [service, setService] = useState<Service>("msm");
  const [level, setLevel] = useState("all");
  const [keyword, setKeyword] = useState("");
  const [lines, setLines] = useState(200);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [stats, setStats] = useState({ total: 0, error: 0, warn: 0, info: 0, debug: 0 });
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const load = async () => {
    if (pausedRef.current) return;
    const params = new URLSearchParams({ lines: String(lines), level });
    if (keyword.trim()) params.set("q", keyword.trim());
    try {
      const res = await api(`/api/v1/logs/${service}?${params}`);
      const data = apiData<{ logs: LogEntry[]; stats: Record<string, number> }>(res);
      setLogs(data.logs ?? []);
      setStats({
        total: data.stats?.total ?? 0,
        error: data.stats?.error ?? 0,
        warn: data.stats?.warn ?? 0,
        info: data.stats?.info ?? 0,
        debug: data.stats?.debug ?? 0,
      });
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    load();
    const id = window.setInterval(load, 5000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [service, level, keyword, lines]);

  const clearLogs = async () => {
    await api(`/api/v1/logs/${service}`, { method: "DELETE" });
    await load();
  };

  return (
    <>
      <div className="page-header">
        <h1>日志查询</h1>
        <p>查看 MSM / MosDNS / Mihomo 运行日志</p>
      </div>

      <div className="card">
        <div className="flex gap-md" style={{ flexWrap: "wrap", alignItems: "end" }}>
          <div>
            <label>服务</label>
            <select value={service} onChange={(e) => setService(e.target.value as Service)}>
              {SERVICES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label>级别</label>
            <select value={level} onChange={(e) => setLevel(e.target.value)}>
              {LEVELS.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </div>
          <div style={{ flex: 1, minWidth: 160 }}>
            <label>关键字</label>
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索日志内容"
            />
          </div>
          <div>
            <label>行数</label>
            <input
              type="number"
              value={lines}
              min={10}
              max={10000}
              onChange={(e) => setLines(Number(e.target.value) || 200)}
              style={{ width: 90 }}
            />
          </div>
          <div className="flex gap-sm">
            <button className="btn" onClick={() => setPaused(!paused)}>
              {paused ? "继续" : "暂停"}
            </button>
            <button className="btn" onClick={load}>
              刷新
            </button>
            <button className="btn danger" onClick={clearLogs}>
              清空
            </button>
          </div>
        </div>
        <div className="mt-sm text-muted" style={{ fontSize: 12 }}>
          共 {stats.total} 条 · 错误 {stats.error} · 警告 {stats.warn} · 信息 {stats.info} · 调试 {stats.debug}
        </div>
      </div>

      <div className="log-view">
        {logs.length === 0 ? (
          <div className="text-muted">暂无日志</div>
        ) : (
          logs.map((entry, i) => (
            <div key={i} className={`log-line ${entry.level.toLowerCase()}`}>
              {entry.time && <span className="text-muted">[{entry.time}] </span>}
              <span className="text-muted">[{entry.level}] </span>
              {entry.message}
            </div>
          ))
        )}
      </div>
    </>
  );
}
