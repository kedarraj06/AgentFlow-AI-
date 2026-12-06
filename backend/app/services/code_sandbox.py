"""Isolated subprocess code execution sandbox for Python, JavaScript, and JSON transforms."""

from __future__ import annotations

import asyncio
import json
import os
import re
import shutil
import sys
import tempfile
from typing import Any

from app.core.exceptions import ValidationError
from app.orchestration.expressions import evaluate_expression

_MAX_CODE_CHARS = 24000
_MAX_STDOUT_BYTES = 256 * 1024

_PYTHON_FORBIDDEN_RE = re.compile(
    r"\b(subprocess|socket|shutil|ctypes|importlib|__import__|multiprocessing|pty|fcntl)\b|"
    r"\bos\.(system|popen|exec|spawn|environ|getenv|remove|unlink|rmdir)\b|"
    r"\bopen\s*\(",
    re.IGNORECASE,
)

_JS_FORBIDDEN_RE = re.compile(
    r"\b(child_process|require\s*\(\s*['\"](?:fs|net|http|https|os|child_process|vm|worker_threads)['\"]\s*\)|"
    r"process\.env|process\.exit|Deno|Bun)\b",
    re.IGNORECASE,
)


def _sanitized_subprocess_env() -> dict[str, str]:
    """Return a minimal environment stripping all API keys, DB keys, and host secrets."""
    keep_keys = ("PATH", "SystemRoot", "WINDIR", "COMSPEC", "PATHEXT", "LANG", "LC_ALL")
    env = {k: os.environ[k] for k in keep_keys if k in os.environ}
    env["PYTHONNOUSERSITE"] = "1"
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    return env


async def execute_code_node(
    *,
    runtime: str,
    code: str,
    input_data: dict[str, Any],
    context: dict[str, Any] | None = None,
    timeout_seconds: int = 8,
) -> dict[str, Any]:
    """Execute user Python, JavaScript, or JSON transform code in an isolated child process."""
    norm_runtime = runtime.strip().lower()
    bounded_timeout = max(1, min(int(timeout_seconds), 15))

    if norm_runtime == "json_transform":
        try:
            template_obj = json.loads(code) if code.strip() else {}
        except json.JSONDecodeError as exc:
            raise ValidationError(f"Invalid JSON transform template: {exc}") from exc
        merged_ctx = {"input": input_data, **(context or {})}
        out_val = evaluate_expression(template_obj, merged_ctx, strict=False)
        return {
            "runtime": "json_transform",
            "output_data": out_val,
            "result": out_val,
        }

    if len(code) > _MAX_CODE_CHARS:
        raise ValidationError(f"Code block exceeds {_MAX_CODE_CHARS} character limit.")

    if norm_runtime == "python":
        if _PYTHON_FORBIDDEN_RE.search(code):
            raise ValidationError(
                "Python code node uses restricted system/network/file APIs disallowed in sandbox."
            )
        runner_script = (
            "import json, math, datetime, re, statistics, sys\n"
            "payload = json.loads(sys.stdin.read() or '{}')\n"
            "input_data = payload.get('input_data', {})\n"
            "context = payload.get('context', {})\n"
            "output_data = dict(input_data) if isinstance(input_data, dict) else {'result': input_data}\n"
            "user_code = payload['code']\n"
            "ns = {'input_data': input_data, 'context': context, 'output_data': output_data, "
            "'math': math, 'json': json, 're': re, 'datetime': datetime, 'statistics': statistics}\n"
            "exec(compile(user_code, '<agentflow_code>', 'exec'), ns)\n"
            "res = ns['result'] if 'result' in ns else ns.get('output_data', output_data)\n"
            "sys.stdout.write(json.dumps({'output_data': res}, default=str))\n"
        )
        with tempfile.TemporaryDirectory(prefix="af_py_") as tmpdir:
            proc = await asyncio.create_subprocess_exec(
                sys.executable,
                "-I",
                "-c",
                runner_script,
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                cwd=tmpdir,
                env=_sanitized_subprocess_env(),
            )
            stdin_bytes = json.dumps(
                {"input_data": input_data, "context": context or {}, "code": code},
                default=str,
            ).encode("utf-8")
            try:
                stdout_b, stderr_b = await asyncio.wait_for(
                    proc.communicate(stdin_bytes), timeout=bounded_timeout
                )
            except TimeoutError as exc:
                proc.kill()
                await proc.communicate()
                raise ValidationError(
                    f"Python code node timed out after {bounded_timeout}s."
                ) from exc

        if proc.returncode != 0:
            err_txt = stderr_b.decode("utf-8", errors="replace").strip()[-800:]
            raise ValidationError(f"Python code execution error: {err_txt or 'non-zero exit'}")
        if len(stdout_b) > _MAX_STDOUT_BYTES:
            raise ValidationError("Code node output exceeded 256 KB limit.")
        parsed = json.loads(stdout_b.decode("utf-8"))
        out_val = parsed.get("output_data")
        return {"runtime": "python", "output_data": out_val, "result": out_val}

    if norm_runtime in {"javascript", "js", "node"}:
        node_bin = shutil.which("node")
        if not node_bin:
            raise ValidationError(
                "Node.js runtime is not installed in the backend container for JavaScript code nodes."
            )
        if _JS_FORBIDDEN_RE.search(code):
            raise ValidationError(
                "JavaScript code node uses restricted process/filesystem/network APIs."
            )
        js_harness = (
            "let raw = '';\n"
            "process.stdin.setEncoding('utf8');\n"
            "process.stdin.on('data', c => raw += c);\n"
            "process.stdin.on('end', () => {\n"
            "  const payload = JSON.parse(raw || '{}');\n"
            "  const input_data = payload.input_data || {};\n"
            "  const context = payload.context || {};\n"
            "  let output_data = Array.isArray(input_data) ? [...input_data] : { ...input_data };\n"
            "  const fn = new Function('input_data', 'context', 'output_data', payload.code + '\\nreturn output_data;');\n"
            "  const res = fn(input_data, context, output_data);\n"
            "  process.stdout.write(JSON.stringify({ output_data: res === undefined ? output_data : res }));\n"
            "});\n"
        )
        with tempfile.TemporaryDirectory(prefix="af_js_") as tmpdir:
            proc = await asyncio.create_subprocess_exec(
                node_bin,
                "-e",
                js_harness,
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                cwd=tmpdir,
                env=_sanitized_subprocess_env(),
            )
            stdin_bytes = json.dumps(
                {"input_data": input_data, "context": context or {}, "code": code},
                default=str,
            ).encode("utf-8")
            try:
                stdout_b, stderr_b = await asyncio.wait_for(
                    proc.communicate(stdin_bytes), timeout=bounded_timeout
                )
            except TimeoutError as exc:
                proc.kill()
                await proc.communicate()
                raise ValidationError(
                    f"JavaScript code node timed out after {bounded_timeout}s."
                ) from exc

        if proc.returncode != 0:
            err_txt = stderr_b.decode("utf-8", errors="replace").strip()[-800:]
            raise ValidationError(f"JavaScript code execution error: {err_txt or 'non-zero exit'}")
        if len(stdout_b) > _MAX_STDOUT_BYTES:
            raise ValidationError("Code node output exceeded 256 KB limit.")
        parsed = json.loads(stdout_b.decode("utf-8"))
        return {"runtime": "javascript", "output_data": parsed.get("output_data")}

    raise ValidationError(f"Unsupported code runtime '{runtime}'.")
