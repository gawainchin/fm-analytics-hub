"""Queries use half-open ranges of native quarter-second ticks, including added time."""
from collections import Counter
from itertools import combinations
import re

import control
import offline


def require(ok, reason="Invalid or ambiguous selection"):
    if not ok:
        raise ValueError(reason)


def point(p):
    return isinstance(p, list) and len(p) == 2 and all(type(x) in (int, float) and 0 <= x <= 100 for x in p)


def link(a, b):
    return bool(a and b and b["link"] and a["done"] and not b.get("restart")
                and a["p"] == b["p"] and a["side"] == b["side"] and a["to"] == b["actor"])


def delivery(e):
    return e["k"] == "pass" and e["done"] and not e.get("restart")


def state(score):
    return "level" if score[0] == score[1] else "ahead" if score[0] > score[1] else "behind"


def rate(n, d):
    return round(n / d, 4) if d else None


def xg(shots):
    return round(sum(e["xg"] for e in shots), 6) if all(
        type(e.get("xg")) in (int, float) and 0 <= e["xg"] <= 1 for e in shots) else None


class Timeline:
    def __init__(self, game):
        self.game = game
        c = game["control"]
        self.half, self.end = c["half"], c["end"]
        require(0 < self.half < self.end)
        self.rosters = [{p["id"]: p for p in side} for side in c["rosters"]]
        require(len(self.rosters) == 2 and all(len(a) == len(b) and a for a,b in zip(self.rosters,c["rosters"])))
        self.events, self.by_id, self.goals = [], {}, []
        score = [0,0]
        prev = None
        actions = []
        for i, raw in enumerate(c["events"]):
            e = dict(raw, i=i, score=score.copy())
            require(type(e["id"]) is int and e["id"] >= 0 and e["side"] in (0,1)
                    and type(e["tick"]) is int and 0 < e["tick"] <= self.end
                    and e["p"] == 1 + (e["tick"] > self.half)
                    and (not prev or prev["id"] < e["id"] and prev["tick"] <= e["tick"])
                    and e["k"] in ("pass","cross","shot") and type(e["done"]) is bool
                    and type(e["link"]) is bool and (not e["link"] or link(prev,e)), "Invalid event order or link")
            seconds = (e["tick"]-1-(e["p"]-1)*self.half)//4+(e["p"]-1)*2700
            require(e["t"] == f"{seconds//60:02}:{seconds%60:02}" and
                    (not e["done"] if e["k"]=="shot" else (e["result"]=="completed")==e["done"]),
                    "Clock or outcome mismatch")
            team = self.rosters[e["side"]]
            require(e["actor"] in team and (not e["done"] or e["to"] in team and e["actor"] != e["to"]))
            e["n"] = team[e["actor"]]["name"]
            e["r"] = team[e["to"]]["name"] if e["done"] else None
            if e["k"] == "shot" and e["result"] == "Goal":
                score[e["side"]] += 1
                self.goals.append(e)
            self.events.append(e)
            self.by_id[e["id"]] = e
            prev = e
            actions.append(dict(id=e["id"],time=e["t"],period=e["p"],tick=e["tick"],us=e["side"]==0,
                actor=e["actor"],to=e["to"],name=e["n"],receiver=e["r"],kind=e["k"],start=e["a"],
                end=e["b"],complete=e["done"],linked=e["link"],outcome=e["result"],
                restart=e.get("restart"),xg=e.get("xg")))
        require(score == game["score"] and {e["p"] for e in self.events} == {1,2}, "Score or period mismatch")
        # Rebuild Office classifications once. Never accept a changed headline or broken continuation.
        for e, derived in zip(self.events, control.prepare(actions)):
            require(all(e.get(k) == derived.get(k) for k in ("own","attempt","follow","loss","danger","cost")),
                    "Inconsistent build-up evidence")
        for e in self.events:
            if e.get("loss") and not e.get("danger"):
                response=self.events[e["i"]+1:e["i"]+1+e["loss"]]
                if any(not point(r["a"]) or r["done"] and not point(r["b"]) for r in response):
                    e["unknownThreat"]=True
        for p in (1,2):
            windows = [w for w in c["windows"] if w["kind"] == "half" and w["period"] == p]
            require(len(windows) == 1)
            w = windows[0]
            rows = [e for e in self.events if e["p"] == p]
            require((w["i"], w["j"]) == (rows[0]["i"],rows[-1]["i"]+1))
            for side in (0,1):
                expected = control.side([e for e in rows if e["side"] == side])
                require(all(w["sides"][side][k] == expected[k] for k in expected), "Stale period totals")

    def clock(self, value):
        if value in ("HT","FT"):
            return (self.half if value == "HT" else self.end) + 1
        m = re.fullmatch(r"(?:(1|2)@)?([0-9]{1,3}):([0-5][0-9])", value)
        require(m, "Use HT, FT or [period@]MM:SS")
        period, minute, second = m.groups()
        sec = int(minute)*60 + int(second)
        p = int(period) if period else 1 + (sec >= 2700)
        tick = 1 + sec*4 if p == 1 else self.half+1+(sec-2700)*4
        require((1 <= tick <= self.half+1) if p == 1 else (self.half < tick <= self.end+1),
                "Clock outside selected period")
        return tick

    def spans(self, lo, hi, mode):
        start, score = 1, [0,0]
        for goal in self.goals + [None]:
            end = goal["tick"]+1 if goal else self.end+1
            if mode in ("all",state(score)) and max(start,lo) < min(hi,end):
                yield max(start,lo), min(hi,end)
            if goal:
                score[goal["side"]] += 1
                start = end

    def ranges(self, q):
        start, end = self.clock(q.get("start","00:00")), self.clock(q.get("end","FT"))
        require(start < end, "Empty or reversed window")
        limits = [start,end]
        if "split" in q:
            reason = "Split must be inside the selected time range"
            try:
                cut = self.clock(q["split"])
            except ValueError:
                raise ValueError(reason) from None
            require(start < cut < end, reason)
            limits.insert(1, cut)
        elif q["area"] in ("change","exits") and start < self.half+1 < end:
            limits.insert(1, self.half+1)
        mode = q.get("state","all")
        for lo,hi in zip(limits,limits[1:]):
            rows = [e for e in self.events if lo <= e["tick"] < hi and mode in ("all",state(e["score"]))]
            yield Window(self, lo, hi, rows, list(self.spans(lo,hi,mode)))

    def path(self, e):
        i = j = e["i"]
        while i and link(self.events[i-1],self.events[i]):
            i -= 1
        if e.get("loss"):
            j += e["loss"]
        else:
            while j+1 < len(self.events) and link(self.events[j], self.events[j+1]):
                j += 1
        return self.events[i:j+1]


class Window:
    def __init__(self, timeline, lo, hi, rows, spans):
        self.t, self.lo, self.hi, self.rows, self.spans = timeline,lo,hi,rows,spans
        self.minutes = round(sum(b-a for a,b in spans)/240, 3)
        h = timeline.half
        self.added = round(sum(max(0,min(b,y)-max(a,x)) for a,b in spans
                                for x,y in [(10801,h+1),(h+10801,timeline.end+1)])/240,3)
        self.refs = []
        self.score=[sum(e["side"]==s and e["tick"]<lo for e in timeline.goals) for s in (0,1)]
        self.until=[sum(e["side"]==s and e["tick"]<hi for e in timeline.goals) for s in (0,1)]

    def side(self, n):
        return [e for e in self.rows if e["side"] == n]

    def exposure(self, players, *, include_added=False):
        if not all(type(p.get(k)) is int for p in players for k in ("on","off")):
            return None
        if any(not 0 <= p["on"] <= p["off"] <= 90 for p in players):
            return None
        on, off = max(p["on"] for p in players), min(p["off"] for p in players)
        if include_added:
            # A departure at 45 or 90 covers stoppage time in the preceding period.
            def boundary(minute):
                return self.t.clock("FT" if minute == 90 else f"{minute}:00")
            lo, hi = boundary(on), boundary(off)
            return round(sum(max(0,min(b,hi)-max(a,lo)) for a,b in self.spans)/240,3)
        # Office convention: regulation minutes for rates, period owns added-time events.
        return round(sum(max(0,min(b,y+min(off-base,45)*240)-max(a,y+max(on-base,0)*240))
                         for a,b in self.spans for y,base in [(1,0),(self.t.half+1,45)])/240,3)

    def present(self, e, players):
        minute = (min(44,(e["tick"]-1)//240) if e["p"] == 1 else
                  min(89,45+(e["tick"]-self.t.half-1)//240))
        return all(p["on"] <= minute < p["off"] for p in players)


def exits(rows):
    own = [e for e in rows if e.get("own")]
    attempts = [e for e in own if e.get("attempt")]
    lost = [e for e in rows if e.get("loss")]
    failed = [e for e in attempts if not e["done"]]
    turnover = [e for e in failed if e.get("loss")]
    missing = sum(not point(e["a"]) or (e.get("own") and e["b"] is None)
                  or bool(e.get("attempt") and e["done"] and not point(e["b"]))
                  for e in rows if e["k"]=="pass" and not e.get("restart"))
    follow = Counter(e["follow"] for e in attempts if e["done"])
    uncertain=any(e.get("unknownThreat") for e in lost)
    return dict(ownPasses=len(own), ownComplete=sum(e["done"] for e in own),
                attempts=len(attempts), completed=len(attempts)-len(failed),
                next={k:follow[k] for k in ("kept","incomplete","shot","unknown")},
                failed=len(failed), exitLosses=len(turnover), exitThreats=None if uncertain else sum(bool(e.get("danger")) for e in turnover),
                allLosses=len(lost), allThreats=None if uncertain else sum(bool(e.get("danger")) for e in lost),
                missingLocations=missing)


def summary(rows):
    shots = [e for e in rows if e["k"]=="shot"]
    return dict(shots=len(shots), xG=xg(shots), **exits(rows))


def change(w, q, sides=None):
    if sides is None:
        sides = [summary(w.side(s)) for s in (0,1)]
    if q["area"]=="change":
        for i,team in enumerate(sides):
            rows=w.side(i)
            team.update(openCrosses=sum(e["k"]=="cross" and not e.get("restart") for e in rows),
                        boxEntries=sum(e["done"] and not e.get("restart") and point(e["a"]) and point(e["b"])
                            and not offline.in_box(e["a"]) and offline.in_box(e["b"]) for e in rows),
                        addedTimeShots=sum(e["k"]=="shot" and e["tick"]>10800+(e["p"]-1)*w.t.half for e in rows))
    failed = [e for e in w.rows if e.get("attempt") and e.get("loss") and e["side"] == q.get("side",0)]
    shots=[e for e in w.rows if e["k"]=="shot"]
    w.refs = (failed or shots) if q["area"]=="exits" else (sorted(shots,key=lambda e:e.get("xg") or 0,reverse=True) or failed)
    return dict(us=sides[0], opponent=sides[1])


def received(w, ids, side):
    require(len(ids) == len(set(ids)) and all(i in w.t.rosters[side] for i in ids), "Player not on selected side")
    return [w.t.rosters[side][i] for i in ids]


def creation(w, q):
    side = q.get("side",0)
    focus = q.get("players",[])
    received(w,focus,side)
    rows = w.side(side)
    shots = [e for e in rows if e["k"]=="shot"]
    passes = [e for e in rows if e["k"]!="shot" and not e.get("restart")]
    good = [e for e in passes if e["done"]]
    crosses = [e for e in passes if e["k"]=="cross"]
    entries = [e for e in good if point(e["a"]) and point(e["b"])
               and not offline.in_box(e["a"]) and offline.in_box(e["b"])]
    outlets = Counter(e["to"] for e in good)
    shots_by_player, linked, from_cross = {}, set(), set()
    chosen = {e["id"] for e in good}
    for shot in shots:
        seq = [e for e in w.t.path(shot) if e["id"] in chosen]
        if seq:
            linked.add(shot["id"])
        if any(e["k"]=="cross" for e in seq):
            from_cross.add(shot["id"])
        for pid in {e["to"] for e in seq}:
            shots_by_player.setdefault(pid,[]).append(shot)
    recipients = []
    for pid in focus or [i for i,_ in Counter(e["to"] for e in entries).most_common(3)]:
        player = w.t.rosters[side][pid]
        minutes = w.exposure([player], include_added=True)
        if not minutes:
            if minutes is None:
                reason = "Playing time unknown"
            elif outlets[pid]:
                reason = "Recorded deliveries conflict with estimated playing time"
            else:
                reason = "Not on the pitch in this window"
            recipients.append(dict(id=pid,name=player["name"],minutes=minutes,unavailable=reason,
                received=None,crosses=None,boxEntries=None,linkedShots=None,linkedXG=None))
            continue
        created = shots_by_player.get(pid,[])
        recipients.append(dict(id=pid,name=player["name"],minutes=minutes,received=outlets[pid],
            crosses=sum(e["to"]==pid and e["done"] for e in crosses),boxEntries=sum(e["to"]==pid for e in entries),
            linkedShots=len(created),linkedXG=xg(created)))
    w.refs = sorted(shots,key=lambda e:(e["id"] in from_cross,e["id"] in linked,e.get("xg") or 0),reverse=True) or entries
    return dict(shots=len(shots),xG=xg(shots),boxEntries=len(entries),openCrosses=len(crosses),
                completedCrosses=sum(e["done"] for e in crosses),crossType="unavailable",
                linkedShots=len(linked),crossChainShots=len(from_cross),recipients=recipients,
                missingLocations=sum(not point(e["a"]) or not point(e["b"]) for e in good))


def combinations_report(w,q):
    side,ids = q.get("side",0), q["players"]
    ps = received(w,ids,side)
    require(len(ps) in (2,3))
    shared = w.exposure(ps)
    passes = [e for e in w.side(side) if delivery(e)]
    stats, edges = [], []
    for p in ps:
        mins = w.exposure([p])
        rs = [e for e in passes if e["to"]==p["id"]]
        n = sum(w.present(e,[p]) for e in rs) if mins else None
        stats.append(dict(id=p["id"],name=p["name"],minutes=mins,receptions=n,
                          per90=rate(n*90,mins) if mins else None))
    for a,b in combinations(ps,2):
        mins = w.exposure([a,b])
        pair = [e for e in passes if {e["actor"],e["to"]}=={a["id"],b["id"]}]
        valid = [e for e in pair if w.present(e,[a,b])] if mins else []
        n = sum(e["actor"]==a["id"] for e in valid)
        edges.append(dict(a=a["id"],b=b["id"],aToB=n if mins else None,bToA=len(valid)-n if mins else None,
                          minutes=mins,excluded=len(pair)-len(valid),per90=rate(len(valid)*90,mins)))
        w.refs.extend(valid)
    result = dict(sharedMinutes=shared,players=stats,pairs=edges)
    if len(ps)!=3 or not shared:
        if not shared:
            result["pairLimit"]="No verified shared regulation minutes"
        return result
    moves,loops,goals,progress,loop_progress,unknown = [],[],{},0,0,0
    selected = {e["id"] for e in passes if w.present(e,ps)}
    for a in passes:
        if a["id"] not in selected:
            continue
        seq = w.t.events[a["i"]+1:a["i"]+3]
        if not seq or not link(a,seq[0]) or seq[0]["id"] not in selected:
            continue
        b = seq[0]
        if {a["actor"],a["to"],b["to"]} != set(ids):
            continue
        moves.append(a)
        closed = len(seq)==2 and link(b,seq[1]) and seq[1]["id"] in selected and seq[1]["to"]==a["actor"]
        if closed:
            loops.append(a)
        end = seq[1] if closed else b
        if point(a["a"]) and point(end["b"]):
            forward = (end["b"][0]-a["a"][0])*w.t.game["control"]["length"]/100 >= q.get("metres",10)
            progress += forward
            loop_progress += closed and forward
        else:
            unknown += 1
        for e in w.t.path(a):
            if e["k"]=="shot":
                goals[e["id"]] = e
    w.refs = loops or moves or w.refs
    return dict(result,moves=len(moves),loops=len(loops),progressive=progress,progressiveLoops=loop_progress,
                missingLocations=unknown,shotsInPossession=len(goals),xG=xg(list(goals.values())))


def opposition(w,q):
    ids = q.get("players",[])
    received(w,ids,1)
    rows = w.side(1)
    passes = [e for e in rows if delivery(e) and (not ids or e["to"] in ids)]
    goals = [e for e in rows if e["k"]=="shot" and e["result"]=="Goal"]
    totals = dict(teamGoals=len(goals))
    if ids:
        totals["selectedPlayerGoals"] = sum(e["actor"] in ids for e in goals)
    final = [e for e in passes if point(e["b"]) and e["b"][0]>=200/3]
    central = [e for e in final if 100/3<=e["b"][1]<=200/3]
    shots, decisive, next_actions = {}, [], Counter()
    for e in central:
        path = [x for x in w.t.path(e) if x["i"]>e["i"]]
        next_actions[path[0]["k"] if path else "unknown"] += 1
        if path and path[-1]["k"]=="shot":
            shots[path[-1]["id"]] = path[-1]
            decisive.append(e)
    w.refs = sorted(decisive,key=lambda e:w.t.path(e)[-1]["result"]=="Goal",reverse=True) or central or final
    return dict(observedStart=w.t.game.get("opposition"),finalThird=len(final),centralFinalThird=len(central),
                next=dict(next_actions),linkedShots=len(shots),linkedXG=xg(list(shots.values())),
                receivers=[dict(id=i,name=w.t.rosters[1][i]["name"],central=n)
                           for i,n in Counter(e["to"] for e in central).most_common(3)],
                missingLocations=sum(not point(e["b"]) for e in passes), **totals,
                **{k:v for k,v in summary(rows).items() if k in ("shots","xG")})
