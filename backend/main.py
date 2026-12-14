"""Local-only API. The trusted workstation config is separate from repo metadata."""
from __future__ import annotations

import ipaddress
import os
import shutil
import subprocess
import tempfile
import threading
import uuid
from collections import OrderedDict
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import Field, field_validator

from .graph import BASE, Graph, Orca, Strict, load_graph


class PromptRequest(Strict):
    nodeId: str = Field(min_length=1, max_length=150)
    message: str = Field(min_length=1, max_length=12000)

    @field_validator("message")
    @classmethod
    def valid_message(cls, value):
        if not value.strip() or "\0" in value:
            raise ValueError("実装依頼を入力してください")
        return value


class Dispatch(PromptRequest):
    execute: bool
    expectedPrompt: str | None = Field(None, max_length=500000)


def _executable(name: str) -> str:
    # Resolve before changing cwd; never launch an executable shadowed by repo files.
    if Path(name).is_absolute():
        path = Path(name)
    elif "/" in name or "\\" in name:
        raise ValueError("CLIの相対パスは使用できません。絶対パスかPATH上のコマンド名を指定してください")
    else:
        path_text = os.pathsep.join(p for p in os.get_exec_path() if Path(p).is_absolute())
        found = shutil.which(name, path=path_text)
        if not found:
            raise ValueError("CLIが見つかりません。orca.argv[0] の実行ファイルを確認してください")
        path = Path(found)
    if not path.is_file() or path.suffix.lower() in {".cmd", ".bat"}:
        raise ValueError("CLIはネイティブ実行ファイルを指定してください（.cmd/.bat は不可）")
    return str(path.resolve())


def _invoke(orca: Orca, cwd: Path, prompt: str) -> dict:
    args = orca.argv
    with tempfile.TemporaryDirectory(prefix="arch-canvas-") as local, tempfile.TemporaryFile() as log:
        prompt_file = Path(local) / "request.md"
        if "{promptFile}" in args:
            prompt_file.write_bytes(prompt.encode())
        placeholders = {
            "{prompt}": prompt, "{promptFile}": str(prompt_file),
            "{repo}": str(cwd), "{worktree}": "path:" + str(cwd),
        }
        command = [_executable(args[0])] + [placeholders.get(a, a) for a in args[1:]]
        stdin = None if "{promptFile}" in args or "{prompt}" in args else prompt.encode()
        status, error = "succeeded", ""
        try:
            response = subprocess.run(
                command, cwd=cwd, shell=False, input=stdin,
                stdin=subprocess.DEVNULL if stdin is None else None,
                stdout=log, stderr=subprocess.STDOUT, timeout=orca.timeoutSeconds,
                check=False,
            )
            if response.returncode:
                status, error = "failed", f"CLI の終了コード: {response.returncode}"
        except subprocess.TimeoutExpired:
            status, error = "timed_out", "CLIが応答しません。再送する前にOrca側で受理状況を確認してください。"
        log.seek(0)
        output = log.read(65537)
        result = output[:65536].decode("utf-8", errors="replace")
        if len(output) > 65536:
            result += "\n…（64 KiB 以降を省略）"
        return {"status": status, "output": result, "error": error}


class Jobs:
    """One CLI handoff at a time per repo. Results only live in this server process."""

    def __init__(self):
        self._lock = threading.Lock()
        self._results = OrderedDict()
        self._active = set()

    def get(self, key: str):
        with self._lock:
            if key not in self._results:
                raise HTTPException(404, "ジョブがありません。サーバーを再起動した場合は履歴が消えます。")
            return self._results[key].copy()

    def start(self, orca: Orca, root: Path, prompt: str) -> str:
        job = uuid.uuid4().hex
        with self._lock:
            if root in self._active or len(self._active) >= 4:
                raise HTTPException(409, "送信処理中です。Orca側の状況を確認してからお試しください。")
            while len(self._results) >= 50:
                old = next(k for k, v in self._results.items() if v["status"] != "running")
                del self._results[old]
            self._active.add(root)
            self._results[job] = {"status": "running"}

        def run():
            try:
                result = _invoke(orca, root, prompt)
            except (ValueError, OSError) as exc:
                result = {"status": "failed", "error": str(exc)}
            except Exception:
                result = {"status": "failed", "error": "CLI起動中に予期しないエラーが発生しました"}
            with self._lock:
                self._results[job] = result
                self._active.discard(root)

        threading.Thread(target=run, daemon=True, name=f"orca-{job[:8]}").start()
        return job


def _valid_origin(request: Request) -> bool:
    if request.client is None:
        return False
    try:
        if request.client.host != "testclient" and not ipaddress.ip_address(request.client.host).is_loopback:
            return False
        host = request.headers.get("host", "").lower()
        authority = urlsplit("http://" + host)
        if (authority.hostname not in {"127.0.0.1", "localhost", "::1"}
                or authority.username is not None or authority.password is not None
                or authority.path or authority.query or authority.fragment):
            return False
        if authority.port is not None and not 1 <= authority.port <= 65535:
            return False
        origin = request.headers.get("origin")
        if origin is None:
            return True  # Non-browser API clients; browser POSTs additionally require JSON.
        return origin.lower() in {"http://" + host, "http://localhost:5173", "http://127.0.0.1:5173"}
    except (TypeError, ValueError):
        return False


def create_app(config: Path | None = None) -> FastAPI:
    api = FastAPI(title="Architecture Canvas", docs_url=None, redoc_url=None, openapi_url=None)
    jobs = Jobs()

    @api.middleware("http")
    async def protect(request: Request, call_next):
        if not _valid_origin(request) or request.headers.get("sec-fetch-site") == "cross-site":
            return JSONResponse({"detail": "ローカルの同一オリジンからのみ利用できます"}, status_code=403)
        if request.method == "POST":
            if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
                return JSONResponse({"detail": "application/json が必要です"}, status_code=415)
            size = request.headers.get("content-length")
            if not size or not size.isdecimal() or len(size) > 8 or int(size) > 2_000_000:
                return JSONResponse({"detail": "リクエストが大きすぎます"}, status_code=413)
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Content-Security-Policy"] = "frame-ancestors 'none'; base-uri 'self'; object-src 'none'"
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    def current(node_id: str | None = None) -> Graph:
        try:
            graph = load_graph(config)
        except (OSError, ValueError, RuntimeError) as exc:
            raise HTTPException(422, str(exc)) from exc
        if node_id is not None and node_id not in graph.nodes:
            raise HTTPException(404, "選択対象がありません。構成を再読み込みしてください。")
        return graph

    @api.get("/api/health")
    def health():
        return {"ok": True}

    @api.get("/api/graph")
    def get_graph():
        return current().data()

    @api.post("/api/prompt")
    def preview(req: PromptRequest):
        return {"prompt": current(req.nodeId).prompt(req.nodeId, req.message)}

    @api.post("/api/dispatch")
    def dispatch(req: Dispatch):
        graph = current(req.nodeId)
        prompt = graph.prompt(req.nodeId, req.message)
        if not req.execute:
            return {"status": "preview", "prompt": prompt, "detail": "プレビューのみ。Orcaには未送信です。"}
        if req.expectedPrompt != prompt:
            raise HTTPException(409, "プレビューを再生成してください。範囲または依頼が変わった可能性があります。")
        if graph.demo or not graph.orca.enabled:
            raise HTTPException(403, "デモまたはCLI未設定のため、Orcaには送信できません。")
        if graph.nodes[req.nodeId].kind == "external":
            raise HTTPException(403, "外部サービスは参照のみです。アプリ内の連携機能を選択してください。")
        job = jobs.start(graph.orca, graph.roots[req.nodeId], prompt)
        return {"status": "running", "jobId": job, "prompt": prompt,
                "detail": "CLIの終了は実装完了を意味しません。進捗はOrcaで確認してください。"}

    @api.get("/api/jobs/{job_id}")
    def status(job_id: str):
        return jobs.get(job_id)

    dist = BASE / "frontend" / "dist"
    if (dist / "index.html").is_file():
        api.mount("/", StaticFiles(directory=dist, html=True), name="web")
    return api


app = create_app()
