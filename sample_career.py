"""An invented, reproducible career. No save, game installation or network is used.

The match script fixes the scores, exit counts and immediate threats. Team and
player statistics are calculated from the same actions. Ratings, distances,
attributes and locations are illustrative.
"""
from collections import Counter
from copy import deepcopy
from hashlib import sha256
import json
from random import Random

import control
from fm31.observations import ATTRIBUTES
from fm31.service import Book

SCOPE = "demo:northbridge"
CLUB = "Northbridge FC"
TEAM_ID = 7001
IDENTITY = dict(scope=SCOPE, club=CLUB, manager="Alex Mercer", timeline="Demo")
TODAY = "2030-08-25"
HALF, STEP = 45 * 60 * 4, 24  # Quarter-second clock, one position per six seconds.
LEAGUE = "Northern League"
MATCHES = [
    dict(match=8101, opponent="Eastmere Rovers", opponent_id=7101, date="2030-08-03",
         venue="H", competition=LEAGUE, played=True),
    dict(match=8102, opponent="Wrenford Athletic", opponent_id=7102, date="2030-08-10",
         venue="A", competition=LEAGUE, played=True),
    dict(match=8103, opponent="Alderwick Town", opponent_id=7103, date="2030-08-17",
         venue="H", competition="County Cup", played=True),
    dict(match=8104, opponent="Kingswell United", opponent_id=7104, date="2030-08-24",
         venue="A", competition=LEAGUE, played=True),
]
NEXT = dict(opponent="Harbourside FC", opponent_id=7105, date="2030-08-31",
            venue="H", competition=LEAGUE, played=False)

# Match IDs are local to each replay. Stable Northbridge IDs are 700101–700111.
NAMES = ["Theo March", "Arun Beck", "Rafe Arden", "Tomás Keel", "Leon Venn", "Ivo Serrin",
         "Ellis Quinn", "Owen Merrin", "Nico Vale", "Sami Noor", "Joel Arlen"]
SLOTS = ["GK", "DR", "DC", "DC", "DL", "DM", "AMR", "MC", "ST", "MC", "AML"]
_FIRST = ["Rui", "Isak", "Kian", "Noam", "Ari", "Dane", "Kaito", "Jay", "Max", "Florian", "Finn"]
_LAST = ["Cove", "Dray", "Renn", "Byrd", "Matos", "Reed", "Nolan", "Brooks", "Voss", "Ward", "Keene"]
# Each entry maps (half, team side, possession index) to the scorer's shirt number.
_GOALS = {
    8101: {(1, 0, 17): 7, (2, 1, 12): 10},
    8102: {(1, 1, 6): 9, (2, 1, 21): 7},
    8103: {(1, 0, 3): 9, (1, 1, 12): 9, (1, 0, 18): 11, (2, 0, 12): 9},
    8104: {(1, 1, 15): 10, (2, 0, 5): 9, (2, 0, 19): 9},
}
# For each half, specify failed exits out of 26 and the subset leading to quick threats.
_RISK = {8101: ((7, 3), (6, 2)), 8102: ((10, 5), (8, 5)),
         8103: ((5, 2), (4, 2)), 8104: ((10, 6), (3, 1))}
_OPPOSITION_RISK = {8101: ((6, 3), (4, 1)), 8102: ((4, 2), (3, 2)),
                    8103: ((9, 6), (7, 4)), 8104: ((6, 3), (8, 4))}
_SHOTS = {8101: ((5, 6), (4, 5)), 8102: ((3, 4), (6, 6)),
          8103: ((6, 7), (3, 4)), 8104: ((4, 7), (6, 3))}


def _rosters(mid):
    other = [f"{first} {_LAST[(i + mid - 8101) % 11]}" for i, first in enumerate(_FIRST)]
    return [[dict(id=100 * side + shirt, name=name, on=0, off=90)
             for shirt, name in enumerate(names, 1)] for side, names in enumerate((NAMES, other), 1)]


def _actions(mid, rosters):
    """Compose two halves from distinct open-play chains and immediate counterattacks."""
    rand = Random(mid)
    names = {p["id"]: p["name"] for side in rosters for p in side}
    rows = []

    def add(side, actor, receiver, a, b, kind="pass", linked=True, outcome="completed", xg=None):
        nonlocal second
        pid = 100 * (side + 1) + actor
        target = 100 * (side + 1) + receiver if receiver else None
        rows.append(dict(id=len(rows)+1, period=period, tick=second*4+1,
                         time=f"{second//60:02}:{second%60:02}", us=side == 0, actor=pid,
                         name=names[pid], to=target, receiver=names.get(target), kind=kind,
                         complete=target is not None, start=a, end=b, linked=linked, restart=None,
                         outcome=outcome, xg=xg))
        second += rand.randint(2, 3)

    def point(depth, width):
        return [depth + rand.randint(-3, 3), width + rand.randint(-6, 6)]

    def shoot(side, player, pos, goal=False):
        result = "Goal" if goal else rand.choice(["Saved", "Wide", "Blocked", "Saved"])
        # Higher chances reflect attempts closer to the centre of goal.
        quality = (pos[0] - 75) * 0.012 - abs(50 - pos[1]) * 0.004
        add(side, player, None, pos, None, "shot", outcome=result, xg=round(max(.03, quality), 3))

    for period in (1, 2):
        choices = {}
        for side in (0, 1):
            fails, risks = (_RISK if side == 0 else _OPPOSITION_RISK)[mid][period-1]
            goals = {i for p, s, i in _GOALS[mid] if (p, s) == (period, side)}
            open_slots = [i for i in range(26) if i not in goals]
            rand.shuffle(open_slots)
            # Shots always follow a completed exit. A failed exit can give the other side a shot.
            count = _SHOTS[mid][side][period-1]
            opportunities = goals | set(open_slots[fails:fails+count-len(goals)])
            choices[side] = (open_slots[:fails], open_slots[:risks], opportunities)
        for turn in range(52):
            side, index = turn % 2, turn // 2
            failed, risky, shots = choices[side]
            second = (period-1)*2700 + 5 + (turn*2700)//52 + rand.randint(0, 3)
            flank = rand.choice([0, 1])
            wide, inside = (19, 36) if flank else (81, 64)
            cb, fullback = (4, 5) if flank else (3, 2)
            wing, other = (11, 7) if flank else (7, 11)
            start, back, outlet = point(8, 50), point(19, inside), point(28, wide)
            add(side, 1, cb, start, back, linked=False)
            add(side, cb, fullback, back, outlet)
            exit_at = point(43, inside)
            if index in failed:
                add(side, fullback, None, outlet, exit_at, outcome="intercepted")
                high = index in risky
                recovery = [100-x for x in exit_at]
                carry = point(73 if high else 51, 53)
                add(1-side, 8, 10, recovery, carry, linked=False)
                if high and index == risky[0]:
                    box = point(85, 48)
                    add(1-side, 10, 9, carry, box)
                    shoot(1-side, 9, box)
                else:
                    add(1-side, 10, 6, carry, point(58 if high else 43, 45))
                continue

            add(side, fullback, 6, outlet, exit_at)
            if index not in shots and index % 6 == 1:
                add(side, 6, None, exit_at, point(52, wide), outcome="out_of_play")
                continue
            actor, pos = 6, exit_at
            route = [(8, 54, 43), (10, 64, 59)]
            if rand.random() < .55:
                route[1:1] = [(6, 47, 50), (8, 59, 38)]
            if mid == 8104 and side == 0 and period == 1 and index % 3:
                route.extend([(9, 65, 52), (8, 62, 45)])
            route.append((wing, 71, wide))
            goal = _GOALS[mid].get((period, side, index))
            # Vale plays off the shoulder in the final half. Quinn supplies both goals.
            close = side == 0 and mid == 8104 and period == 2
            if index % 4 == 0:
                route.extend([(9, 77, 50), (other, 81, 100-inside), (wing, 84, inside)])
            elif index % 3 == 0:
                route.extend([(9, 80 if close else 69, 47), (8, 71, 50)])
            elif close and wing == 11:
                route.append((7, 77, 60))
            if index not in shots and index % 4 == 0:
                # The attempted return pass from No. 9 gives the other side a recovery.
                route = route[:-2]
            for target, depth, width in route:
                dest = point(depth, width)
                add(side, actor, target, pos, dest)
                actor, pos = target, dest
            if index in shots:
                shooter = goal or rand.choice([9, 9, 10, other])
                provider = 7 if goal and close else (10 if shooter == actor else actor)
                if provider != actor:
                    dest = point(80, 62)
                    add(side, actor, provider, pos, dest)
                    actor, pos = provider, dest
                target = point(90 if goal or close else 86, 50)
                cross = abs(pos[1]-50) > 20 and not goal
                add(side, actor, shooter, pos, target, kind="cross" if cross else "pass")
                shoot(side, shooter, target, goal is not None)
            elif actor == 9:
                destination = point(77, 54)
                add(side, actor, None, pos, destination, outcome="intercepted")
                add(1-side, 4, 6, [100-x for x in destination], point(29, 53), linked=False)
            else:
                kind = "cross" if abs(pos[1]-50) > 20 else "pass"
                add(side, actor, None, pos, point(91, 51), kind=kind, outcome="out_of_play")
    return rows


def _statistics(match, rosters, events):
    """Derive shots, assists, passes and player minutes for both sides from one timeline."""
    mid = match["match"]
    teams = [CLUB, match["opponent"]]
    home, away = teams if match["venue"] == "H" else teams[::-1]
    totals, sheets = [], []
    assists, expected = Counter(), Counter()
    for previous, event in zip(events, events[1:]):
        if event["k"] == "shot" and event["link"]:
            expected[previous["actor"]] += event["xg"]
            if event["result"] == "Goal":
                assists[previous["actor"]] += 1
    for side, roster in enumerate(rosters):
        shots = [e for e in events if e["side"] == side and e["k"] == "shot"]
        totals.append(dict(goals=sum(e["result"] == "Goal" for e in shots), shots=len(shots),
                           onTarget=sum(e["result"] in ("Goal", "Saved") for e in shots),
                           xG=round(sum(e["xg"] for e in shots), 3)))
        conceded = [e for e in events if e["side"] != side and e["k"] == "shot"]
        for row in roster:
            pid = row["id"]
            uid = 700000 + pid if not side else match["opponent_id"]*100 + (pid-200)
            attempts = [e for e in shots if e["actor"] == pid]
            goals = sum(e["result"] == "Goal" for e in attempts)
            passes = [e for e in events if e["actor"] == pid and e["k"] != "shot"]
            xg = round(sum(e["xg"] for e in attempts), 3)
            keeper = pid % 100 == 1
            saves = sum(e["result"] == "Saved" for e in conceded) if keeper else 0
            rating = round(6.2 + (mid + pid) % 8 * .1 + goals * .9 + assists[pid] * .55 + saves * .1, 2)
            sheets.append(dict(match_id=mid, competition=match["competition"], home=home, away=away,
                               team=teams[side], player_id=pid, unique_id=uid, player=row["name"],
                               starter=True, minutes=90, entered_minute=0, left_minute=90,
                               rating=rating, player_of_match=False, goals=goals, assists=assists[pid],
                               shots=len(attempts), on_target=sum(e["result"] in ("Saved", "Goal")
                                                               for e in attempts),
                               xg=xg, npxg=xg, xa_inferred=round(expected[pid], 3),
                               passes_completed=sum(e["done"] for e in passes),
                               passes_attempted=len(passes), distance_km=4.6 if keeper else 9+(mid+pid)%23/10,
                               saves=saves, xg_faced=round(sum(e["xg"] for e in conceded), 3) if keeper else 0))
    max(sheets, key=lambda p: p["rating"])["player_of_match"] = True
    return totals, [{k: str(v) for k, v in row.items()} for row in sheets]


def _hash(data):
    raw = json.dumps(data, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return sha256(raw.encode()).hexdigest()


def _tracking(match, game):
    """Move both blocks with the play and anchor the ball carrier at each sampled touch.

    The visual engine needs home/away coordinates in centimetres. Players switch
    ends after 45 minutes. Attacking directions are then normalised by the engine.
    """
    mid, ctl = match["match"], game["control"]
    rand = Random(mid + 10000)
    managed = int(match["venue"] == "A")
    teams = [dict(team_id=TEAM_ID), dict(team_id=match["opponent_id"])]
    tracks = [dict(side=side ^ managed, id=p["id"], start=STEP, points=[])
              for side, roster in enumerate(ctl["rosters"]) for p in roster]
    # Attack-relative pitch percentages in shirt order, goalkeeper through left wing.
    shape = [(7, 50), (34, 81), (26, 62), (26, 38), (34, 19), (44, 48),
             (66, 77), (53, 40), (71, 50), (57, 62), (66, 23)]
    rows, index = ctl["events"], 0
    for tick in range(STEP, ctl["end"]+1, STEP):
        while index+1 < len(rows) and rows[index+1]["tick"] <= tick:
            index += 1
        event = rows[index]
        ball = event["b"] if event["done"] else event["a"]
        for n, track in enumerate(tracks):
            side, shirt = divmod(n, 11)
            attacking = event["side"] == side
            x, y = ball if attacking else (100-ball[0], 100-ball[1])
            depth, width = shape[shirt]
            high = mid == 8104 and tick > HALF and side == 0
            if high and shirt in (6, 8, 10):
                width = 50 + (width - 50) * .45
                depth += 10 if shirt == 8 else 6
            if shirt:
                depth += (x-50)*.44 - (0 if attacking else 8) + rand.uniform(-5, 5)
                width += (y-50)*.42 + rand.uniform(-6, 6)
            else:
                depth += (x-50)*.08 + rand.uniform(-1, 1)
                width += (y-50)*.14
            if tick-event["tick"] <= STEP and track["id"] in (event["actor"], event["to"]):
                depth, width = event["a"] if track["id"] == event["actor"] else ball
            sign = 1 if (tick <= HALF) == (track["side"] == 0) else -1
            lateral = round((max(1, min(99, width))-50)*68)
            longitudinal = round((max(1, min(99, depth))-50)*105)
            track["points"].append([sign*lateral, sign*longitudinal] if lateral or longitudinal else [0, 1])
    return dict(match_id=mid, date=match["date"], competition=match["competition"],
                managed_side=managed, teams=teams[::-1] if managed else teams, step=STEP,
                pitch=dict(home_positive=True, half=HALF, end=2*HALF, h=52.5, w=34),
                tracks=tracks, controlHash=_hash([match, game["score"], ctl]))


def _replay(match):
    mid = match["match"]
    rosters = _rosters(mid)
    events = control.prepare(_actions(mid, rosters))
    totals, sheets = _statistics(match, rosters, events)
    ctl = dict(half=HALF, end=HALF*2, width=68, length=105, rosters=rosters,
               events=events, windows=control.slices(events, dict(half=HALF, end=HALF*2)), subs=[])
    stats = [dict(shots=t["shots"], onTarget=t["onTarget"], xg=t["xG"]) for t in totals]
    phases = [[name, slot, {"AMR": "MR", "AML": "ML"}.get(slot, slot)]
              for name, slot in zip(NAMES, SLOTS)]
    changes = [dict(tick=HALF+1, diff=["Shorter passing", "Move the wide forwards inside"])] if mid == 8104 else []
    game = dict(id=mid, date=match["date"], opp=match["opponent"], team=match["opponent_id"],
                venue=match["venue"], score=[t["goals"] for t in totals], stats=stats, control=ctl,
                formation="4-1-4-1" if mid <= 8102 else "4-3-3",
                opposition="4-4-2" if mid % 2 else "4-2-3-1",
                plan=dict(mentality="Balanced" if mid <= 8102 else "Positive", phases=phases,
                          changes=changes))
    return game, totals, sheets, _tracking(match, game)


def _squad():
    """Two full readings for eleven starters and three reserves, plus separate scout candidates."""
    rand = Random(7001)
    names = NAMES + ["Dario Wells", "Ash Rowan", "Jules Marin"]
    positions = [["GK"], ["DR"], ["DC", "DR"], ["DC"], ["DL"], ["DM", "MC"], ["AMR", "MR"],
                 ["MC"], ["STC"], ["MC", "AMC"], ["AML", "ML"], ["DL", "DC"], ["MC", "DM"], ["STC"]]
    players = []
    for number, (name, slots) in enumerate(zip(names, positions), 1):
        attrs = {k: rand.randint(7, 16) for k in sorted(ATTRIBUTES)}
        players.append(dict(id=700100+number, name=name, age=19+number % 10, positions=slots,
                            attributes=attrs, wage=(10+number)*1000, kind="incumbent",
                            available=True, fit=True, eligible=True, loaned=False))
    players[8]["attributes"].update(finishing=16, first_touch=15, pace=16, off_the_ball=16)
    readings = [dict(id=p["id"], name=p["name"], attributes=p["attributes"].copy()) for p in players]
    early = deepcopy(readings)
    early[8]["attributes"].update(finishing=15, first_touch=14)
    for shirt, field, delta in ((7, "crossing", 1), (5, "stamina", -1), (11, "passing", 1)):
        early[shirt-1]["attributes"][field] -= delta
    for uid, name, kind, cost in [(790001, "Luca Winters", "buy", dict(fee=[1400000, 1650000])),
                                  (790002, "Remy Park", "loan", dict(loanFee=[25000, 35000], weeks=24, share=.5))]:
        attrs = {k: rand.randint(9, 17) for k in sorted(ATTRIBUTES)}
        players.append(dict(id=uid, name=name, age=22, positions=["STC"], attributes=attrs,
                            kind=kind, available=True, wage=23000, **cost))
    return players, [dict(date="2030-08-01", players=early), dict(date=TODAY, players=readings)]


def build_book():
    """Return a fresh Book. The pin covers all generated evidence, including the tracking data."""
    config = dict(scope=SCOPE, identity=IDENTITY.copy(), today=TODAY, matches=deepcopy(MATCHES),
                  fixtures=deepcopy(MATCHES + [NEXT]))
    games, totals, appearances, tracking = {}, {}, {}, {}
    for match in config["matches"]:
        mid = match["match"]
        games[mid], totals[mid], appearances[mid], tracking[mid] = _replay(match)
    players, observations = _squad()
    scouts = [dict(date=NEXT["date"], opponent=NEXT["opponent"], competition=NEXT["competition"],
                   venue=NEXT["venue"], observed_starts="4-2-3-1 twice, 4-4-2 once",
                   detailed_matches=3, goals_for=5, goals_against=4, shots_for=37, shots_against=30,
                   xg_for=4.2, xg_against=3.9)]
    version = _hash([config, games, totals, appearances, tracking, players, observations, scouts])
    book = Book(config, games, version, "Fictional Northbridge demo", totals, scouts, tracking=tracking)
    book.appearances = appearances
    book.squad = dict(book.pin, date=TODAY, players=players)
    book.observations = observations
    return book
