"""The only query entry point for both clients. Requests cannot specify a path or a notebook."""
from hashlib import sha256
from functools import lru_cache
import json
import os
from pathlib import Path
from collections import Counter

from . import events as ev, metrics
from .events import require
from .season import FILTERS as SEASON_FIELDS, season

BASE = Path(__file__).resolve().parents[1]
CACHE = BASE / ".local"
AREAS = {
    "season":"view overview|players|tactics|development. season=July start year. Dates YYYY-MM-DD. competition competitive|all|exact label except development. Search name, then use stable player ID. group plan|opposition for tactics.",
    "change":"Both teams. Default HT split only inside the requested range.",
    "creation":"Service and shot chains. Up to 4 matches or 1 with 1–3 players.",
    "combinations":"Two or three same-side player IDs. Shared regulation minutes. Progression metres 1–100.",
    "exits":"Both teams. Losses within 5 s, threats within 15 s. Same split as change.",
    "trends":"Pool 1–10 matches. Filter by competition or score.",
    "spacing":"Three same-side player IDs. Phase all, attack, defend or recovery. Requires tracking.",
    "opposition":"Team goals and threats. Up to 4 matches or 1 with 1–3 opponent IDs.",
    "memory":"Office grant only. Selected reviews across 1–5 matches.",
    "recruitment":"Striker role physical, link or runner. Optional age [min,max] and fee budget.",
    "cover":'1–11 position pairs [in,out], e.g. slots=[["DL","DL"],["DC","DC"]]. Exclude by squad ID.'
}
WINDOW = {"start","end","split","state"}
MATCH = WINDOW | {"matches"}
FILTERS = {
    "season": SEASON_FIELDS,
    "change": MATCH, "exits": MATCH,
    "creation": MATCH | {"opponents","players","side"},
    "combinations": MATCH | {"side","players","metres"},
    "trends": MATCH | {"opponents","competition","side"},
    "spacing": MATCH | {"players","phase","side"},
    "opposition": MATCH | {"opponents","players"},
    "memory": {"matches","notes"}, "recruitment": {"role","age","budget"},
    "cover": {"slots","exclude"},
}


def compact(obj):
    return json.dumps(obj,ensure_ascii=False,separators=(",",":"),allow_nan=False)


@lru_cache(maxsize=1)
def _sample():
    from sample_career import build_book
    return build_book()


@lru_cache(maxsize=2)
def _indexed(root, scope, snapshot, file_identity):
    """Reuse the immutable result only while the SQLite file is unchanged."""
    from . import store
    book = store.read(root, scope, snapshot)
    require(book is not None and book.pin == dict(scope=scope, snapshot=snapshot)
            and book.grant is None)
    book.storage = "sqlite"
    return book


def _read_index(root, pin):
    from . import store
    path = store.path(root)
    try:
        if root.is_symlink() or path.is_symlink() or not path.is_file():
            return None
        if any(os.path.lexists(str(path) + ext) for ext in ("-journal", "-shm", "-wal")):
            return None
        st = path.stat()
        if st.st_nlink != 1:
            return None
        return _indexed(root, pin["scope"], pin["snapshot"],
                        (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns))
    except (ValueError, KeyError, TypeError, OSError):
        return None


def current(root=CACHE):
    """CLI and MCP never write or infer the active career from an old index."""
    book = _sample()
    return _read_index(Path(root), book.pin) or book


def ingest(root=CACHE):
    """Explicit writer used at Office startup. Verify the read-back before serving."""
    from . import store
    root = Path(root)
    book = _sample()
    require(not root.is_symlink() and book.grant is None)
    if _read_index(root, book.pin) is None:
        store.write(root, book)
    result = _read_index(root, book.pin)
    require(result is not None and result.pin == book.pin, "Could not verify the analytics index")
    return result


class Book:
    def __init__(self, config, games, version, source, totals=None, scouts=None, *, tracking=None, grant=None, squad=None):
        self.pin = dict(scope=config["scope"],snapshot=version)
        self.storage = "reports"
        self.summaries = {}
        self.appearances = {}
        self.observations = []
        self.source,self.config,self.totals,self.scouts = source,config,totals or {},scouts or []
        self.matches = {m["match"]:m for m in config["matches"]}
        require(len(self.matches)==len(config["matches"]) and games.keys()<=self.matches.keys())
        self.games = {}
        for mid,g in games.items():
            m = self.matches[mid]
            require((mid,m["date"],m["opponent"],m["opponent_id"],m["venue"])==
                    (g["id"],g["date"],g["opp"],g["team"],g["venue"]) and not m.get("ambiguous"))
            if mid in self.totals:
                require([x["goals"] for x in self.totals[mid]]==g["score"])
            self.games[mid] = ev.Timeline(g)
        self.tracking, self.grant, self.squad = tracking, grant, squad

    def upcoming(self):
        return sorted([f for f in self.config["fixtures"] if not f["played"] and not f.get("ambiguous")
                       and f["date"]>=self.config["today"]],key=lambda f:f["date"])

    def catalog(self):
        games = [[mid,m["opponent"],m["date"],"events" if mid in self.games else
                  "totals" if mid in self.totals else "fixture"] for mid,m in self.matches.items()]
        recent = games[-10:]
        return dict(self.pin,source=self.source,asOf=self.config["today"],areas=AREAS,latest=recent,
                    filters={area:sorted(keys) for area,keys in FILTERS.items()},
                    tracking=[row[0] for row in recent if row[0] in (self.tracking or {})],
                    upcoming=[[m["opponent"],m["date"]] for m in self.upcoming()[:2]],
                    input=("Use filters[area]. matches=[id] or opponents=[name] (max 4). "
                           "Times HT, FT or [1@|2@]MM:SS. State all|ahead|level|behind for our team. "
                           "Side 0 ours, 1 opponent. Get roster by evidence {match,side,offset}."),
                    notesEnabled=self.grant is not None)

    def check(self,pin):
        require(pin==self.pin,"Wrong career, branch or stale snapshot")

    def query(self,pin,q):
        self.check(pin)
        require(isinstance(q,dict) and len(compact(q))<=2048)
        area = q.get("area")
        require(isinstance(area,str) and area in FILTERS, "Unknown area")
        windows = WINDOW & FILTERS[area]
        require(q.keys() <= {"area"} | FILTERS[area], "Unsupported filter")
        if "opponents" in q:
            names=q["opponents"]
            require(area in ("creation","trends","opposition") and "matches" not in q
                    and isinstance(names,list) and 1<=len(names)<=4 and len(set(names))==len(names)
                    and all(isinstance(n,str) and 0<len(n)<=80 for n in names))
            chosen,missing=[],[]
            for name in names:
                candidates=[i for i,m in self.matches.items() if m["opponent"]==name]
                require(len(candidates)<=1,"Multiple meetings. Use match IDs")
                if candidates:
                    chosen.extend(candidates)
                else:
                    missing.append([name,"upcoming" if any(f["opponent"]==name for f in self.upcoming()) else "no verified match"])
            if missing:
                return dict(self.pin,selection=q,coverage="unavailable",asOf=self.config["today"],source=self.source,
                            excluded=missing,limits="No comparison without verified results for both sides.")
            q=dict(q,matches=chosen)
            del q["opponents"]
        ids = q.get("matches",[])
        require(isinstance(ids,list) and all(type(i) is int and i in self.matches and
                not self.matches[i].get("ambiguous") for i in ids) and len(set(ids))==len(ids),"Unverified match")
        if "competition" in q:
            require(isinstance(q["competition"],str) and 0<len(q["competition"])<=100)
        require(type(q.get("side",0)) is int and q.get("side",0) in (0,1), "Invalid side")
        require(q.get("state","all") in ("all","level","behind","ahead"), "Invalid score state")
        if "split" in q:
            require(isinstance(q["split"],str) and q["split"], "Split must be inside the selected time range")
        require(all(isinstance(q[k],str) and q[k] for k in windows & q.keys()), "Use HT, FT or [period@]MM:SS")
        players = q.get("players",[])
        require(isinstance(players,list) and len(players)<=3 and all(type(i) is int and i>0 for i in players))
        require(type(q.get("metres",10)) is int and 1<=q.get("metres",10)<=100)
        require(q.get("phase","all") in ("all","attack","defend","recovery"),"Invalid phase")
        if area=="spacing" and len(ids)==1 and ids[0] in self.games:
            require(len(players)==3, "Three players required")
        if area=="combinations" and len(ids)==1 and ids[0] in self.games:
            require(len(players) in (2,3), "Two or three players required")
        if area=="season":
            body = season(self,q)
        elif area in ("cover","recruitment","memory"):
            from .decisions import decisions
            body = decisions(self,q,ids)
        elif area=="trends":
            require(1<=len(ids)<=10)
            body = self.trends(q,ids)
        elif area in ("opposition","creation") and len(ids)>1:
            require(len(ids)<=4 and not players,"Match-local player IDs cannot cross matches")
            body = self.compare(q,ids)
        else:
            require(len(ids)==1)
            body = self.single(q,ids[0])
        for ref in body.get("evidence",[]):
            ref["tag"]=self.tag(ref)
        out = dict(self.pin,asOf=self.config["today"],source=self.source,selection=q,**body)
        require(len(compact(out).encode())<=6500,"Narrow the selection")
        return out

    def tag(self,ref):
        return sha256(compact([self.pin["scope"],self.pin["snapshot"],ref["match"],ref["event"],
                               ref["period"],ref["tick"]]).encode()).hexdigest()[:20]

    def compare(self,q,ids):
        rows,refs=[],[]
        for mid in ids:
            one=self.single(q,mid)
            if one.get("evidence") and len(refs)<2:
                refs.append(one["evidence"][0])
            entries=[{k:v for k,v in w.items() if k not in ("receivers","recipients")} for w in one.get("windows",[])]
            rows.append(dict(match=mid,opponent=one["opponent"],coverage=one["coverage"],windows=entries))
        body=dict(comparison=rows,evidence=refs,coverage="observed" if all(
            r["coverage"]=="observed" for r in rows) else "partial" if any(r["windows"] for r in rows) else "unavailable")
        if q["area"]=="opposition":
            body.update(nextOpponent=self.next_scout(),limits="Zone proxy. No verified No. 10 role or adjustment.")
        return body

    def single(self,q,mid):
        m,area = self.matches[mid],q["area"]
        header = dict(opponent=m["opponent"],date=m["date"],venue=m["venue"])
        if mid not in self.games:
            return dict(header,coverage="totals only" if mid in self.totals else "events unavailable",
                        totalsUsThenOpponent=self.totals.get(mid),limits="No verified event stream")
        t = self.games[mid]
        windows = list(t.ranges(q))
        fn = dict(creation=ev.creation,combinations=ev.combinations_report,opposition=ev.opposition).get(area)
        items,refs,limits = [],[],[]
        partial = False
        for w in windows:
            item = dict(ticks=[w.lo,w.hi],minutes=w.minutes,addedMinutes=w.added,scoreFrom=w.score,scoreUntil=w.until)
            if not w.minutes:
                item["unavailable"]="No time in selected state"
            elif area in ("change","exits"):
                sides = [metrics.for_window(self,mid,w,q,s) for s in (0,1)]
                item.update(ev.change(w,q,sides))
            elif area=="spacing":
                from .spacing import spacing
                item.update(spacing(self,w,q))
                if item.get("coverage")=="partial":
                    partial = True
                    limits.append("Incomplete tracking samples")
            else:
                item.update(fn(w,q))
            if any("unavailable" in player for player in item.get("recipients", [])):
                partial = True
                limits.append("Some players have no verified playing time in this window.")
            if any(v.get("missingLocations") or v.get("allThreats",0) is None for v in (item,item.get("us",{}),item.get("opponent",{}))):
                partial = True
                limits.append("Incomplete locations")
            if item.get("pairLimit"):
                partial = True
                limits.append(item["pairLimit"])
            if w.refs:
                refs.append(reference(mid,w.refs[0]))
            items.append(item)
        if len(windows)==1 and len(windows[0].refs)>1:
            refs.append(reference(mid,windows[0].refs[1]))
        if area=="exits":
            losses=[e for w in windows for e in w.refs if e.get("loss") and not e.get("unknownThreat")]
            # Same contrast priority and saved-order tie break as office/build-up.ts.
            def rank(pair):
                a,b=pair
                return (4*(a["actor"]==b["actor"])+2*(a["score"]==b["score"])+(a["p"]==b["p"]),
                        -a["loss"]-b["loss"])
            pairs=((a,b) for a in losses if a.get("danger") for b in losses if not b.get("danger"))
            best=max(pairs,key=rank,default=None)
            if best:
                refs=[reference(mid,e) for e in sorted(best,key=lambda e:e["id"])]
        if area in ("change","opposition"):
            lo,hi = windows[0].lo,windows[-1].hi
            changes = [dict(tick=x["tick"],diff=x["diff"][:3]) for x in (t.game.get("plan") or {}).get("changes",[])
                       if lo<=x["tick"]<hi]
            header.update(goals=[[e["p"],e["t"],e["side"]] for e in t.goals if lo<=e["tick"]<hi][:10],
                          substitutions=[[x["minute"],int(not x["us"]),x["incoming"][:3]]
                              for x in t.game["control"].get("subs",[]) if lo<=t.clock(f'{x["minute"]}:00')<hi][:8],
                          provisionalChanges=changes[:4],changeCount=len(changes),
                          confirmedInstructions=[r for r in t.game.get("confirmedInstructions",[])
                            if lo<=r["tick"]<hi][:4] if "confirmedInstructions" in t.game else None)
            limits.append("Context covers the window. Recorded changes do not establish cause.")
        if area=="opposition":
            header["nextOpponent"] = self.next_scout()
            header["provisionalOwnChanges"] = header.pop("provisionalChanges")
            header["opponentChanges"] = None
            limits.append("Selected players or zonal proxy. Role and opponent instructions unverified.")
        if area=="combinations":
            limits.append("Estimated regulation minutes. Overlapping moves, unique shots through chain end.")
        if area=="creation":
            limits.append("Player minutes use estimated substitutions and include added time.")
            limits.append("Completed deliveries into the box. One shot per linked chain. Cross height unavailable.")
        if area=="spacing":
            limits.append("Pass windows approximate phase. Proximity cannot establish congestion or marking.")
        if area in ("exits","change"):
            limits.append("5s loss proxy, 15s threat. Continuations can extend beyond the cut.")
        count = sum("unavailable" not in x for x in items)
        status = "unavailable" if not count else "partial" if count<len(items) or partial else "observed"
        return dict(header,coverage=status,windows=items,evidence=refs,limits=list(dict.fromkeys(limits)))

    def next_scout(self):
        future=self.upcoming()
        if not future:
            return None
        f=future[0]
        rows=[r for r in self.scouts if (r["date"],r["opponent"],r["competition"],r["venue"])==
              (f["date"],f["opponent"],f["competition"],f["venue"])]
        other = {k:rows[0][k] for k in ("observed_starts","detailed_matches","xg_for","xg_against")} if len(rows)==1 else None
        prior=[mid for mid,m in self.matches.items() if m["opponent_id"]==f["opponent_id"]]
        if other and not prior and int(other["detailed_matches"])>0:
            n=int(other["detailed_matches"])
            other=dict(observedStarts=other["observed_starts"],games=n,
                       xGForPerGame=ev.rate(float(other["xg_for"]),n),xGAgainstPerGame=ev.rate(float(other["xg_against"]),n))
        else:
            other=None
        return dict(opponent=f["opponent"],date=f["date"],priorMeetings=prior[-3:],
                    otherGames=other if not prior else None,
                    limits="Aggregate may include our meetings" if prior else "Scouting sample, not a prediction")

    def trends(self,q,ids):
        results, excluded, refs = [],[],[]
        for mid in ids:
            if "competition" in q and self.matches[mid]["competition"]!=q["competition"]:
                excluded.append([mid,"competition"])
            elif mid not in self.games:
                excluded.append([mid,"no events"])
            else:
                windows=list(self.games[mid].ranges(q))
                for i,w in enumerate(windows):
                    if i==len(results):
                        results.append(dict(included=[],minutes=0,excluded=[],totals=Counter()))
                    result=results[i]
                    rows=w.side(q.get("side",0))
                    stats=metrics.for_window(self,mid,w,q,q.get("side",0))
                    if not w.minutes or stats["missingLocations"] or stats["xG"] is None or stats["allThreats"] is None:
                        result["excluded"].append([mid,"no exposure" if not w.minutes else "incomplete data"])
                        continue
                    result["included"].append(dict(match=mid,min=w.minutes,completed=stats["completed"],
                        attempts=stats["attempts"],threats=stats["exitThreats"],losses=stats["exitLosses"]))
                    result["minutes"]+=w.minutes
                    result["totals"].update({k:v for k,v in stats.items() if type(v) in (float,int)})
                    if rows and len(refs)<2:
                        refs.append(reference(mid,next((e for e in rows if e.get("attempt")),rows[0])))
        for result in results:
            s=result.pop("totals")
            result["minutes"]=round(result["minutes"],3)
            if result["included"]:
                result.update(shots=s["shots"],xG=round(s["xG"],5),completed=s["completed"],
                    attempts=s["attempts"],exitRate=ev.rate(s["completed"],s["attempts"]),
                    threats=s["exitThreats"],losses=s["exitLosses"],threatRate=ev.rate(s["exitThreats"],s["exitLosses"]))
        return dict(windows=results,excluded=excluded,evidence=refs,coverage="unavailable" if not any(
            r["included"] for r in results) else "partial" if excluded or any(r["excluded"] for r in results) else "observed")

    def evidence(self,pin,match,event=None,period=None,tick=None,tag=None,side=0,offset=None):
        self.check(pin)
        require(type(match) is int and match in self.games and type(side) is int and side in (0,1)
                and (offset is None or type(offset) is int and 0<=offset<=100))
        t = self.games[match]
        if event is None:
            require(period is None and tick is None and tag is None)
            roster=list(t.rosters[side].values())
            offset=offset or 0
            return dict(pin,source=self.source,match=match,side=side,offset=offset,total=len(roster),
                        players=[[p["id"],p["name"],p.get("on"),p.get("off")] for p in roster[offset:offset+8]])
        require(all(type(n) is int for n in (event,period,tick)))
        require(tag==self.tag(dict(match=match,event=event,period=period,tick=tick)),"Stale reference")
        e=t.by_id.get(event)
        require(e and (e["p"],e["tick"])==(period,tick),"Stale event")
        path=t.path(e)
        if e.get("loss"):
            path=path[path.index(e):]
        if offset is None:
            offset=max(0,min(len(path)-8,path.index(e)-1))
        require(offset<len(path))
        return dict(pin,source=self.source,match=match,anchor=event,total=len(path),offset=offset,
                    actions=[{k:r[k] for k in ("id","p","tick","t","side","actor","to","n","r","k","result",
                        "a","b","xg","score","danger","loss") if k in r} for r in path[offset:offset+8]])


def reference(mid,e):
    return dict(match=mid,event=e["id"],period=e["p"],tick=e["tick"])
