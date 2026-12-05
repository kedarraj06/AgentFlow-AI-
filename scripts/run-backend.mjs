import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import process from "node:process";

const rootDir = process.cwd();
const backendDir = path.join(rootDir, "backend");

export function resolveBackendPython() {
  const candidates =
    process.platform === "win32"
      ? [
          path.join(backendDir, ".venv", "Scripts", "python.exe"),
          path.join(backendDir, "venv", "Scripts", "python.exe"),
        ]
      : [
          path.join(backendDir, ".venv", "bin", "python"),
          path.join(backendDir, "venv", "bin", "python"),
        ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return process.platform === "win32" ? "python" : "python3";
}

const mode = process.argv[2] ?? "api";
const python = resolveBackendPython();
const args =
  mode === "worker"
    ? ["-m", "app.worker"]
    : ["-m", "uvicorn", "app.main:app", "--reload", "--host", "0.0.0.0", "--port", "8000"];

if (process.argv[1]?.endsWith("run-backend.mjs")) {
  const child = spawn(python, args, {
    cwd: backendDir,
    stdio: "inherit",
    shell: false,
  });
  child.on("exit", (code) => process.exit(code ?? 0));
}
