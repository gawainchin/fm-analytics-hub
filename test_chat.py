"""Check the guided chat against the actual local MCP server."""
from importlib.util import find_spec
import json
from pathlib import Path
import shutil
import unittest

ROOT = Path(__file__).resolve().parent
RECORDED = json.loads((ROOT / "docs/chat-replay.js").read_text().split("window.fmReplay = ")[1].strip().rstrip(";"))


@unittest.skipUnless(find_spec("mcp"), "Install requirements-mcp.txt")
class ChatDemo(unittest.TestCase):
    def test_chat(self):
        from starlette.testclient import TestClient
        from chat_demo import create_app, TOPICS
        origin = "http://127.0.0.1:27219"
        with TestClient(create_app(), base_url=origin) as client:
            self.assertIn('name="local-mcp"', client.get("/").text)
            self.assertNotIn('src="chat-replay.js"', client.get("/").text)
            self.assertEqual(client.post("/ask/exits").status_code, 403)
            self.assertEqual(client.post("/ask/exits", headers={"origin": "https://example.org"}).status_code, 403)
            self.assertEqual(client.get("/", headers={"host": "example.org"}).status_code, 403)
            self.assertEqual(client.get("/chat-replay.js").status_code, 404)
            self.assertEqual(client.get("/.local/notebook.sqlite3").status_code, 404)
            def ask(topic):
                return client.post("/ask/" + topic, headers={"origin": origin})
            self.assertEqual(ask("memory").status_code, 404)
            self.assertEqual(set(TOPICS), set(RECORDED))
            for topic in TOPICS:
                if topic == "map" and not (shutil.which("node") and (ROOT / "office/node_modules/@napi-rs/canvas").is_dir()):
                    continue
                result = ask(topic)
                self.assertEqual(result.status_code, 200)
                reply = result.json()
                if topic == "map":
                    self.assertTrue(reply["image"].startswith("iVBOR"))
                    reply["image"] = "vale.png"
                self.assertEqual(reply, RECORDED[topic])
                self.assertEqual(reply["trace"][0]["tool"], "catalog")
                self.assertEqual(reply["pin"]["scope"], "demo:northbridge")
            self.assertIn("23 of 26", RECORDED["exits"]["text"])
            self.assertIn("33:05", RECORDED["example"]["text"])
            self.assertIn("138/450", RECORDED["map"]["note"])
