"""Generate the static match report from fictional inputs only.

Run from the checkout with python -m scripts.build_site [--check].
Never consult the Office data directory, an existing cache, or a notebook.
"""
import argparse
import json
from pathlib import Path

from fm31.visual_data import prepare
from sample_career import build_book

TARGET = Path(__file__).resolve().parents[1] / "docs" / "match.js"
MATCH = 8104


def check(valid):
    if not valid:
        raise ValueError("The fictional match no longer agrees with its report.")


def point(coords):
    # Events use attack-relative percentages. Chart coordinates are thousandths.
    return [round(10 * coords[1]), round(10 * (100 - coords[0]))]


def series(positions):
    return [[round(1000 * x), round(1000 * y)] for x, y in positions]


def data():
    book = build_book()
    check(book.pin["scope"] == "demo:northbridge")
    game = book.games[MATCH]
    match = book.matches[MATCH]
    check(match["opponent"] == "Kingswell United" and match["venue"] == "A")
    change = book.query(book.pin, {"area": "exits", "matches": [MATCH], "split": "HT"})
    check([w["scoreUntil"] for w in change["windows"]] == [[0, 1], [2, 1]])
    players = []
    for pid in (109, 107, 111):
        panels = prepare(book, book.pin, {"kind": "player", "panels": [
            dict(match=MATCH, players=[pid], end="HT"),
            dict(match=MATCH, players=[pid], start="HT"),
        ]})["panels"]
        players.append(dict(name=panels[0]["players"][0], halves=[
            dict(positions=series(p["full"]), inBox=p["inside"],
                 receptions=series(p["received"]), shots=series(p["shots"]))
            for p in panels
        ]))
    check(all(len(h["positions"]) == 450 for p in players for h in p["halves"]))
    check([h["inBox"] for h in players[0]["halves"]] == [21, 138])
    trio = []
    for panel in prepare(book, book.pin, {"kind": "trio", "panels": [
        dict(match=MATCH, players=[109, 107, 111], end="HT"),
        dict(match=MATCH, players=[109, 107, 111], start="HT"),
    ]})["panels"]:
        check(panel["frontThree"] and panel["samples"] == len(panel["teams"]))
        trio.append(dict(points=[series(track) for track in zip(*panel["teams"])],
                         samples=panel["samples"], pairs=panel["pairs"]))
    check([x["samples"] for x in trio] == [50, 61])
    exits = []
    for period, window in enumerate(change["windows"], 1):
        rows = [e for e in game.events if e["side"] == 0 and e["p"] == period and e.get("attempt")]
        stats = window["us"]
        check(len(rows) == stats["attempts"] and sum(r["done"] for r in rows) == stats["completed"])
        exits.append(dict(passes=[[*point(r["a"]), *point(r["b"]), int(r["done"])] for r in rows],
                          completed=stats["completed"], threats=stats["exitThreats"]))
    goals = []
    for goal in game.goals:
        if goal["side"] != 0:
            continue
        actions = game.events[goal["i"] - 4:goal["i"] + 1]
        check(all(e["side"] == 0 and e["link"] for e in actions))
        check(all(e["done"] and e["b"] == n["a"] and e["to"] == n["actor"]
                  for e, n in zip(actions, actions[1:])))
        goals.append(dict(xg=goal["xg"], steps=[
            dict(at=point(e["a"]), name=e["n"], time=e["t"]) for e in actions]))
    check(len(goals) == 2)
    return dict(match=MATCH, players=players, trio=trio, exits=exits, goals=goals)


def source():
    body = json.dumps(data(), ensure_ascii=True, allow_nan=False, separators=(",", ":"))
    return "// Fictional match. Regenerate with python -m scripts.build_site.\nconst matchData = " + body + ";\n"


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--check", action="store_true", help="Fail on stale report data without writing.")
    if cli.parse_args().check:
        if TARGET.read_text(encoding="utf-8") != source():
            cli.error("Run python -m scripts.build_site to refresh the fictional report.")
    else:
        TARGET.write_text(source(), encoding="utf-8")
