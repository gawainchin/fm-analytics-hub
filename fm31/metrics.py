"""Materialized match and half summaries. Only exact unfiltered intervals can reuse them."""
from copy import deepcopy
import json

from . import events
from review_sqlite import _object


# Increase alongside the database schema if the definition of a saved statistic changes.
VERSION = 1
KEYS = {(s,p) for s in (0,1) for p in (0,1,2)}


def summaries(timeline):
    """Rows are computed only from an independently verified event stream."""
    result = []
    for side in (0, 1):
        own = [row for row in timeline.events if row["side"] == side]
        for period in (0, 1, 2):
            rows = own if not period else [row for row in own if row["p"] == period]
            stats = json.dumps(events.summary(rows), separators=(",", ":"), allow_nan=False)
            result.append((side, period, VERSION, stats))
    return result


def decode(rows):
    out = {}
    for side, period, version, data in rows:
        key = (side, period)
        events.require(version == VERSION and key in KEYS and key not in out)
        value = json.loads(data, object_pairs_hook=_object)
        events.require(isinstance(value,dict))
        out[key] = value
    events.require(out.keys() == KEYS)
    return out


def for_window(book, match, window, query, side):
    if query.get("state", "all") == "all" and match in book.summaries:
        half, end = window.t.half + 1, window.t.end + 1
        period = {(1,end):0, (1,half):1, (half,end):2}.get((window.lo,window.hi))
        if period is not None:
            # The change report adds fields and callers can edit the returned result.
            return deepcopy(book.summaries[match][side, period])
    return events.summary(window.side(side))
