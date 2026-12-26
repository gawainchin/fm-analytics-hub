"""Dated save readings. Only visible attributes, never contracts, potential or notes."""
from base64 import b64decode, b64encode
from datetime import date
import json
import zlib

from review_sqlite import _id, _object


ATTRIBUTES = frozenset("""
    crossing dribbling finishing heading long_shots marking off_the_ball passing penalty_taking
    tackling vision handling aerial_reach command_of_area communication kicking throwing
    anticipation decisions one_on_ones positioning reflexes first_touch technique flair corners
    teamwork work_rate long_throws eccentricity rushing_out punching acceleration free_kick_taking
    strength stamina pace jumping_reach leadership balance bravery aggression agility
    natural_fitness determination composure concentration
""".split())
_FIELDS = sorted(ATTRIBUTES)
# Limit both the file read and the decompressed JSON before constructing the full player maps.
MAX_FILE = 16 * 1024 * 1024
MAX_DECODED = 16 * 1024 * 1024
INVALID = (OSError, ValueError, TypeError, AttributeError, KeyError, IndexError, OverflowError,
           RecursionError, zlib.error)


def _require(condition):
    if not condition:
        raise ValueError("Unverified attribute observation")


def _label(value):
    return (isinstance(value, str) and 0 < len(value) <= 120 and value.isprintable()
            and value == value.strip() and not any(c in value for c in "<>"))


def _validate(entries, today):
    _require(isinstance(entries, list) and date.fromisoformat(today).isoformat() == today)
    previous = ""
    for entry in entries:
        _require(entry.keys() == {"date", "players"})
        day = entry["date"]
        _require(date.fromisoformat(day).isoformat() == day and previous < day <= today)
        previous = day
        players = entry["players"]
        _require(isinstance(players, list) and players)
        seen = set()
        for row in players:
            _require(row.keys() == {"id", "name", "attributes"} and _id(row["id"])
                     and row["id"] not in seen and _label(row["name"]))
            seen.add(row["id"])
            values = row["attributes"]
            _require(values.keys() == ATTRIBUTES
                     and all(type(n) is int and 1 <= n <= 20 for n in values.values()))
    return entries


def _encode(data):
    return json.dumps(data, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def pack(entries, today):
    """Store field names once. Repeated squads share the compression dictionary across dates."""
    try:
        _validate(entries, today)
        ratings = [[entry["date"], [[p["id"], p["name"], [p["attributes"][k] for k in _FIELDS]]
                                    for p in entry["players"]]] for entry in entries]
        raw = _encode([_FIELDS, ratings])
        _require(len(raw) <= MAX_DECODED)
        data = b64encode(zlib.compress(raw)).decode("ascii")
        _require(len(data) < MAX_FILE - 1024)
        return dict(version=1, data=data)
    except INVALID:
        raise ValueError("Unverified attribute observation") from None


def unpack(packed, today):
    """Require one complete bounded stream and the exact field order before interpreting scores."""
    try:
        _require(packed.keys() == {"version", "data"} and type(packed["version"]) is int
                 and packed["version"] == 1 and isinstance(packed["data"], str)
                 and len(packed["data"]) < MAX_FILE - 1024)
        stream = zlib.decompressobj()
        raw = stream.decompress(b64decode(packed["data"], validate=True), MAX_DECODED + 1)
        _require(len(raw) <= MAX_DECODED and stream.eof and not stream.unused_data
                 and not stream.unconsumed_tail)
        rows = json.loads(raw, object_pairs_hook=_object)
        _require(isinstance(rows, list) and len(rows) == 2 and rows[0] == _FIELDS
                 and isinstance(rows[1], list))
        entries = []
        for item in rows[1]:
            _require(isinstance(item, list) and len(item) == 2 and isinstance(item[1], list))
            players = []
            for row in item[1]:
                _require(isinstance(row, list) and len(row) == 3 and isinstance(row[2], list)
                         and len(row[2]) == len(_FIELDS))
                players.append(dict(id=row[0], name=row[1], attributes=dict(zip(_FIELDS, row[2]))))
            entries.append(dict(date=item[0], players=players))
        return _validate(entries, today)
    except INVALID:
        raise ValueError("Unverified attribute observation") from None
