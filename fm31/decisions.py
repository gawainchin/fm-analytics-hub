"""Optional inputs are granted by the host, never read from a client-supplied path."""
from copy import copy, deepcopy
from review_sqlite import _parse
from .events import require


def with_notes(book, pin, exported, allowed):
    """Bind an explicit allow-list of decisions from one in-memory v1/v2 export."""
    book.check(pin)
    require(isinstance(exported,str) and len(exported.encode())<=1_000_000 and 1<=len(allowed)<=20)
    decisions,followups=_parse(exported,pin["scope"])
    require(set(allowed)<=decisions.keys())
    selected=[]
    for uid in allowed:
        d=decisions[uid]
        require(d["match"] in book.matches)
        checks=[]
        for (parent,_),f in followups.items():
            if parent!=uid:
                continue
            target=f["fixture"]
            if f["match"] is not None:
                m=book.matches.get(f["match"])
                require(m and not m.get("ambiguous") and
                        (m["opponent_id"],m["venue"],m["date"],m["competition"])==
                        (target["team"],target["venue"],target["date"],target["competition"])
                        and (target["fid"] is None or target["fid"]==m.get("fixture_id")), "Stale finding")
            checks.append(dict(match=f["match"],status=f["status"],
                finding=f["finding"][:180] if f.get("finding") else None))
        selected.append(dict(match=d["match"],question=d["question"][:160],verdict=d["verdict"][:80],
                             checks=checks[:2],moreChecks=max(0,len(checks)-2)))
    view=copy(book)
    view.grant=(dict(pin),selected)
    return view


ROLES={"physical":["strength","jumping_reach","heading","balance"],
       "link":["first_touch","passing","vision","teamwork"],
       "runner":["pace","acceleration","off_the_ball","finishing"]}


def recruitment(players,q):
    role=q.get("role","physical")
    budget=q.get("budget")
    ages=q.get("age",[15,60])
    require(role in ROLES and (budget is None or type(budget) is int and budget>=0))
    require(isinstance(ages,list) and len(ages)==2 and all(type(a) is int for a in ages)
            and 0<=ages[0]<=ages[1]<=100)
    current, targets, excluded = [],[],0
    for p in players:
        if "STC" not in p["positions"] or p["kind"] not in ("incumbent","buy","loan","wait"):
            continue
        local=p["kind"]=="incumbent"
        if not local and p.get("age") is not None and not ages[0]<=p["age"]<=ages[1]:
            excluded+=1
            continue
        ratings=[p.get("attributes",{}).get(k) for k in ROLES[role]]
        known=all(type(x) in (float,int) and 1<=x<=20 for x in ratings)
        cost=p.get("loanFee") if p["kind"]=="loan" else p.get("fee")
        if cost is not None:
            require(len(cost)==2 and all(type(n) is int for n in cost) and 0<=cost[0]<=cost[1])
        verdict="unknown" if not cost or budget is None else (
            "over" if cost[0]>budget else "within" if cost[1]<=budget else "straddles")
        row=dict(id=p["id"],name=p["name"],option=p["kind"],age=p.get("age"),
                 fit20=round(sum(ratings)/len(ratings),2) if known else None,ratings=ratings,
                 weeklyWage=p.get("wage"),feeRange=cost,feeBudget=verdict,
                 available=p.get("available"),availableFrom=p.get("availableFrom"))
        if p["kind"]=="loan":
            row.update(weeks=p.get("weeks"),wageShare=p.get("share"))
            if all(row[k] is not None for k in ("weeks","wageShare","weeklyWage")) and cost:
                require(0<=row["wageShare"]<=1 and row["weeks"]>0)
                row["termCost"]=[round(c+row["weeklyWage"]*row["wageShare"]*row["weeks"]) for c in cost]
        (current if local else targets).append(row)
    order=lambda r: (r["fit20"] is None,-(r["fit20"] or 0),r["id"])
    current.sort(key=order)
    targets.sort(key=order)
    benchmark=current[0]["fit20"] if current else None
    for candidate in targets:
        candidate["deltaVsBest"]=round(candidate["fit20"]-benchmark,2) if (
            benchmark is not None and candidate["fit20"] is not None) else None
    return dict(role=role,equalWeights=ROLES[role],incumbents=current[:3],external=targets[:4],
                outsideAge=excluded,otherOptions=max(0,len(targets)-4),
                limits="Attribute comparison only. Unknown price, availability or terms are not zero. Fee budget excludes wages.")


def cover(players,q):
    slots=q.get("slots")
    blocked=q.get("exclude",[])
    require(isinstance(slots,list) and 1<=len(slots)<=11 and all(isinstance(pair,list) and len(pair)==2
            and all(isinstance(v,str) and v.isalnum() and len(v)<=6 for v in pair) for pair in slots))
    require(isinstance(blocked,list) and len(blocked)<=20 and all(type(i) is int and i in {p["id"] for p in players} for i in blocked))
    eligible,unverified=[],[]
    for attack,defend in slots:
        good,maybe=[],[]
        for p in players:
            if p["id"] in blocked or p.get("loaned") or p["kind"] not in ("incumbent","other squad"):
                continue
            if attack not in p.get("inPossession",p["positions"]) or defend not in p.get("outOfPossession",p["positions"]):
                continue
            flags=[p.get(k) for k in ("eligible","fit","available")]
            if any(v is False for v in flags):
                continue
            (good if all(v is True for v in flags) else maybe).append(p["id"])
        eligible.append(good)
        unverified.append(maybe)
    # Augmenting paths can move a versatile player to release a specialist's only slot.
    used={}
    def place(slot,seen):
        for pid in eligible[slot]:
            if pid not in seen:
                seen.add(pid)
                if pid not in used or place(used[pid],seen):
                    used[pid]=slot
                    return True
        return False
    for i in range(len(slots)):
        place(i,set())
    assigned={i:pid for pid,i in used.items()}
    names={p["id"]:p["name"] for p in players}
    return dict(complete=len(assigned)==len(slots),assignments=[
        dict(slot=i,player=assigned.get(i),name=names.get(assigned.get(i)),legalChoices=len(eligible[i]),
             unverified=len(unverified[i]),example=names[unverified[i][0]] if unverified[i] else None)
        for i in range(len(slots))],limits="Natural positions are proxies. Assignment requires eligibility, fitness and availability.")


def decisions(book,q,ids):
    if q["area"]=="memory":
        require(1<=len(ids)<=5)
        if q.get("notes") is not True or not book.grant:
            return dict(coverage="unavailable",reason="Requires an explicit local grant and notes=true")
        pin,rows=book.grant
        book.check(pin)
        selected=[r for r in rows if r["match"] in ids]
        return dict(coverage="granted subset",reviews=deepcopy(selected[:3]),more=max(0,len(selected)-3))
    require(not ids)
    if not book.squad:
        return dict(coverage="unavailable",reason="No verified squad")
    team=book.squad
    book.check({k:team[k] for k in book.pin})
    players=team["players"]
    require(team["date"]<=book.config["today"] and len({p["id"] for p in players})==len(players))
    stale=team["date"]!=book.config["today"]
    if stale:
        players=[dict(p,fit=None,eligible=None,available=None) for p in players]
    result=(cover if q["area"]=="cover" else recruitment)(players,q)
    if q["area"]=="recruitment":
        full=result["external"] and result["incumbents"] and all(
            p["fit20"] is not None and p["feeRange"] and p["available"] is not None
            and (p["option"]!="loan" or "termCost" in p) for p in result["external"])
    else:
        full=result["complete"]
    return dict(result,squadDate=team["date"],coverage="historical only" if stale else "observed" if full else "partial")
