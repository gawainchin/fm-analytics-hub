"""Open the fictional Manager's Office on this computer only."""
import argparse
from contextlib import contextmanager
import json
from pathlib import Path
import re
import sqlite3
import threading
import time
import webbrowser

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, Response
import uvicorn

from fm31.office import install_office
from fm31.service import CACHE, ingest
from office_recovery import keep_copy
from review_sqlite import ReviewConflict, ReviewRepository, _object, _fixture_key, _id


ROOT = Path(__file__).resolve().parent
HOST = "127.0.0.1"

async def _json_body(request: Request):
    types = request.headers.getlist("content-type")
    if len(types) != 1 or types[0].split(";")[0].strip().lower() != "application/json":
        raise HTTPException(415, "Use application/json.")
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > 1_048_576:
            raise HTTPException(413, "Review body exceeds 1 MiB.")
        raw.extend(chunk)
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        raise HTTPException(400, "Expected UTF-8 JSON.") from None


def _json_object(raw, fields):
    try:
        data = json.loads(raw, object_pairs_hook=_object)
    except RecursionError:
        raise HTTPException(400, "Invalid request.") from None
    if not isinstance(data, dict) or data.keys() != fields:
        raise HTTPException(400, "Invalid request.")
    return data


def _same_fixture(row, fixture):
    return (row["opponent_id"] == fixture["team"] and row["date"] == fixture["date"]
            and row["venue"] == fixture["venue"] and row["competition"] == fixture["competition"])


def _played_target(config, fixture, match):
    # The calendar and result must independently identify the same played fixture.
    # The replay may have rotated out without invalidating the manager's finding.
    _fixture_key(fixture)
    if not _id(match):
        raise ValueError("Invalid match")
    rows = config["fixtures"]
    candidates = [row for row in rows if (row.get("fixture_id") == fixture["fid"]
                  if fixture["fid"] else _same_fixture(row, fixture))]
    if len(candidates) != 1 or sum(r.get("match") == match for r in rows) != 1:
        raise ReviewConflict("Fixture link is missing or ambiguous")
    target = candidates[0]
    results = [r for r in config["matches"] if r["match"] == match]
    if (len(results) != 1 or target.get("match") != match
            or any(not r["played"] or r.get("ambiguous") or not _same_fixture(r, fixture)
                   for r in (target, results[0]))
            or results[0].get("fixture_id") is not None
            and results[0]["fixture_id"] != target.get("fixture_id")):
        raise ReviewConflict("Result does not match the planned fixture")


def _summary(book):
    form = []
    for mid in book.matches:
        if mid not in book.totals:
            continue
        us, them = book.totals[mid]
        stats = [dict(shots=x["shots"], onTarget=x["onTarget"], xg=x["xG"]) for x in (us, them)]
        form.append(dict(match=mid, forGoals=us["goals"], againstGoals=them["goals"], stats=stats))
    club = book.config["identity"]["club"]
    rows = book.appearances.get(form[-1]["match"], []) if form else []
    ratings = [dict(name=r["player"], rating=float(r["rating"]), minutes=int(r["minutes"]),
                    goals=int(r["goals"]), assists=int(r["assists"]), starter=r["starter"] == "True")
               for r in rows if r["team"] == club and r.get("rating") and int(r["minutes"]) > 0]
    return ratings, form


def create_app(root=CACHE, static=ROOT / "office/dist"):
    root, static = Path(root), Path(static).resolve()
    book = ingest(root)
    scope = book.pin["scope"]
    generation = book.pin["snapshot"]
    db = root / "notebook.sqlite3"
    for path in (db, *(db.with_name(db.name + ext) for ext in ("-wal", "-shm", "-journal"))):
        if path.is_symlink() or (path.exists() and (not path.is_file() or path.stat().st_nlink != 1)):
            raise ValueError("Unexpected notebook link")
    notebook_lock = threading.RLock()
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, redirect_slashes=False)

    @app.middleware("http")
    async def loopback(request: Request, call_next):
        port = request.scope["server"][1]
        host = HOST if port == 80 else f"{HOST}:{port}"
        origins = request.headers.getlist("origin")
        if (request.headers.getlist("host") != [host]
                or (origins and origins != [f"http://{host}"])
                or (request.method not in ("GET", "HEAD") and not origins)
                or request.headers.get("sec-fetch-site") == "cross-site"):
            return JSONResponse({"detail": "Local Office access only."}, status_code=403)
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers.setdefault("Content-Security-Policy",
            "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
            "frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
        return response

    @app.exception_handler(sqlite3.Error)
    async def storage_error(request, exc):
        return JSONResponse({"detail": "Notebook unavailable. Try again."}, status_code=503)

    @app.exception_handler(ValueError)
    async def invalid_record(request, exc):
        if isinstance(exc, ReviewConflict):
            return JSONResponse({"detail": "Reopen the changed follow-up."}, status_code=409)
        return JSONResponse({"detail": "Invalid review data or career scope."}, status_code=400)

    def requested_career(request: Request):
        params = request.query_params
        if set(params) != {"scope"} or len(params.getlist("scope")) != 1:
            raise HTTPException(400, "Provide one career scope.")
        if params["scope"] != scope:
            raise HTTPException(404, "Career unavailable.")
        return book

    def requested_book(request: Request, active=Depends(requested_career)):
        if request.headers.getlist("x-office-generation") != [generation]:
            raise HTTPException(409, "The report changed. Reopen the Office.")
        return active

    install_office(app, db, notebook_lock, requested_book)

    @contextmanager
    def writer():
        with notebook_lock, ReviewRepository(db, scope) as repo:
            protect(repo, scope)
            yield book, repo
            protect(repo, scope)

    def protect(repo, scope, raw=None):
        try:
            keep_copy(db, scope, repo.export_json() if raw is None else raw)
            return True
        except (ValueError, OSError, RecursionError, sqlite3.Error):
            # A portable-copy failure must never appear as a failed SQLite commit.
            return False

    @app.get("/api/v1/office")
    def office(active=Depends(requested_career)):
        ratings, form = _summary(active)
        with notebook_lock, ReviewRepository(db, scope) as repo:
            raw = repo.export_json()
            reviews = json.loads(raw)
            copy_failed = bool(reviews["decisions"]) and not protect(repo, scope, raw)
        briefings = [{k: str(v) for k, v in row.items()} for row in active.scouts]
        return dict(config=active.config, reviews=reviews, backupWarning=copy_failed, briefings=briefings,
                    profile=dict(active.config["identity"], today=active.config["today"]),
                    ratings=ratings, form=form, refresh=dict(generation=generation),
                    analytics=True)

    @app.get("/api/v1/matches/{mid}")
    def match(mid: str, active=Depends(requested_book)):
        if re.fullmatch("[1-9][0-9]{0,15}", mid) and int(mid) in active.games:
            return active.games[int(mid)].game
        raise HTTPException(404, "Match evidence unavailable.")

    @app.get("/api/v1/export")
    def export(active=Depends(requested_career)):
        with notebook_lock, ReviewRepository(db, scope) as repo:
            raw = repo.export_json()
            version = json.loads(raw)["version"]
            return Response(raw, media_type="application/json", headers={
                "Content-Disposition": f'attachment; filename="fm-reviews-v{version}.json"'})

    @app.post("/api/v1/import")
    def import_reviews(active=Depends(requested_book), raw: str = Depends(_json_body)):
        with writer() as (_, repo):
            return repo.import_json(raw)

    @app.patch("/api/v1/followup")
    def edit(active=Depends(requested_book), raw: str = Depends(_json_body)):
        patch = _json_object(raw, {"parent", "fixture", "check", "expected_rev"})
        target = patch["fixture"]
        _fixture_key(target)
        with writer() as (snapshot, repo):
            # Either source can lock a played plan. Both must agree to attach a finding.
            if any(row["played"] and (_same_fixture(row, target) or
                   target["fid"] and row.get("fixture_id") == target["fid"])
                   for source in ("fixtures", "matches") for row in snapshot.config[source]):
                raise ReviewConflict("Played plans are read-only")
            return repo.update_check(**patch)

    @app.patch("/api/v1/finding")
    def finding(active=Depends(requested_book), raw: str = Depends(_json_body)):
        patch = _json_object(raw, {"parent", "fixture", "match", "text", "expected_rev"})
        with writer() as (snapshot, repo):
            _played_target(snapshot.config, patch["fixture"], patch["match"])
            return repo.save_finding(**patch)

    @app.get("/{name:path}")
    def frontend(name: str):
        name = name or "index.html"
        if name not in ("index.html", "app.js", "app.css", "badge.svg") and not re.fullmatch(
                r"favicon\.svg|assets/[a-zA-Z0-9_-]+\.(?:js|css|svg|png|webp|woff2?)", name):
            raise HTTPException(404)
        path = (static / name).resolve()
        if not path.is_relative_to(static) or not path.is_file():
            raise HTTPException(404)
        return FileResponse(path)

    return app


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=27218)
    parser.add_argument("--no-open", action="store_true")
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("Choose a port between 1 and 65535.")
    static = ROOT / "office/dist"
    if not (static / "index.html").is_file():
        parser.error("Build the Office frontend first.")
    try:
        app = create_app()
    except (OSError, ValueError, sqlite3.Error):
        parser.error("Check the .local directory and the analytics index.")
    server = uvicorn.Server(uvicorn.Config(app, host=HOST, port=args.port, access_log=False,
                                          proxy_headers=False))
    if not args.no_open:
        def open_when_ready():
            while not server.started and not server.should_exit:
                time.sleep(0.1)
            if server.started:
                webbrowser.open(f"http://{HOST}:{args.port}/")
        threading.Thread(target=open_when_ready, daemon=True).start()
    server.run()


if __name__ == "__main__":
    main()
