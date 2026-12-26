"""Spatial helpers for attack-relative pitch coordinates."""
NX, NY = 6, 5


def point(x,y,positive,pitch):
    if x is None or y is None:
        return None
    sign = 1 if positive else -1
    return [round(50+50*sign*y/pitch['h'],4),round(50+50*sign*x/pitch['w'],4)]


def cell(p):
    if p is None or not all(0 <= v <= 100 for v in p):
        return None
    x,y=p
    return min(NX-1,int(x*NX/100))+NX*min(NY-1,int(y*NY/100))


def third(p):
    if cell(p) is None:
        return 'Unknown'
    return ['Own','Middle','Final'][min(2,int(p[0]*3/100))]


def in_box(p):
    return cell(p) is not None and p[0]>=100*(1-16.5/105) and abs(p[1]-50)<=100*20.16/68
