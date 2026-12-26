"""Event-level match control. Passing proxies only, no reconstructed pressure."""
import offline
from collections import Counter

THIRD = 100 / 3


def in_box(p):
    return offline.in_box(p) and abs(p[1]-50) <= 100*9.16/68


def passage(actions, i):
    """A strict short turnover proxy. Never bridge an interruption, restart or period."""
    a=actions[i]
    if a['kind']=='shot' or a['complete'] or a['restart'] or a['outcome']=='out_of_play':
        return []
    rows=[]
    for j in range(i+1,len(actions)):
        b=actions[j]
        if (b['us']==a['us'] or b['period']!=a['period'] or b['restart']
            or not 0 <= b['tick']-a['tick'] <= (60 if rows else 20)
            or (rows and not b['linked'])):
            break
        rows.append(b)
        if not b['complete'] or b['kind']=='shot': break
    return rows


def prepare(actions):
    """Index in replay order. A follow-up belongs to the action that started it."""
    events=[]
    for i,a in enumerate(actions):
        shot=a['kind']=='shot'
        b=actions[i+1] if i+1<len(actions) else None
        linked=b and b['linked'] and b['period']==a['period'] and b['us']==a['us'] and not b['restart']
        start,end=a['start'],a['end']
        e=dict(id=a['id'],t=a['time'],p=a['period'],tick=a['tick'],side=int(not a['us']),
               actor=a.get('actor'),to=a.get('to'),n=a['name'],r=a['receiver'],k=a['kind'],a=start,b=end,
               done=a['complete'],link=a['linked'],result=a['outcome'])
        if a['restart']: e['restart']=a['restart']
        if shot:e['xg']=a['xg']
        if not a['restart'] and not shot:
            if a['kind']=='pass' and offline.third(start)=='Own':
                e['own']=True
                if end is not None and end[0]>=THIRD:
                    e['attempt']=True
                    if a['complete']:
                        e['follow']=('unknown' if not linked else 'shot' if b['kind']=='shot'
                                     else 'kept' if b['complete'] else 'incomplete')
            if a['complete'] and offline.cell(end) is not None and offline.cell(start) is not None:
                if end[0]-start[0]>=100*10/105:e['progress']=True
                if start[0]<2*THIRD<=end[0]:e['entry']=True
                if not offline.in_box(start) and in_box(end):e['central']=True
                if start[0]>=2*THIRD:e['tilt']=True
                if linked and b['kind']=='shot':e['created']=True
            path=passage(actions,i)
            if path:
                e['loss']=len(path)
                if any(x['kind']=='shot' or offline.third(x['start'])=='Final' or
                       (x['complete'] and offline.third(x['end'])=='Final') for x in path):
                    e['danger']=True
                if path[-1]['kind']=='shot':e['cost']=path[-1]['xg']
        events.append(e)
    return events


def side(rows):
    own=[e for e in rows if e.get('own')]
    follow=Counter(e['follow'] for e in own if 'follow' in e)
    return dict(passes=len(own),completed=sum(e['done'] for e in own),
                tries=sum('attempt' in e for e in own),exits=sum(follow.values()),
                missing=sum(e['b'] is None for e in own),
                **{k:follow[k] for k in ('kept','incomplete','shot','unknown')},
                **{k:sum(k in e for e in rows) for k in ('progress','entry','central','tilt','danger','cost')},
                ownDanger=sum('danger' in e for e in own),ownShots=sum('cost' in e for e in own),
                ownXga=round(sum(e.get('cost',0) for e in own),6),
                conceded=round(sum(e.get('cost',0) for e in rows),6),
                xg=round(sum(e.get('xg',0) for e in rows),6))


def slices(events, pitch):
    """Half-open event indices disambiguate stoppage and the scoring event."""
    result=[]
    def add(label,i,j,kind,period=0):
        rows=events[i:j]
        result.append(dict(label=label,i=i,j=j,kind=kind,period=period,
                           sides=[side([e for e in rows if e['side']==n]) for n in (0,1)]))
    add('Full match',0,len(events),'match')
    cut=next((i for i,e in enumerate(events) if e['p']==2),len(events))
    for p,i,j in [(1,0,cut),(2,cut,len(events))]:
        if i==j:continue
        add('First half' if p==1 else 'Second half',i,j,'half',p)
        base=0 if p==1 else pitch['half']
        duration=(pitch['half'] if p==1 else pitch['end']-base)
        # Each minute endpoint plus the exact whistle. Never cross the break.
        for end in [*range(3600,duration,240),duration]:
            if end<3600:continue
            lo=next((n for n in range(i,j) if events[n]['tick']>base+end-3600),j)
            hi=next((n for n in range(lo,j) if events[n]['tick']>base+end),j)
            def clock(t):
                s=t//4+2700*(p-1)
                return f'{s//60:02}:{s%60:02}'
            add(f'H{p} · {clock(end-3600)}–{clock(end)}',lo,hi,'rolling',p)
            result[-1]['stop']=base+end
    score=[0,0]
    start=0
    label='Kick-off'
    for i,e in enumerate(events):
        if e['k']=='shot' and e['result']=='Goal':
            add(f'{score[0]}–{score[1]} · {label}',start,i+1,'score')
            score[e['side']]+=1
            start=i+1
            label=f"H{e['p']} {e['t']}"
    add(f'{score[0]}–{score[1]} · {label}',start,len(events),'score')
    return result
