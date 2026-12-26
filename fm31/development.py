"""Compare visible 1–20 values at two observed dates within the selected report."""
from collections import defaultdict

from .events import require
from .observations import ATTRIBUTES
from .season import _fold, _page


def _readings(book, period):
    days = {}
    # The older Office roster is a separate, pinned source. Never reuse a club
    # record for another career, a later date, or a different branch of a save.
    roster = book.squad
    if roster and all(roster.get(k) == v for k,v in book.pin.items()):
        days[roster["date"]] = roster["players"]
    # One observation per in-game date. Prefer a verified reading from this lineage.
    days.update((obs["date"], obs["players"]) for obs in book.observations)
    seen = defaultdict(set)
    result = {}
    for day, rows in sorted(days.items()):
        if not period["from"] <= day <= period["to"]:
            continue
        players = {}
        for p in rows:
            uid = p["id"]
            if uid in players:
                seen[uid].add(None)
            values = {k:v for k,v in p.get("attributes",{}).items()
                      if k in ATTRIBUTES and type(v) is int and 1 <= v <= 20}
            if type(uid) is int and uid > 0 and values and p.get("name"):
                players[uid] = (p["name"], values)
                seen[uid].add(p["name"])
        if players:
            result[day] = players
    conflicts = {uid for uid,names in seen.items() if len(names) != 1}
    return result, conflicts


def _row(uid, first, last):
    old = first.get(uid)
    new = last.get(uid)
    common = sorted(old[1].keys() & new[1].keys()) if old and new else []
    cells = [[k,old[1][k],new[1][k]] for k in common] if common else [
        [k,old[1].get(k) if old else None,new[1].get(k) if new else None]
        for k in sorted((old[1].keys() if old else set()) | (new[1].keys() if new else set()))]
    changes = [c for c in cells if c[1] and c[2] and c[1] != c[2]]
    up = sum(a < b for _,a,b in changes)
    return (dict(player=uid, name=(new or old)[0], compared=len(common),
                 up=up, down=len(changes)-up, examples=changes[:2],
                 status="paired" if common else "first only" if not new else "latest only" if not old else "unpaired"),
            sorted(cells,key=lambda c:(c[1]==c[2], c[0])))


def development(book, period, q):
    dates, conflicts = _readings(book, period)
    first, last = (next(iter(dates), None), next(reversed(dates), None))
    older = dates.get(first, {}) if len(dates)>1 else {}
    latest = dates.get(last, {})
    people = (older.keys() | latest.keys()) - conflicts
    all_rows = [_row(i,older,latest)[0] for i in people]
    paired = sum(bool(r["compared"]) for r in all_rows)
    meta = dict(coverage=("complete" if paired == len(people) and not conflicts else "partial")
                if paired else "baseline" if len(dates)==1 else "unavailable",
                observations=len(dates), first=first, last=last, compared=paired, players=len(people),
                changed=sum(bool(r["examples"]) for r in all_rows), conflicts=len(conflicts),
                up=sum(r["up"] for r in all_rows), down=sum(r["down"] for r in all_rows),
                limits="First and last visible save readings, including loans. Two dates and the same ID and name are required. Changes do not establish training effects or availability.")
    if "player" in q:
        uid = q["player"]
        require(uid in people, "Unknown season player")
        require("offset" not in q, "Unsupported filter")
        player, values = _row(uid,older,latest)
        return dict(meta, detail=player, attributes=values)
    needle = _fold(q.get("name",""))
    rows = [r for r in all_rows if needle in _fold(r["name"])]
    rows.sort(key=lambda r:(not r["compared"],-r["up"]-r["down"],-r["up"],_fold(r["name"]),r["player"]))
    return dict(meta, **_page(rows,q))
