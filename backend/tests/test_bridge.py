"""Integration tests use a temporary checkout and a dummy CLI, never real Orca."""
from __future__ import annotations

import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.graph import load_graph
from backend.main import create_app


class BridgeTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name).resolve()
        self.repo = self.root / "sample repo"
        self.repo.mkdir()
        self.config = self.root / "workspace.local.json"
        self.cli = self.root / "fake.py"
        self.cli.write_text(
            "import os, sys, json, pathlib, time\n"
            "mode = sys.argv[1]\n"
            "if mode == 'sleep': time.sleep(5)\n"
            "if mode == 'bad': print('fake failure');sys.exit(7)\n"
            "if mode == 'file': prompt=pathlib.Path(sys.argv[3]).read_text(encoding='utf8')\n"
            "elif mode == 'argv': prompt=sys.argv[3]\n"
            "else: prompt=sys.stdin.buffer.read().decode()\n"
            "print(json.dumps([os.getcwd(),sys.argv[2],prompt]))\n", encoding="utf8",
        )
        self.settings = {
            "repositories": ["sample repo"],
            "orca": {"enabled": True, "argv": [sys.executable, str(self.cli), "argv", "{worktree}", "{prompt}"]},
        }
        self.manifest = {
            "nodes": [
                {"id": "a", "label": "サンプル", "kind": "app", "paths": ["."]},
                {"id": "b", "label": "GUI", "kind": "layer", "parentId": "a", "paths": ["ui"]},
                {"id": "c", "label": "グラフ", "kind": "feature", "parentId": "b",
                 "paths": ["ui/plot.ts"], "targets": ["d"]},
                {"id": "d", "label": "DB", "kind": "external"},
            ],
            "edges": [{"source": "b", "target": "c"}],
        }
        self.save()
        self.client = TestClient(create_app(self.config), base_url="http://127.0.0.1:8000")
        self.addCleanup(self.client.close)
        self.input = {"nodeId": "c", "message": "  色を変えて; echo $(whoami) & %PATH%\n末尾の空白も保持  "}

    def save(self):
        self.config.write_text(json.dumps(self.settings), encoding="utf8")
        (self.repo / "nodes.json").write_text(json.dumps(self.manifest), encoding="utf8")

    def preview(self):
        res = self.client.post("/api/prompt", json=self.input)
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()["prompt"]

    def dispatch(self, **extra):
        return self.client.post("/api/dispatch", json={**self.input, "execute": True, **extra})

    def execute(self):
        r = self.dispatch(expectedPrompt=self.preview())
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json()["status"], "running")
        url = "/api/jobs/" + r.json()["jobId"]
        for _ in range(120):
            job = self.client.get(url).json()
            if job["status"] != "running":
                return job
            time.sleep(0.03)
        self.fail("timeout waiting for fake CLI")

    def test_health_and_dynamic_reload(self):
        self.assertEqual(self.client.get("/api/health").json(), {"ok": True})
        self.assertEqual(self.client.get("/api/graph").json()["orca"]["configured"], True)
        self.assertEqual(len(self.client.get("/api/graph").json()["edges"]), 2)
        self.manifest["nodes"][2]["label"] = "編集済"
        self.save()
        self.assertIn("編集済", self.preview())

    def test_macro_layer_and_feature_scope(self):
        prompts = []
        for node_id in ("a", "b", "c"):
            self.input["nodeId"] = node_id
            prompts.append(self.preview())
        self.assertIn("アプリ全体", prompts[0])
        self.assertIn("DB", prompts[0])  # dependency crossing descendant boundary
        self.assertIn("サンプル > GUI", prompts[1])
        self.assertIn("サンプル > GUI > グラフ", prompts[2])
        self.assertIn("ui/plot.ts", prompts[2])
        self.assertIn("DB", prompts[2])
        self.assertTrue(all(p.endswith(self.input["message"]) for p in prompts))

    def test_preview_only_and_stale_guard(self):
        with patch("backend.main.subprocess.run") as run:
            prompt = self.preview()
            self.assertEqual(self.dispatch(execute=False).json()["prompt"], prompt)
            self.assertEqual(self.dispatch().status_code, 409)
            self.manifest["nodes"][2]["label"] = "更新後"
            self.save()
            self.assertEqual(self.dispatch(expectedPrompt=prompt).status_code, 409)
            self.input["nodeId"] = "d"
            self.assertEqual(self.dispatch(expectedPrompt=self.preview()).status_code, 403)
            self.settings["orca"]["enabled"] = False
            self.save()
            self.input["nodeId"] = "a"
            self.assertEqual(self.dispatch(expectedPrompt=self.preview()).status_code, 403)
            run.assert_not_called()

    def test_cli_argv_stdin_and_file(self):
        for mode, args in (("argv", ["{prompt}"]), ("stdin", []), ("file", ["{promptFile}"])):
            with self.subTest(mode=mode):
                self.settings["orca"]["argv"] = [sys.executable, str(self.cli), mode, "{worktree}", *args]
                self.save()
                result = self.execute()
                self.assertEqual(result["status"], "succeeded", result)
                self.assertEqual(json.loads(result["output"]), [str(self.repo), "path:" + str(self.repo), self.preview()])

    def test_cli_failure_and_timeout(self):
        self.settings["orca"]["argv"][2] = "bad"
        self.save()
        failed = self.execute()
        self.assertEqual(failed["status"], "failed")
        self.assertIn("7", failed["error"])
        self.settings["orca"]["argv"][2] = "sleep"
        self.settings["orca"]["timeoutSeconds"] = 1
        self.save()
        self.assertEqual(self.execute()["status"], "timed_out")

    def test_invalid_metadata_is_not_executable(self):
        for field, value in (
            ("id", "a"), ("paths", ["../secret"]), ("paths", ["C:\\private"]),
            ("paths", ["/etc"]), ("paths", ["a/../b"]), ("parentId", "a"),
            ("parentId", "c"), ("targets", ["missing"]), ("argv", ["other"]),
        ):
            with self.subTest(field=field, value=value):
                previous = self.manifest["nodes"][2].copy()
                self.manifest["nodes"][2][field] = value
                self.save()
                self.assertEqual(self.client.get("/api/graph").status_code, 422)
                self.manifest["nodes"][2] = previous

    def test_outside_symlinks(self):
        try:
            (self.repo / "outside").symlink_to(self.root, target_is_directory=True)
        except OSError as error:
            self.skipTest(str(error))
        self.manifest["nodes"][2]["paths"] = ["outside/credentials"]
        self.save()
        self.assertEqual(self.client.get("/api/graph").status_code, 422)

    def test_api_protections(self):
        self.assertEqual(self.client.get("/api/health", headers={"Host":"attacker.invalid"}).status_code, 403)
        self.assertEqual(self.client.post("/api/prompt", headers={"Origin":"https://example.com"}, json=self.input).status_code, 403)
        self.assertEqual(self.client.post("/api/prompt", content="{}").status_code, 415)
        self.assertEqual(self.dispatch(argv=["foo"]).status_code, 422)
        self.assertEqual(self.dispatch(execute="false").status_code, 422)
        self.assertEqual(self.dispatch(message="  ").status_code, 422)
        self.assertEqual(self.dispatch(nodeId="unknown").status_code, 404)
        self.assertEqual(self.client.get("/api/jobs/missing").status_code, 404)
        self.assertEqual(self.client.get("/api/graph").headers["cache-control"], "no-store")

    def test_demo_graph(self):
        with patch.dict(os.environ, {}, clear=False), patch("backend.graph.BASE", self.root):
            os.environ.pop("ARCH_CANVAS_CONFIG", None)
            # Test alternate custom settings first; no need to touch a user's local config.
            self.assertFalse(load_graph(self.config).demo)
        base = Path(__file__).resolve().parents[2]
        self.settings = {"repositories": [str(base / "examples" / name)
                                           for name in ("allinone", "recipe", "ac-ranking")]}
        self.save()
        graph = load_graph(self.config)
        self.assertFalse(graph.orca.enabled)
        self.assertIn("SQLite・habits", graph.prompt("allinone.milestone", "check"))


if __name__ == "__main__":
    unittest.main()
