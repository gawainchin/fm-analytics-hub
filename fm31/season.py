"""Season comparisons over one verified Book. Never search other snapshots or the notebook."""
from collections import Counter, defaultdict
from datetime import date
from math import isclose, isfinite
from unicodedata import normalize

from .events import require

VIEWS = ("overview", "players", "tactics", "development")
RANKS = ("minutes", "goals", "assists", "shots", "rating", "xG", "npxG", "xG90")
COMMON = {"area", "view", "season", "from", "to", "offset"}
OPTIONS = {
    "overview": {"competition"},
    "players": {"competition", "sort", "minMinutes", "name", "player"},
    "tactics": {"competition", "group"},
    "development": {"name", "player"},
}
FILTERS = set.union(COMMON, *OPTIONS.values()) - {"area"}


def _year(day):
    d = date.fromisoformat(day)
    return d.year - (d.month < 7)


def _period(book, q):
    today = book.config["today"]
    year = q.get("season", _year(today))
    require(type(year) is int and 1 <= year <= min(9998, _year(today)), "Invalid season")
    start, end = f"{year:04}-07-01", min(today, f"{year+1:04}-06-30")
    first, last = q.get("from", start), q.get("to", end)
    try:
        require(all(isinstance(d, str) and len(d) == 10 and date.fromisoformat(d).isoformat() == d
                    for d in (first, last)) and start <= first <= last <= end)
    except ValueError:
        raise ValueError("Invalid season dates") from None
    return {"season": year, "from": first, "to": last}


def _fold(value):
    return "".join(c for c in normalize("NFD", value.casefold()) if not "\u0300" <= c <= "\u036f")


def _page(rows, q, size=10):
    start = q.get("offset", 0)
    require(type(start) is int and 0 <= start < max(len(rows), 1), "Invalid season page")
    return dict(total=len(rows), offset=start, rows=rows[start:start+size],
                next=start+size if start+size < len(rows) else None)


def _fraction(n, d):
    return round(n / d, 3) if d else None


def _match(book, m):
    """Keep result, expected goals and tactical evidence independently available."""
    mid = m["match"]
    result = {k: m[k] for k in ("match", "date", "opponent", "venue", "competition")}
    game = book.games[mid].game if mid in book.games else {}
    pair = book.totals.get(mid)
    score = [t["goals"] for t in pair] if pair else game.get("score")
    xg = [t.get("xG") for t in pair] if pair else None
    if score and not all(type(v) is int and v >= 0 for v in score):
        score = None
    if xg and not all(type(v) in (float, int) and isfinite(v) and 0 <= v <= t["shots"]
                      for v, t in zip(xg, pair)):
        xg = None
    plan = game.get("plan") or {}
    keys = (game.get("formation"), plan.get("mentality"), game.get("opposition"))
    opening = None
    if all(isinstance(k, str) and k.strip() and k.strip().casefold() not in ("unknown", "—", "?")
           for k in keys):
        opening = dict(formation=keys[0], mentality=keys[1], against=keys[2],
                       changes=len(plan["changes"]) if isinstance(plan.get("changes"), list) else None)
    return dict(result, score=score, xG=xg, opening=opening)


def _team(matches):
    scored = [m["score"] for m in matches if m["score"] is not None]
    chances = [m["xG"] for m in matches if m["xG"] is not None]
    n = len(chances)
    xg = [round(sum(v), 6) for v in zip(*chances)] if n else None
    return dict(games=len(scored), wins=sum(a>b for a,b in scored), draws=sum(a==b for a,b in scored),
                losses=sum(a<b for a,b in scored), goals=[sum(v) for v in zip(*scored)] if scored else None,
                xGGames=n, xG=xg, xGDPerGame=_fraction(xg[0]-xg[1], n) if n else None)


def _compare(matches, summary):
    # Equal windows, anchored at the last selected fixture, regardless of missing sheets.
    width = min(5, len(matches) // 2)
    if not width:
        return []
    return [dict(first=part[0]["date"], last=part[-1]["date"], played=width, **summary(part))
            for part in (matches[-2*width:-width], matches[-width:])]


def _player(row):
    """Check the assumptions used for rate and identity calculations, including zero-minute subs."""
    uid, pid = int(row["unique_id"]), int(row["player_id"])
    start, end, minutes = (int(row[k]) for k in ("entered_minute", "left_minute", "minutes"))
    starter = row["starter"] == "True"
    require(uid > 0 and pid > 0 and isinstance(row["player"], str) and row["player"].strip()
            and row["starter"] in ("True", "False") and (not starter or start == 0)
            and 0 <= start <= end <= 90 and minutes == end-start)
    goals, assists, shots, target = (int(row[k]) for k in ("goals", "assists", "shots", "on_target"))
    complete, attempted = int(row["passes_completed"]), int(row["passes_attempted"])
    xg, npxg, rating = (float(row[k]) for k in ("xg","npxg","rating"))
    require(0 <= goals <= target <= shots and 0 <= xg <= shots and 0 <= npxg <= xg+1e-5 and 0 < rating <= 10
            and 0 <= complete <= attempted and assists >= 0)
    return dict(player=uid, name=row["player"], starter=starter, minutes=minutes, goals=goals,
                assists=assists, shots=shots, onTarget=target, xG=xg, npxG=npxg, rating=rating,
                completed=complete, attempted=attempted)


def _sheet(book, match):
    """A partial team sheet cannot establish that a missing player did not feature."""
    mid = match["match"]
    team = book.config["identity"]["club"]
    totals = book.totals[mid][0]
    seen, ids, changes = {}, set(), Counter()
    for row in book.appearances[mid]:
        if row["team"] != team:
            continue
        p = _player(row)
        pid = int(row["player_id"])
        require(int(row["match_id"]) == mid and p["player"] not in seen and pid not in ids)
        if mid in book.games:
            entry = book.games[mid].rosters[0][pid]
            require((entry["name"], entry["on"], entry["off"]) ==
                    (p["name"], int(row["entered_minute"]), int(row["left_minute"])))
        changes[int(row["entered_minute"])] += 1
        changes[int(row["left_minute"])] -= 1
        seen[p["player"]] = p
        ids.add(pid)
    require(changes == Counter({0:11, 90:-11}) and sum(p["starter"] for p in seen.values()) == 11
            and sum(p["minutes"] for p in seen.values()) == 990
            and all(sum(p[k] for p in seen.values()) == totals[k] for k in ("goals","shots","onTarget"))
            and isclose(sum(p["xG"] for p in seen.values()), totals["xG"], abs_tol=0.00003))
    return seen


def _sheets(book, matches):
    sheets, names = {}, defaultdict(set)
    for m in matches:
        try:
            sheet = _sheet(book, m)
        except (TypeError, ValueError, KeyError, IndexError, OverflowError):
            continue
        sheets[m["match"]] = sheet
        for uid, p in sheet.items():
            names[uid].add(p["name"])
    conflicts = {uid for uid, labels in names.items() if len(labels) != 1}
    return sheets, conflicts


def _form(rows):
    minutes = sum(p["minutes"] for p in rows)
    xg = sum(p["xG"] for p in rows)
    complete, attempted = (sum(p[k] for p in rows) for k in ("completed", "attempted"))
    return dict(apps=len(rows), starts=sum(p["starter"] for p in rows), minutes=minutes,
                rating=_fraction(sum(p["rating"] for p in rows), len(rows)),
                goals=sum(p["goals"] for p in rows), assists=sum(p["assists"] for p in rows),
                shots=sum(p["shots"] for p in rows), onTarget=sum(p["onTarget"] for p in rows),
                xG=round(xg, 6) if rows else None,
                npxG=round(sum(p["npxG"] for p in rows), 6) if rows else None,
                xG90=_fraction(xg*90, minutes),
                completed=complete, attempted=attempted)


def _players(matches, sheets, conflicts, q):
    by_id = defaultdict(list)
    for sheet in sheets.values():
        for uid, p in sheet.items():
            if uid not in conflicts:
                by_id[uid].append(p)
    info = dict(players=len(by_id), appearances=sum(map(len, by_id.values())),
                minutes=sum(p["minutes"] for rows in by_id.values() for p in rows), conflicts=len(conflicts),
                limits="Stable IDs from team sheets. Ratings average appearances. xG per 90 uses recorded minutes. Short appearances can distort rates.")
    if "player" in q:
        uid = q["player"]
        require(not q.keys() & {"sort", "minMinutes", "name"}, "Unsupported filter")
        require(uid in by_id, "Unknown season player")
        rows = []
        for m in matches:
            sheet = sheets.get(m["match"])
            p = sheet.get(uid) if sheet else None
            r = {k:m[k] for k in ("match","opponent","date","venue","competition","score")}
            if p:
                r.update({k:v for k,v in p.items() if k not in ("name","player")})
            rows.append(dict(r, status="played" if p else "absent" if sheet else "unverified"))
        def segment(part):
            return dict(sheets=sum(r["status"] != "unverified" for r in part),
                        **_form([p for p in part if p["status"] == "played"]))
        return dict(info, player=uid, name=by_id[uid][0]["name"], form=_form(by_id[uid]),
                    comparison=_compare(rows, segment), **_page(rows[::-1], q))
    minimum, sort, needle = q.get("minMinutes", 0), q.get("sort", "minutes"), _fold(q.get("name",""))
    require(type(minimum) is int and 0 <= minimum <= 100000 and sort in RANKS, "Invalid season rank")
    rows = [dict(player=uid, name=entries[0]["name"], **_form(entries))
            for uid, entries in by_id.items() if needle in _fold(entries[0]["name"])]
    rows = [r for r in rows if r["minutes"] >= minimum]
    rows.sort(key=lambda r:(r[sort] is None, -(r[sort] or 0), -r["minutes"], _fold(r["name"]), r["player"]))
    return dict(info, sort=sort, minMinutes=minimum, **_page(rows,q))


def _tactics(matches, q):
    group = q.get("group","plan")
    require(group in ("plan","opposition"), "Invalid season grouping")
    included = [m for m in matches if m["opening"] and m["score"]]
    groups = defaultdict(list)
    for m in included:
        opening = m["opening"]
        key = (opening["formation"],opening["mentality"],opening["against"] if group=="opposition" else None)
        groups[key].append(m)
    rows = []
    for (formation, mentality, against), series in groups.items():
        rows.append(dict(formation=formation, mentality=mentality, against=against,
                         changed=sum(bool(m["opening"]["changes"]) for m in series),
                         **_team(series)))
    rows.sort(key=lambda r:(-r["games"],r["formation"],r["mentality"],r["against"] or ""))
    return dict(group=group, team=_team(included), recent=included[::-1][:5],
                limits="Full-match outcomes grouped by the opening plan. Opponents, substitutions and in-game changes can affect results. No causal attribution.",
                **_page(rows,q,6))


def season(book, q):
    view = q.get("view","overview")
    require(view in VIEWS, "Invalid season view")
    require(q.keys() <= COMMON | OPTIONS[view], "Unsupported filter")
    if "player" in q:
        require(type(q["player"]) is int and q["player"] > 0, "Unknown season player")
    if "name" in q:
        require(isinstance(q["name"],str) and q["name"].strip() and len(q["name"]) <= 80
                and "player" not in q, "Invalid season name")
    period = _period(book,q)
    if view == "development":
        from .development import development
        return dict(view=view, period=period, **development(book,period,q))
    comp = q.get("competition","competitive")
    played = [m for m in book.matches.values() if m.get("played") is True and not m.get("ambiguous")
              and m["date"] <= book.config["today"]]
    require(comp in ("competitive","all") or comp in {m["competition"] for m in played},
            "Invalid season competition")
    period["competition"] = comp
    matches = [_match(book,m) for m in played if period["from"] <= m["date"] <= period["to"]
               and (comp == "all" or (comp == "competitive" and m["competition"] != "Friendly")
                    or comp == m["competition"])]
    matches.sort(key=lambda m:(m["date"], m["match"]))
    sheets, conflicts = _sheets(book,matches)
    counts = dict(played=len(matches), results=sum(m["score"] is not None for m in matches),
                  xG=sum(m["xG"] is not None for m in matches), sheets=len(sheets),
                  plans=sum(bool(m["opening"] and m["score"]) for m in matches))
    if view == "players":
        data = _players(matches,sheets,conflicts,q)
        count = len(sheets)
    elif view == "tactics":
        data = _tactics(matches,q)
        count = counts["plans"]
    else:
        for m in matches:
            m["sheet"] = m["match"] in sheets
        data = dict(team=_team(matches), comparison=_compare(matches,_team),
                    limits="Played matches only. Results and xG use their own coverage. Comparisons use equal groups of up to five recent matches.",
                    **_page(matches[::-1],q))
        count = counts["results"]
    full = count == len(matches) and (not conflicts if view == "players" else data["team"]["xGGames"] == count)
    return dict(view=view, period=period, counts=counts,
                coverage="unavailable" if not count else "complete" if full else "partial", **data)
