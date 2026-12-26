"""Optional same-reader tracking. The public API returns aggregates, never this sidecar."""
from collections import Counter
from hashlib import sha256
import json

from review_sqlite import _id, _object


FILE = "tracking.json"
INVALID = (KeyError, TypeError, ValueError, IndexError, RecursionError, OverflowError)


def _check(ok):
    if not ok:
        raise ValueError("Unverified tracking")


def _fingerprint(match, game):
    # Includes the complete ordered events and the two managed-first rosters.
    data = json.dumps([match, game["score"], game["control"]], sort_keys=True,
                      allow_nan=False, separators=(",", ":"))
    return sha256(data.encode()).hexdigest()


def _validate(record, game, match):
    _check(set(record)=={"match_id","date","competition","managed_side","teams","step","pitch","tracks","controlHash"})
    mid, side, step = record["match_id"], record["managed_side"], record["step"]
    pitch, control = record["pitch"], game["control"]
    _check(_id(mid) and mid == match["match"] == game["id"] and not match.get("ambiguous")
           and match["played"] is True and record["date"] == match["date"] == game["date"]
           and record["competition"] == match["competition"]
           and game["team"] == match["opponent_id"] and game["opp"] == match["opponent"]
           and game["venue"] == match["venue"] and type(side) is int and side in (0,1)
           and game["venue"] in ("N", "A" if side else "H")
           and record["controlHash"] == _fingerprint(match,game))
    teams = record["teams"]
    _check(isinstance(teams,list) and len(teams)==2 and all(set(t)=={"team_id"} for t in teams)
           and teams[side]["team_id"]==7001 and teams[1-side]["team_id"]==game["team"]
           and game["team"]!=7001 and all(_id(t["team_id"]) for t in teams))
    _check(type(step) is int and 1 <= step <= 24 and 24 % step == 0
           and set(pitch)=={"home_positive","half","end","h","w"}
           and type(pitch["home_positive"]) is bool
           and all(type(pitch[k]) is int and pitch[k]==control[k] for k in ("half","end"))
           and 0 < pitch["half"] < pitch["end"] <= 144000
           and all(type(pitch[k]) in (int,float) and 0 < pitch[k] <= 100
                   and pitch[k]*2 == control[field] for k,field in (("h","length"),("w","width"))))
    roster = [{p["id"]:p for p in players} for players in control["rosters"]]
    _check(len(roster)==2 and all(len(ids)==len(players) for ids,players in zip(roster,control["rosters"])))
    seen = set()
    valid = Counter()
    _check(isinstance(record["tracks"],list))
    for row in record["tracks"]:
        _check(set(row)=={"side","id","start","points"})
        index, pid, start, points = row["side"], row["id"], row["start"], row["points"]
        _check(type(index) is int and index in (0,1) and _id(pid) and pid in roster[index^side]
               and (index,pid) not in seen and type(start) is int and start>=0 and not start%step
               and isinstance(points,(list,tuple)) and points and start+(len(points)-1)*step<=pitch["end"])
        seen.add((index,pid))
        player = roster[index^side][pid]
        on, off = player.get("on"), player.get("off")
        eligible = type(on) is int and type(off) is int and 0 <= on < off <= 90
        for i,pt in enumerate(points):
            if pt is None:
                continue
            _check(isinstance(pt,(list,tuple)) and len(pt)==2
                   and all(type(n) is int and abs(n)<=32768 for n in pt))
            # Keep gaps, zeroes and off-pitch positions in place to preserve native timing.
            tick = start + step*i
            if eligible and tick and any(pt) and abs(pt[0])<=pitch["w"]*100 and abs(pt[1])<=pitch["h"]*100:
                minute = (min(44,(tick-1)//240) if tick<=pitch["half"]
                          else min(89,45+(tick-pitch["half"]-1)//240))
                if on <= minute < off:
                    valid[index,tick]+=1
    # At least one same-side trio must be observable at the same instant.
    _check(max(valid.values(),default=0)>=3)
    return record


def capture(raw, game, match):
    """Take only the positions belonging to the very same decoded match as the timeline."""
    try:
        for i,team in enumerate(raw["teams"]):
            roster = game["control"]["rosters"][i ^ raw["managed_side"]]
            _check([p["player_id"] for p in team["players"]] == [p["id"] for p in roster])
        item = {k:raw[k] for k in ("match_id","date","managed_side","step","pitch","tracks")}
        item.update(teams=[dict(team_id=t["team_id"]) for t in raw["teams"]],
                    competition=match["competition"], controlHash=_fingerprint(match,game))
        return _validate(item,game,match)
    except INVALID:
        return None


def write(folder, scope, records):
    if records:
        data = dict(version=1,scope=scope,matches=sorted(records,key=lambda r:r["match_id"]))
        (folder/FILE).write_text(json.dumps(data,separators=(",",":"),allow_nan=False),encoding="utf-8")


def load(folder, config, games):
    """Reject stale records independently, including duplicated IDs within one file."""
    path = folder/FILE
    try:
        if path.is_symlink() or not path.is_file():
            return {}
        data = json.loads(path.read_text(encoding="utf-8"),object_pairs_hook=_object)
        _check(type(data["version"]) is int and data["version"]==1 and data["scope"]==config["scope"]
               and isinstance(data["matches"],list))
        matches = {m["match"]:m for m in config["matches"]}
        counts = Counter(r["match_id"] for r in data["matches"] if isinstance(r,dict) and _id(r.get("match_id")))
    except (OSError,*INVALID):
        return {}
    result = {}
    for row in data["matches"]:
        try:
            mid = row["match_id"]
            if counts[mid]==1:
                result[mid] = _validate(row,games[mid],matches[mid])
        except INVALID:
            continue
    return result
