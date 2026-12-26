"""Pin-bound, in-memory observations for the local pitch renderer.

All output coordinates are fractions of the full pitch, attacking upwards.
The interactive client and MCP receive the finished graphic, not the point arrays.
"""
from itertools import combinations
from math import dist
from statistics import median

from .events import delivery, point
from .spacing import aligned_positions


class VisualError(ValueError):
    """A fixed public correction. Never echo user values, paths or exception text."""


def _check(ok, hint):
    if not ok:
        raise VisualError(hint)


def _player(panel, window, side, pid, samples, normalize):
    # Event locations are already team-relative percentages. A reception means
    # an open-play pass. The creation report also includes crosses.
    rows = window.side(side)
    passes = [e["b"] for e in rows if delivery(e) and e["to"] == pid]
    attempts = [e["a"] for e in rows if e["k"] == "shot" and e["actor"] == pid]

    def markers(points):
        return [[xy[1]/100, 1-xy[0]/100] for xy in points if point(xy)]

    received, shots = markers(passes), markers(attempts)
    panel.update(
        full=[normalize(row[0]) for row in samples],
        inside=sum(abs(lateral) <= 20.16 and depth >= panel["h"]-16.5
                   for ((depth, lateral),) in samples),
        received=received, shots=shots, receptions=len(passes), shotCount=len(attempts),
        missingReceptions=len(passes)-len(received), missingShots=len(attempts)-len(shots),
    )
    if panel["missingReceptions"] or panel["missingShots"]:
        panel["coverage"] = "partial"


def _trio(panel, samples, normalize):
    # All shared positions count for distances. Only the density view is cropped.
    _check(any(depth >= 0 for row in samples for depth, _ in row),
           "No selected player reached the attacking half in these samples. Change the players or period.")
    pairs = []
    for a,b in combinations(range(3), 2):
        gaps = [dist(row[a], row[b]) for row in samples]
        pairs.append(dict(near=sum(gap <= 8 for gap in gaps), median=round(median(gaps), 1)))
    panel.update(teams=[[normalize(xy) for xy in row] for row in samples], pairs=pairs)


def _panel(book, kind, side, club, spec):
    _check(isinstance(spec, dict) and spec.keys() <= {"match", "players", "start", "end"},
           "Each panel accepts a match, players and optional start and end times.")
    mid, ids = spec.get("match"), spec.get("players")
    _check(type(mid) is int and mid in book.games and mid in (book.tracking or {}),
           "Choose a replay with tracking from the current report.")
    game, raw, match = book.games[mid], book.tracking[mid], book.matches[mid]
    count = 1 if kind == "player" else 3
    _check(isinstance(ids, list) and len(ids) == count
           and all(type(pid) is int and pid > 0 and pid in game.rosters[side] for pid in ids)
           and len(set(ids)) == count,
           "Select one player from this match and team." if count == 1 else
           "Select three different players from this match and team.")
    start, end = spec.get("start", "00:00"), spec.get("end", "FT")
    _check(all(isinstance(t, str) and 1 <= len(t) <= 8 for t in (start, end)),
           "Enter a match time, HT or FT.")
    try:
        window, = game.ranges(dict(area="spacing", start=start, end=end))
    except ValueError:
        raise VisualError("Choose times within the replay, with the start before the end. "
                          "Use MM:SS, HT, FT or 1@46:00 for first-half added time.") from None
    players = [game.rosters[side][pid] for pid in ids]
    minutes = window.exposure(players, include_added=True)
    _check(minutes is not None, "Playing time is unknown for a selected player. Choose another player.")
    _check(minutes, "The player was not on the pitch in this period. Change the player or period."
           if count == 1 else "These players have no shared playing time in this period.")
    alignment = aligned_positions(raw, window, players, side, "all" if count == 1 else "attack")
    _check(alignment is not None, "A selected player has no verified track. Choose another player.")
    samples = alignment.samples
    _check(samples, "No valid tracking samples in this period. Try a longer period."
           if count == 1 else "No attacking-half passes have shared tracking here. Try a longer period.")
    pitch = raw["pitch"]
    width, height = pitch["w"], pitch["h"]

    def normalize(position):
        depth, lateral = position
        return [0.5+lateral/(2*width), 0.5-depth/(2*height)]

    missing = alignment.expected - len(samples)
    opponent = match["opponent"]
    panel = dict(match=mid, name=opponent, date=match["date"], venue=match["venue"],
                 team=opponent if side else club, opponent=club if side else opponent,
                 players=[p["name"] for p in players], ids=list(ids), start=start, end=end,
                 w=width, h=height, minutes=minutes, sampleStepSeconds=raw["step"]/4,
                 samples=len(samples), expectedSamples=alignment.expected, missingSamples=missing,
                 repeatedSamples=len(samples)-len(alignment.unique),
                 coverage="partial" if missing else "observed")
    if count == 1:
        _player(panel, window, side, ids[0], samples, normalize)
    else:
        # The selector accepts arbitrary trios. Reserve the positional label for
        # an unambiguous match to the three attacking slots in the starting plan.
        roles = (game.game.get("plan") or {}).get("phases", []) if not side else []
        front = [r[0] for r in roles if len(r) >= 2 and r[1] in ("ST","AMC","AML","AMR")]
        panel["frontThree"] = (len(front)==3 and len(set(front))==3 and
            set(front)==set(panel["players"]) and
            all(sum(p["name"]==name for p in game.rosters[side].values())==1 for name in front))
        _trio(panel, samples, normalize)
    return panel


def prepare(book, pin, request):
    """Resolve each panel against its own replay roster and the same verified pin."""
    book.check(pin)
    _check(book.grant is None, "Use the verified match report without a notebook selection.")
    _check(isinstance(request, dict) and request.keys() <= {"kind", "side", "panels"}
           and request.get("kind") in ("player", "trio"),
           "Choose player or trio, a team side and the panels to compare.")
    kind, side, panels = request["kind"], request.get("side", 0), request.get("panels")
    _check(type(side) is int and side in (0,1), "Choose side 0 for our team or 1 for the opponent.")
    _check(isinstance(panels, list) and 1 <= len(panels) <= (2 if kind == "player" else 4),
           "Choose one or two player panels." if kind == "player" else "Choose one to four trio panels.")
    club = (book.config.get("identity") or {}).get("club") or "Our team"
    try:
        observations = [_panel(book, kind, side, club, spec) for spec in panels]
    except VisualError:
        raise
    except (KeyError, TypeError, ValueError, IndexError, ArithmeticError):
        raise VisualError("Cannot verify the tracking for this replay. Choose a different match.") from None
    return dict(book.pin, kind=kind, side=side, club=club, asOf=book.config["today"], panels=observations)
