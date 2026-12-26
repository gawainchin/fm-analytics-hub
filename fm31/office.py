"""Office-only analytics for the locked active generation. No MCP notebook grant."""
import json
import re

from fastapi import Depends, HTTPException, Request

from review_sqlite import ReviewRepository, _object
from .adapters import execute, http_problem, problem, STALE_PIN, SOURCE_ERROR
from .decisions import with_notes
from .events import require


INVALID = (ValueError, KeyError, OSError, TypeError, IndexError, RecursionError, OverflowError)


async def _body(request: Request):
    types = request.headers.getlist("content-type")
    if len(types) != 1 or types[0].split(";")[0].strip().lower() != "application/json":
        raise HTTPException(415, "Use application/json.")
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > 3072:
            raise HTTPException(413, "Narrow the analytics request.")
        raw.extend(chunk)
    try:
        args = json.loads(raw.decode("utf-8"), object_pairs_hook=_object)
    except (RecursionError, ValueError):
        raise HTTPException(400, "Invalid analytics JSON.") from None
    if not isinstance(args, dict):
        raise HTTPException(400, "An analytics request must be an object.")
    return args


def _memory(book, args, db, notebook_lock):
    # Validate the full query and pin before opening the active notebook. A grant is
    # an in-memory view for this response only. The shared cached Book stays ungranted.
    query = dict(args["request"])
    allowed = query.pop("decisionIds")
    if (query.get("area") != "memory" or query.get("notes") is not True
            or not isinstance(allowed, list) or not 1 <= len(allowed) <= 20
            or not all(isinstance(k, str) and re.fullmatch("[A-Za-z0-9-]{1,64}", k) for k in allowed)
            or len(set(allowed)) != len(allowed)):
        raise HTTPException(400, "Choose the specific reviews to include for this query.")
    book.query(args["pin"], query)
    with notebook_lock, ReviewRepository(db, book.pin["scope"]) as repo:
        view = with_notes(book, args["pin"], repo.export_json(), allowed)
    require(all(row["match"] in query["matches"] for row in view.grant[1]))
    return view, dict(pin=args["pin"], request=query)


def install_office(app, db, notebook_lock, requested_book):
    """Bind the immutable career selected at startup. A client cannot change it."""
    @app.post("/api/v1/analytics/{op}")
    def analytics(op: str, args=Depends(_body), book=Depends(requested_book)):
        if op not in ("catalog", "query", "evidence", "visual"):
            raise HTTPException(404, "Unknown analytics operation.")
        fields = {"catalog": set(), "query": {"pin", "request"}, "evidence": {"pin", "reference"},
                  "visual": {"pin", "request"}}
        if args.keys() != fields[op] or not all(isinstance(value, dict) for value in args.values()):
            raise HTTPException(400, "Invalid analytics operation or arguments.")
        if op != "catalog" and args["pin"] != book.pin:
            return http_problem(problem("stale_pin", STALE_PIN))
        try:
            if op == "visual":
                from .visual import visual
                result = visual(**args, load=lambda: book)
            else:
                if op == "query" and "decisionIds" in args["request"]:
                    book, args = _memory(book, args, db, notebook_lock)
                result = execute(op, args, lambda: book)
        except INVALID:
            return http_problem(problem("unavailable_source", SOURCE_ERROR))
        return http_problem(result) if "error" in result else result
