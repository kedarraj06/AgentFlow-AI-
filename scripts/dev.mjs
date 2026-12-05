import { spawn } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { resolveBackendPython } from "./run-backend.mjs";

const rootDir = process.cwd();
const backendDir = path.join(rootDir, "backend");
const frontendDir = path.join(rootDir, "frontend");
const python = resolveBackendPython();
const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";

const services = [
  {
    name: "backend-api",
    color: "\x1b[36m",
    cmd: python,
    args: ["-m", "uvicorn", "app.main:app", "--reload", "--host", "0.0.0.0", "--port", "8000"],
    cwd: backendDir,
  },
  {
    name: "backend-worker",
    color: "\x1b[35m",
    cmd: python,
    args: ["-m", "app.worker"],
    cwd: backendDir,
  },
  {
    name: "frontend",
    color: "\x1b[32m",
    cmd: npmCmd,
    args: ["run", "dev"],
    cwd: frontendDir,
  },
];

const reset = "\x1b[0m";
const children = [];
let shuttingDown = false;

function prefixStream(stream, label, color, target) {
  let buffer = "";
  stream.on("data", (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (line.length > 0) {
        target.write(`${color}[${label}]${reset} ${line}\n`);
      }
    }
  });
  stream.on("end", () => {
    if (buffer.length > 0) {
      target.write(`${color}[${label}]${reset} ${buffer}\n`);
    }
  });
}

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      if (process.platform === "win32" && child.pid) {
        spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
      } else {
        child.kill("SIGTERM");
      }
    }
  }
  setTimeout(() => process.exit(exitCode), 300);
}

for (const svc of services) {
  const child = spawn(svc.cmd, svc.args, {
    cwd: svc.cwd,
    stdio: ["ignore", "pipe", "pipe"],
    shell: process.platform === "win32" && svc.cmd.endsWith(".cmd"),
  });
  prefixStream(child.stdout, svc.name, svc.color, process.stdout);
  prefixStream(child.stderr, svc.name, svc.color, process.stderr);
  child.on("exit", (code) => {
    if (!shuttingDown) {
      console.error(`${svc.color}[${svc.name}]${reset} exited with code ${code ?? 0}`);
      shutdown(code ?? 1);
    }
  });
  children.push(child);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
