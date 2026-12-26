"""Public client and privacy checks. No game, network service or existing notebook needed."""
import asyncio
from base64 import b64decode
from importlib.util import find_spec
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

from fm31 import service, store
from fm31.adapters import execute
from scripts.build_site import TARGET, source

ROOT = Path(__file__).resolve().parent
SCOPE = "demo:northbridge"
URL = "http://127.0.0.1:27218"
EXITS = {"area": "exits", "matches": [8104], "split": "HT"}


class PublicDemo(unittest.TestCase):
    def test_cli_works_without_site_packages(self):
        def call(*args):
            return subprocess.run([sys.executable, "-BS", "-m", "fm31.ask", *args], cwd=ROOT,
                                  capture_output=True, text=True, timeout=20)
        result = call("catalog")
        self.assertEqual(result.returncode, 0, result.stderr)
        catalog = json.loads(result.stdout)
        self.assertEqual(catalog["scope"], SCOPE)
        self.assertFalse(catalog["notesEnabled"])
        reply = call("query", json.dumps(EXITS), "--scope", SCOPE, "--snapshot", catalog["snapshot"])
        self.assertEqual(reply.returncode, 0, reply.stderr)
        data = json.loads(reply.stdout)
        self.assertEqual([w["us"]["completed"] for w in data["windows"]], [16, 23])
        for failure in (call("query", json.dumps(EXITS), "--snapshot", "old"),
                        call("query", '{"area":"season","area":"cover"}'),
                        call("query", '{"area":"season","path":"ignored"}')):
            self.assertNotEqual(failure.returncode, 0)
            self.assertEqual(failure.stdout, "")
            self.assertIn("error", json.loads(failure.stderr))

    def test_static_report_is_generated_only_from_the_fictional_career(self):
        self.assertEqual(TARGET.read_text(encoding="utf-8"), source())

    def test_repeat_ingest_and_read_only_fallback(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            first = service.ingest(root)
            db = store.path(root)
            before = db.stat().st_mtime_ns
            second = service.ingest(root)
            self.assertEqual(first.pin, second.pin)
            self.assertEqual(db.stat().st_mtime_ns, before)
            db.rename(root / "preserved.sqlite3")
            db.write_bytes(b"unrelated file")
            self.assertEqual(service.current(root).storage, "reports")
            self.assertEqual(db.read_bytes(), b"unrelated file")
            self.assertIsNone(store.read(root, **first.pin))


@unittest.skipUnless(find_spec("fastapi") and find_spec("httpx"), "Install requirements-test.txt")
class OfficeAPI(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls):
        from office_server import create_app
        cls.make_app = staticmethod(create_app)

    async def asyncSetUp(self):
        from httpx import ASGITransport, AsyncClient

        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        app = await asyncio.to_thread(self.make_app, self.root)
        self.client = AsyncClient(transport=ASGITransport(app=app), base_url=URL)
        self.addAsyncCleanup(self.client.aclose)
        self.query = "?scope=" + SCOPE
        r = await self.client.get("/api/v1/office" + self.query)
        self.assertEqual(r.status_code, 200)
        self.office = r.json()
        self.pin = dict(scope=SCOPE, snapshot=self.office["refresh"]["generation"])
        self.headers = {"Origin": URL, "X-Office-Generation": self.pin["snapshot"]}

    def post(self, op, body, headers=None):
        return self.client.post("/api/v1/analytics/" + op + self.query, json=body,
                                headers=self.headers if headers is None else headers)

    async def test_fixture_scout_and_match_are_distinct(self):
        upcoming = self.office["config"]["fixtures"][-1]
        scout, = self.office["briefings"]
        self.assertFalse(upcoming["played"])
        self.assertEqual(scout["opponent"], upcoming["opponent"])
        self.assertEqual(scout["detailed_matches"], "3")
        self.assertEqual(scout["shots_for"], "37")
        self.assertTrue(self.office["analytics"])
        match = await self.client.get("/api/v1/matches/8104" + self.query, headers=self.headers)
        self.assertEqual(match.json()["score"], [2, 1])
        self.assertEqual((await self.client.get("/api/v1/matches/8105" + self.query, headers=self.headers)).status_code, 404)
        response = (await self.post("query", dict(pin=self.pin, request=EXITS))).json()
        self.assertEqual(response, service.current(self.root).query(self.pin, EXITS))

    async def test_reject_foreign_site_stale_pin_and_unsafe_input(self):
        for headers in ({}, {"Origin": "https://example.org"}, {"Origin": URL, "Host": "example.org"},
                        {"Origin": URL, "Sec-Fetch-Site": "cross-site"}):
            self.assertEqual((await self.post("catalog", {}, headers)).status_code, 403)
        self.assertEqual((await self.post("catalog", {}, {"Origin": URL})).status_code, 409)
        self.assertEqual((await self.client.get("/api/v1/office?scope=other")).status_code, 404)
        self.assertEqual((await self.client.get("/api/v1/office?scope=x&scope=y")).status_code, 400)
        self.assertEqual((await self.post("query", {"surplus": "x" * 4000})).status_code, 413)
        stale = dict(self.pin, snapshot="old")
        for op in ("query", "visual"):
            self.assertEqual((await self.post(op, dict(pin=stale, request=EXITS))).status_code, 409)
        path = "/api/v1/analytics/catalog" + self.query
        malformed = await self.client.post(path, content='{"a":0,"a":1}', headers={
            **self.headers, "Content-Type": "application/json"})
        self.assertEqual(malformed.status_code, 400)
        for filename in ("/.local/notebook.sqlite3", "/sample_career.py", "/.git/config"):
            self.assertEqual((await self.client.get(filename)).status_code, 404)

    async def test_notebook_selection_cannot_escape_the_office(self):
        from review_sqlite import NOTES
        notes = [dict.fromkeys(NOTES.split(), "") for _ in range(2)]
        for i, note in enumerate(notes):
            note.update(id="review-" + str(i), rev=1, match=8104, kind="manual", subjects=[],
                        status="unknown", verdict="Keep", marks=[], original="Test review",
                        question="test-note-" + str(i))
        body = dict(version=1, scope=SCOPE, decisions=notes, followups=[])
        r = await self.client.post("/api/v1/import" + self.query, headers=self.headers, json=body)
        self.assertEqual(r.status_code, 200, r.text)
        memory = dict(area="memory", matches=[8104], notes=True)
        scoped = dict(memory, decisionIds=["review-0"])
        r = await self.post("query", dict(pin=self.pin, request=scoped))
        self.assertEqual(r.status_code, 200, r.text)
        self.assertIn("test-note-0", r.text)
        self.assertNotIn("test-note-1", r.text)
        for request in (memory, scoped):
            result = execute("query", dict(pin=self.pin, request=request), load=lambda: service.current(self.root))
            self.assertNotIn("test-note-", json.dumps(result))
        self.assertFalse((await self.post("catalog", {})).json()["notesEnabled"])
        self.assertNotIn(b"test-note-", store.path(self.root).read_bytes())
        saved = (await self.client.get("/api/v1/export" + self.query)).json()
        self.assertEqual(len(saved["decisions"]), 2)


@unittest.skipUnless(find_spec("mcp"), "Install requirements-mcp.txt")
class Stdio(unittest.TestCase):
    def test_client_can_discover_and_use_the_read_only_tools(self):
        asyncio.run(asyncio.wait_for(self.session(), timeout=50))

    async def session(self):
        from mcp import ClientSession, StdioServerParameters
        from mcp.client.stdio import stdio_client

        with tempfile.TemporaryDirectory() as tmp:
            args = StdioServerParameters(command=sys.executable, args=["-B", str(ROOT / "run_mcp.py")], cwd=tmp)
            async with stdio_client(args) as (read, write), ClientSession(read, write) as client:
                await client.initialize()
                tools = (await client.list_tools()).tools
                self.assertEqual({t.name for t in tools}, {"catalog", "query", "evidence", "visual"})
                self.assertTrue(all(t.annotations.readOnlyHint and not t.annotations.destructiveHint for t in tools))

                async def call(name, **kw):
                    r = await client.call_tool(name, kw)
                    self.assertFalse(r.isError, r)
                    return json.loads(r.content[0].text)

                catalog = await call("catalog")
                pin = {key: catalog[key] for key in ("scope", "snapshot")}
                self.assertEqual(pin["scope"], SCOPE)
                report = await call("query", pin=pin, request=EXITS)
                self.assertEqual(report["windows"][1]["us"]["completed"], 23)
                event = await call("evidence", pin=pin, reference=report["evidence"][0])
                self.assertTrue(event["actions"])
                memory = await call("query", pin=pin, request=dict(area="memory", matches=[8104], notes=True))
                self.assertEqual(memory["coverage"], "unavailable")
                if shutil.which("node") and (ROOT / "office/node_modules/@napi-rs/canvas").is_dir():
                    request = dict(kind="player", panels=[dict(match=8104, players=[109], start="HT")])
                    chart = await client.call_tool("visual", dict(pin=pin, request=request))
                    self.assertFalse(chart.isError)
                    self.assertIn("138/450", chart.content[0].text)
                    self.assertEqual(chart.content[1].mimeType, "image/png")
                    self.assertTrue(b64decode(chart.content[1].data).startswith(b"\x89PNG\r\n\x1a\n"))


if __name__ == "__main__":
    unittest.main()
