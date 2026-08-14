import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export interface ServiceSpec {
  name: string;
  displayName: string;
  binary: string;
  args: string[];
  config: string;
  stdout: string;
  stderr: string;
  pidFile: string;
  workDir: string;
}

export interface ServiceStatus {
  name: string;
  displayName: string;
  installed: boolean;
  running: boolean;
  pid: number | null;
  status: string;
  managed: "process" | "systemd";
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export class ProcessManager {
  private procs = new Map<string, ChildProcess>();
  private dataDir: string;

  constructor(dataDir: string) {
    this.dataDir = dataDir;
  }

  // AdGuard 二进制目录：默认 /opt/AdGuardHome，可通过环境变量覆盖
  adguardDir(): string {
    return process.env.MSM_ADGUARD_DIR || "/opt/AdGuardHome";
  }

  spec(name: "mosdns" | "mihomo" | "adguard"): ServiceSpec {
    const binDir = path.join(this.dataDir, "data/binaries");
    if (name === "mosdns") {
      return {
        name,
        displayName: "MosDNS",
        binary: path.join(binDir, "mosdns/mosdns"),
        args: ["start", "-d", path.join(this.dataDir, "configs/mosdns"), "-c", "config.yaml"],
        config: path.join(this.dataDir, "configs/mosdns/config.yaml"),
        stdout: path.join(this.dataDir, "logs/mosdns.out.log"),
        stderr: path.join(this.dataDir, "logs/mosdns.err.log"),
        pidFile: path.join(this.dataDir, "logs/mosdns.pid"),
        workDir: path.join(this.dataDir, "configs/mosdns"),
      };
    }
    if (name === "mihomo") {
      return {
        name,
        displayName: "Mihomo",
        binary: path.join(binDir, "mihomo/mihomo"),
        args: ["-d", path.join(this.dataDir, "configs/mihomo"), "-f", "config.yaml"],
        config: path.join(this.dataDir, "configs/mihomo/config.yaml"),
        stdout: path.join(this.dataDir, "logs/mihomo.out.log"),
        stderr: path.join(this.dataDir, "logs/mihomo.err.log"),
        pidFile: path.join(this.dataDir, "logs/mihomo.pid"),
        workDir: path.join(this.dataDir, "configs/mihomo"),
      };
    }
    // AdGuard Home：MSM 以子进程方式管理
    return {
      name,
      displayName: "AdGuard Home",
      binary: path.join(this.adguardDir(), "AdGuardHome"),
      args: ["-s", "run"],
      config: path.join(this.adguardDir(), "AdGuardHome.yaml"),
      stdout: path.join(this.dataDir, "logs/adguard.out.log"),
      stderr: path.join(this.dataDir, "logs/adguard.err.log"),
      pidFile: path.join(this.dataDir, "logs/adguard.pid"),
      workDir: this.adguardDir(),
    };
  }

  status(name: "mosdns" | "mihomo" | "adguard"): ServiceStatus {
    const spec = this.spec(name);
    const installed = fs.existsSync(spec.binary);
    const pid = this.readPid(spec.pidFile);
    const running = pid !== null && processAlive(pid);
    return {
      name,
      displayName: spec.displayName,
      installed,
      running,
      pid: running ? pid : null,
      status: running ? "running" : installed ? "stopped" : "not-installed",
      managed: "process",
    };
  }

  list(): ServiceStatus[] {
    return [this.status("mosdns"), this.status("mihomo"), this.status("adguard")];
  }

  start(name: "mosdns" | "mihomo" | "adguard"): ServiceStatus {
    const spec = this.spec(name);
    const current = this.status(name);
    if (current.running) return current;
    if (!fs.existsSync(spec.binary)) {
      throw new Error(`${spec.displayName} 二进制不存在: ${spec.binary}`);
    }

    fs.mkdirSync(path.dirname(spec.stdout), { recursive: true });
    const out = fs.openSync(spec.stdout, "a");
    const err = fs.openSync(spec.stderr, "a");

    const child = spawn(spec.binary, spec.args, {
      cwd: spec.workDir,
      stdio: ["ignore", out, err],
      detached: true,
    });

    // 记录 pid 并让子进程脱离父进程组
    fs.writeFileSync(spec.pidFile, String(child.pid));
    this.procs.set(name, child);
    child.unref();
    fs.closeSync(out);
    fs.closeSync(err);

    return this.status(name);
  }

  async stop(name: "mosdns" | "mihomo" | "adguard", timeoutMs = 15000): Promise<void> {
    const spec = this.spec(name);
    const pid = this.readPid(spec.pidFile);
    if (pid && processAlive(pid)) {
      try {
        process.kill(pid, "SIGTERM");
      } catch {
        /* ignore */
      }
      const deadline = Date.now() + timeoutMs;
      while (processAlive(pid) && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 200));
      }
      if (processAlive(pid)) {
        try {
          process.kill(pid, "SIGKILL");
        } catch {
          /* ignore */
        }
      }
    }
    try {
      fs.rmSync(spec.pidFile, { force: true });
    } catch {
      /* ignore */
    }
  }

  async restart(name: "mosdns" | "mihomo" | "adguard"): Promise<ServiceStatus> {
    await this.stop(name);
    return this.start(name);
  }

  async stopAll(): Promise<void> {
    await Promise.all([this.stop("mosdns"), this.stop("mihomo"), this.stop("adguard")]);
  }

  async startEnabled(): Promise<void> {
    // 逐个启动，单个失败不阻塞其他服务
    for (const name of ["mosdns", "mihomo", "adguard"] as const) {
      try {
        await this.start(name);
      } catch (err) {
        console.warn(
          `启动 ${name} 失败:`,
          err instanceof Error ? err.message : String(err)
        );
      }
    }
  }

  private readPid(pidFile: string): number | null {
    try {
      const text = fs.readFileSync(pidFile, "utf8").trim();
      const pid = Number.parseInt(text, 10);
      return Number.isFinite(pid) && pid > 0 ? pid : null;
    } catch {
      return null;
    }
  }
}
