"""Run a guided, local MCP client or refresh its public Northbridge replay."""
import argparse
import asyncio
from base64 import b64decode
from contextlib import asynccontextmanager
import json
from pathlib import Path
import sys

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
from starlette.applications import Starlette
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import FileResponse, HTMLResponse, JSONResponse
from starlette.routing import Route
import uvicorn

ROOT = Path(__file__).resolve().parent
DOCS = ROOT / "docs"
TOPICS = ("exits", "example", "risk", "map", "vale", "form")
ASSETS = {"site.css", "chat.css", "chat.js", "mark.svg", "northbridge.svg",
          "kingswell.svg", "fonts/archivo-latin.woff2", "skins/skin.js",
          "skins/site-skins.css", "skins/favicon.svg", "skins/barlow-condensed.woff2",
          "skins/pixel.woff2"}
HOST = "127.0.0.1"


@asynccontextmanager
async def connect():
    params = StdioServerParameters(command=sys.executable, args=["-B", str(ROOT / "run_mcp.py")])
    async with stdio_client(params) as streams, ClientSession(*streams) as client:
        await client.initialize()
        tools = (await client.list_tools()).tools
        if {t.name for t in tools if t.annotations and t.annotations.readOnlyHint} != {
                "catalog", "query", "evidence", "visual"}:
            raise ValueError("Unexpected tool list")
        yield client


async def answer(client, topic):
    """Use fixed requests only. Never forward a user prompt or a client-supplied tool call."""
    if topic not in TOPICS:
        raise ValueError("Unknown question")
    trace = []
    pin = {}

    async def call(name, **args):
        params = dict(pin=pin, **args) if name != "catalog" else {}
        result = await client.call_tool(name, params)
        if result.isError or not result.content:
            raise ValueError("Tool unavailable")
        trace.append(dict(tool=name, arguments=args))
        if name == "visual":
            if len(result.content) != 2 or result.content[1].mimeType != "image/png":
                raise ValueError("Chart unavailable")
            return result.content[0].text, result.content[1].data
        data = json.loads(result.content[0].text)
        if "error" in data or any(data.get(k) != v for k, v in pin.items()):
            raise ValueError("Refresh required")
        return data

    catalog = await call("catalog")
    pin = {k: catalog[k] for k in ("scope", "snapshot")}
    if pin["scope"] != "demo:northbridge" or catalog["notesEnabled"]:
        raise ValueError("Expected the public demo")
    match, = [row[0] for row in catalog["latest"] if row[1:3] == ["Kingswell United", "2030-08-24"]]
    reply = dict(trace=trace, pin=pin)
    if topic in ("exits", "example", "risk"):
        report = await call("query", request=dict(area="exits", matches=[match], split="HT"))
        a, b = [w["us"] for w in report["windows"]]
        if topic == "exits":
            reply["text"] = (f"Northbridge completed {a['completed']} of {a['attempts']} passes out of defence "
                             f"before half-time and {b['completed']} of {b['attempts']} after it.")
            reply["note"] = "These passes started in the defensive third and went beyond it."
        elif topic == "risk":
            reply["text"] = (f"Quick threats followed {a['exitThreats']} of {a['exitLosses']} lost exits "
                             f"before the break and {b['exitThreats']} of {b['exitLosses']} afterwards.")
            reply["note"] = ("Kingswell won the ball within five seconds and reached the final third or shot "
                             "within fifteen. This comparison cannot identify the cause.")
        else:
            event = await call("evidence", reference=report["evidence"][0])
            first, second, third = event["actions"][:3]
            if first["result"] != "intercepted" or not second["r"] or second["r"] != third["n"]:
                raise ValueError("Unexpected sequence")
            reply["text"] = (f"At {first['t']}, Kingswell intercepted {first['n']}’s pass. "
                             f"{second['n']} then found {second['r']}, who passed to {third['r']} at {third['t']}.")
            reply["note"] = "The three recorded actions end with a pass, so they don’t establish a shot."
    elif topic == "map":
        if match not in catalog["tracking"]:
            raise ValueError("Tracking unavailable")
        offset = 0
        while True:
            roster = await call("evidence", reference=dict(match=match, side=0, offset=offset))
            players = [r[0] for r in roster["players"] if r[1] == "Nico Vale"]
            if players:
                player, = players
                break
            offset += len(roster["players"])
            if not roster["players"] or offset >= roster["total"]:
                raise ValueError("Player unavailable")
        caption, image = await call("visual", request=dict(kind="player", panels=[
            dict(match=match, players=[player], end="HT"), dict(match=match, players=[player], start="HT")]))
        reply.update(text="Nico Vale’s positions before and after half-time.", note=caption, image=image)
    elif topic == "vale":
        report = await call("query", request=dict(area="season", view="players", name="Vale"))
        player, = [p for p in report["rows"] if p["name"] == "Nico Vale"]
        reply["text"] = (f"Nico Vale scored {player['goals']} goals in {player['apps']} competitive games "
                         f"({player['minutes']} minutes) from {player['xG']:.2f} expected goals.")
        reply["note"] = "Season to " + report["asOf"] + ". All figures are fictional."
    else:
        report = await call("query", request=dict(area="season"))
        team = report["team"]
        reply["text"] = (f"Across {team['games']} competitive matches Northbridge have "
                         f"{team['wins']} wins, {team['draws']} draw and {team['losses']} loss. "
                         f"They scored {team['goals'][0]} and conceded {team['goals'][1]}.")
        reply["note"] = "Season to " + report["asOf"] + ". Future fixtures are excluded."
    return reply


async def replay():
    rows = {}
    async with connect() as client:
        for topic in TOPICS:
            reply = await answer(client, topic)
            if "image" in reply:
                if b64decode(reply["image"]) != (DOCS / "vale.png").read_bytes():
                    raise ValueError("Check the visual against the published chart before recording")
                reply["image"] = "vale.png"
            rows[topic] = reply
    return "// Generated from the fictional stdio server by chat_demo.py --record.\n" + (
        "window.fmReplay = " + json.dumps(rows, ensure_ascii=False, indent=2) + ";\n")


def create_app():
    @asynccontextmanager
    async def lifespan(app):
        async with connect() as client:
            app.state.client = client
            app.state.lock = asyncio.Lock()
            yield

    async def page(request):
        html = (DOCS / "chat.html").read_text()
        return HTMLResponse(html.replace('<script src="chat-replay.js" defer></script>',
                                         '<meta name="local-mcp" content="live">'))

    async def asset(request):
        name = request.path_params["name"]
        if name not in ASSETS:
            return JSONResponse({}, 404)
        return FileResponse(DOCS / name)

    async def ask(request):
        topic = request.path_params["topic"]
        if topic not in TOPICS:
            return JSONResponse({}, 404)
        try:
            async with asyncio.timeout(25), request.app.state.lock:
                return JSONResponse(await answer(request.app.state.client, topic))
        except Exception:
            return JSONResponse({"error": "MCP unavailable"}, 503)

    app = Starlette(lifespan=lifespan, routes=[Route("/", page),
                    Route("/ask/{topic}", ask, methods=["POST"]), Route("/{name:path}", asset)])

    async def local_only(request, call_next):
        port = request.scope["server"][1]
        host = HOST if port == 80 else f"{HOST}:{port}"
        origins = request.headers.getlist("origin")
        if (request.headers.getlist("host") != [host] or
                (origins or request.method == "POST") and origins != ["http://" + host] or
                request.headers.get("sec-fetch-site") == "cross-site"):
            return JSONResponse({}, 403)
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    app.add_middleware(BaseHTTPMiddleware, dispatch=local_only)
    return app


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--record", action="store_true", help="Refresh the fictional Pages replay")
    mode.add_argument("--check", action="store_true", help="Verify all recorded answers against MCP")
    parser.add_argument("--port", type=int, default=27219)
    args = parser.parse_args()
    if args.record or args.check:
        path = DOCS / "chat-replay.js"
        body = asyncio.run(replay())
        if args.check:
            if path.read_text() != body:
                raise SystemExit("The MCP replay has changed.")
            print("Six replies and the heatmap match the local MCP server.")
        else:
            path.write_text(body)
    else:
        uvicorn.run(create_app(), host=HOST, port=args.port, proxy_headers=False, access_log=False)
