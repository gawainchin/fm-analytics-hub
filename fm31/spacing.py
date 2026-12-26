"""Aligned samples in attack-relative metres."""
from itertools import combinations
from math import dist
from statistics import mean
from typing import NamedTuple
from .events import point, received, require


class Alignment(NamedTuple):
    samples: list
    unique: list
    expected: int
    deltas: list
    post: list


def aligned_positions(raw, w, players, side, phase):
    """Use one clock and direction for both the numeric report and the pitch maps.

    Each sample holds (depth, lateral) metres for all selected players at one tick.
    The chart can later clip the view without changing the proximity denominator.
    """
    p,step=raw["pitch"],raw["step"]
    require(type(step) is int and 0<step<=24 and 24%step==0
            and (p["half"],p["end"])==(w.t.half,w.t.end))
    index=raw["managed_side"]^side
    require(raw["teams"][1-raw["managed_side"]]["team_id"]==w.t.game["team"])
    tracks=[]
    for player in players:
        candidates=[r for r in raw["tracks"] if r["side"]==index and r["id"]==player["id"]]
        if len(candidates)!=1 or candidates[0]["start"]%step:
            return None
        tracks.append(candidates[0])

    def eligible(tick):
        return (w.lo<=tick<w.hi and any(a<=tick<b for a,b in w.spans) and
                w.present(dict(p=1+(tick>p["half"]),tick=tick),players))

    def frame(tick):
        sign=1 if (p["home_positive"] != (tick>p["half"])) == (index==0) else -1
        result=[]
        for r in tracks:
            i=(tick-r["start"])//step
            if not 0<=i<len(r["points"]):
                return None
            xy=r["points"][i]
            if not xy or not any(xy[:2]):
                return None
            x,y=xy[1]*sign/100,xy[0]*sign/100
            if not (abs(x)<=p["h"] and abs(y)<=p["w"]):
                return None
            result.append((x,y))
        return tuple(result)

    slots={}
    if phase=="all":
        slots=dict.fromkeys(range(((w.lo+step-1)//step)*step,w.hi,step))
    else:
        for e in w.rows:
            if phase=="recovery":
                if e["side"]!=side or not e.get("loss"):
                    continue
            elif (e["k"]!="pass" or e.get("restart") or e["side"]!=(side^(phase=="defend"))
                  or not point(e["a"]) or phase=="attack" and e["a"][0]<50):
                continue
            tick=e["tick"]//step*step
            if (tick>p["half"])==(e["p"]==2):
                slots.setdefault(tick,e)
    samples,unique,deltas,post=[],[],[],[]
    last=None
    expected=0
    for tick,e in slots.items():
        if not eligible(tick):
            continue
        if phase=="recovery" and (not eligible(tick+24) or
                                  (tick>p["half"])!=((tick+24)>p["half"])):
            continue
        expected+=1
        pts=frame(tick)
        if not pts:
            continue
        if phase=="recovery":
            after=frame(tick+24)
            if not after:
                continue
            deltas.append([b[0]-a[0] for a,b in zip(pts,after)])
            post.append(after)
        if last is None or last!=(tick-step,pts):
            unique.append(pts)
        last=(tick,pts)
        samples.append(pts)
        if e:
            w.refs.append(e)
    return Alignment(samples,unique,expected,deltas,post)


def spacing(book,w,q):
    ids,side,phase=q["players"],q.get("side",0),q.get("phase","all")
    require(len(ids)==3)
    players=received(w,ids,side)
    shared=w.exposure(players)
    game=w.t.game
    raw=(book.tracking or {}).get(game["id"])
    if not raw or not shared:
        return dict(unavailable="Missing tracking or verified shared minutes", sharedMinutes=shared)
    p,step=raw["pitch"],raw["step"]
    aligned=aligned_positions(raw,w,players,side,phase)
    if aligned is None:
        return dict(unavailable="Missing or ambiguous player track",sharedMinutes=shared)
    samples,unique,expected,deltas,post=aligned
    if not samples:
        return dict(unavailable="No aligned samples in phase",sharedMinutes=shared,
                    expectedSamples=expected,missingSamples=expected,coverage="unavailable")
    def close(rows):
        return [sum(dist(s[a],s[b])<=8 for s in rows) for a,b in combinations(range(3),2)]
    def avg(rows):
        return [round(mean(v),2) for v in zip(*rows)]
    assignments=[]
    for player in players:
        matches=[r[1:3] for r in (game.get("plan") or {}).get("phases",[]) if r[0]==player["name"]]
        assignments.append(matches[0] if side==0 and len(matches)==1 and
            sum(p["name"]==player["name"] for p in w.t.rosters[side].values())==1 else None)
    return dict(sharedMinutes=shared,samples=len(samples),sampleStepSeconds=step/4,startingPhaseSlots=assignments,
                expectedSamples=expected,missingSamples=expected-len(samples),
                coverage="partial" if expected>len(samples) else "observed",
                within8mAB_AC_BC=close(samples),withoutRepeats=dict(samples=len(unique),within8m=close(unique)),
                meanDepthFromHalfwayM=avg([[x for x,y in s] for s in samples]),
                meanLateralM=avg([[y for x,y in s] for s in samples]),
                depthChange6sM=avg(deltas) if deltas else None,
                leftThirdAfter6s=[sum(s[i][1]<-p["w"]/3 for s in post) for i in range(3)] if post else None,
                leftThird=[sum(s[i][1]<-p["w"]/3 for s in samples) for i in range(3)])
