"""Derived match history for Office and the read-only FM tools.

The writer receives a verified, ungranted Book. Readers must supply a pin
verified against the active report. A missing or invalid index is a cache miss.
"""
from contextlib import closing, contextmanager
from hashlib import sha256
import json
import os
from pathlib import Path
import sqlite3
import tempfile
from threading import Lock

from .events import require


APPLICATION_ID = 0x464D3332
VERSION = 1
# Closing a second descriptor for the header check can release POSIX locks
# held by this process. Serialize local checks and SQLite access. Cross-process
# concurrency is handled by SQLite's own rollback-journal locks.
_ACCESS = Lock()

# A snapshot references content-addressed match and tracking records. The two
# can rotate independently. A new save need not duplicate old events or points.
_SCHEMA = """
CREATE TABLE snapshots(
    scope TEXT, snapshot TEXT, as_of TEXT, source TEXT, config TEXT,
    scouts TEXT, squad TEXT, has_tracking INTEGER, checksum TEXT NOT NULL,
    PRIMARY KEY(scope,snapshot)
);
CREATE TABLE replays(
    replay_id TEXT PRIMARY KEY, match_id INTEGER, formation TEXT,
    opposition TEXT, mentality TEXT, record TEXT NOT NULL
);
CREATE INDEX tactical_history ON replays(formation,mentality);
CREATE TABLE events(
    replay_id TEXT REFERENCES replays ON DELETE CASCADE,
    event_id INTEGER, period INTEGER, tick INTEGER, side INTEGER, actor INTEGER,
    kind TEXT, record TEXT NOT NULL, PRIMARY KEY(replay_id,event_id)
);
CREATE INDEX player_events ON events(replay_id,side,actor,period,tick);
CREATE TABLE rosters(
    replay_id TEXT REFERENCES replays ON DELETE CASCADE, side INTEGER,
    ordinal INTEGER, player_id INTEGER, name TEXT, record TEXT NOT NULL,
    PRIMARY KEY(replay_id,side,player_id)
);
CREATE TABLE metrics(
    replay_id TEXT REFERENCES replays ON DELETE CASCADE,
    side INTEGER, period INTEGER, version INTEGER, stats TEXT NOT NULL,
    PRIMARY KEY(replay_id,side,period)
);
CREATE TABLE tracking_sets(
    tracking_id TEXT PRIMARY KEY, match_id INTEGER, step INTEGER, record TEXT NOT NULL
);
CREATE TABLE tracking(
    tracking_id TEXT REFERENCES tracking_sets ON DELETE CASCADE,
    ordinal INTEGER, side INTEGER, player_id INTEGER, start_tick INTEGER,
    points TEXT NOT NULL, PRIMARY KEY(tracking_id,side,player_id)
);
CREATE TABLE matches(
    scope TEXT, snapshot TEXT, match_id INTEGER, ordinal INTEGER, played_on TEXT,
    opponent_id INTEGER, competition TEXT, venue TEXT, record TEXT NOT NULL,
    totals TEXT, replay_id TEXT REFERENCES replays,
    tracking_id TEXT REFERENCES tracking_sets,
    PRIMARY KEY(scope,snapshot,match_id),
    FOREIGN KEY(scope,snapshot) REFERENCES snapshots ON DELETE CASCADE
);
CREATE INDEX match_dates ON matches(scope,snapshot,competition,played_on);
CREATE TABLE appearances(
    scope TEXT, snapshot TEXT, match_id INTEGER, ordinal INTEGER, player_id INTEGER,
    unique_id INTEGER, team TEXT, minutes INTEGER, record TEXT NOT NULL,
    PRIMARY KEY(scope,snapshot,match_id,unique_id),
    FOREIGN KEY(scope,snapshot,match_id) REFERENCES matches ON DELETE CASCADE
);
CREATE INDEX appearance_history ON appearances(scope,snapshot,unique_id,match_id);
CREATE TABLE fixtures(
    scope TEXT, snapshot TEXT, ordinal INTEGER, scheduled_on TEXT,
    opponent_id INTEGER, competition TEXT, venue TEXT, played INTEGER,
    match_id INTEGER, record TEXT NOT NULL, PRIMARY KEY(scope,snapshot,ordinal),
    FOREIGN KEY(scope,snapshot) REFERENCES snapshots ON DELETE CASCADE
);
CREATE INDEX fixture_dates ON fixtures(scope,snapshot,scheduled_on);
CREATE TABLE squad_players(
    scope TEXT, snapshot TEXT, ordinal INTEGER, player_id INTEGER, name TEXT,
    record TEXT NOT NULL, PRIMARY KEY(scope,snapshot,player_id),
    FOREIGN KEY(scope,snapshot) REFERENCES snapshots ON DELETE CASCADE
);
CREATE INDEX player_history ON squad_players(scope,player_id,snapshot);
"""
_DDL = tuple(s.strip() for s in _SCHEMA.split(";") if s.strip())

# Each record has a header and ordered child rows. All columns including SQL
# projections and derived stats participate in checksums, not just JSON blobs.
_GROUPS = {
    "snapshots": ("scope=? AND snapshot=?", (
        ("matches", "ordinal"), ("fixtures", "ordinal"), ("squad_players", "ordinal"),
        ("appearances", "match_id,ordinal"))),
    "replays": ("replay_id=?", (
        ("events", "event_id"), ("rosters", "side,ordinal"), ("metrics", "side,period"))),
    "tracking_sets": ("tracking_id=?", (("tracking", "ordinal"),)),
}


def path(root):
    return Path(root) / "analytics.sqlite3"


def _json(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def _digest(*parts):
    return sha256(_json(parts).encode()).hexdigest()


def _private_file(file):
    require(not file.is_symlink() and file.is_file())
    stat = file.stat()
    require(stat.st_nlink == 1 and stat.st_uid == os.geteuid())


def _check_sidecars(file, *, recover=False):
    for suffix in ("-wal", "-shm"):
        require(not os.path.lexists(str(file) + suffix))
    journal = Path(str(file) + "-journal")
    if os.path.lexists(journal):
        # A writer can let SQLite recover its own interrupted transaction. Never
        # unlink, replay or truncate a journal ourselves, or open a linked file.
        require(recover)
        _private_file(journal)
        with journal.open("rb") as f:
            require(f.read(8) in (b"", bytes(8), bytes.fromhex("d9d505f920a163d7")))


def _check_file(file, *, write):
    require(not file.parent.is_symlink())
    _private_file(file)
    _check_sidecars(file, recover=write)
    # Only the rollback-journal format created here is accepted. Opening a WAL
    # DB can create sidecars even on a read-only connection. Avoid recovery too.
    with file.open("rb") as f:
        header = f.read(100)
    require(header[:16] == b"SQLite format 3\0" and header[18:20] == b"\x01\x01"
            and int.from_bytes(header[68:72], "big") == APPLICATION_ID
            and int.from_bytes(header[60:64], "big") == VERSION)


@contextmanager
def _connection(file, *, write=False, new=False):
    if not new:
        _check_file(file, write=write)
    mode = "rw" if write else "ro"
    uri = file.absolute().as_uri() + "?mode=" + mode
    with closing(sqlite3.connect(uri, uri=True, timeout=2, isolation_level=None)) as db:
        db.execute("PRAGMA trusted_schema=OFF")
        db.execute("PRAGMA foreign_keys=ON")
        if not write:
            db.execute("PRAGMA query_only=ON")
        with db:
            db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            if new:
                db.execute(f"PRAGMA application_id={APPLICATION_ID}")
                db.execute(f"PRAGMA user_version={VERSION}")
                for statement in _DDL:
                    db.execute(statement)
            else:
                schema = db.execute("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL")
                require({row[0] for row in schema} == set(_DDL))
            yield db


def _fetch(db, table, key):
    # Table names, order and predicates are fixed here. All input is bound.
    where, children = _GROUPS[table]
    header = db.execute(f"SELECT * FROM {table} WHERE {where}", key).fetchone()
    if header is None:
        return None
    result = [header[len(key):]]
    for child, order in children:
        rows = db.execute(f"SELECT * FROM {child} WHERE {where} ORDER BY {order}", key)
        result.append([row[len(key):] for row in rows])
    return tuple(result)


def _put(db, table, key, data):
    if _fetch(db, table, key) == data:
        return
    # REPLACE removes exactly this header's owned rows via ON DELETE CASCADE.
    # References from other snapshots are NO ACTION and keep the same ID.
    head, *parts = data
    values = key + head
    marks = ",".join("?" for _ in values)
    db.execute(f"INSERT OR REPLACE INTO {table} VALUES ({marks})", values)
    for (child, _), rows in zip(_GROUPS[table][1], parts, strict=True):
        if rows:
            marks = ",".join("?" for _ in key + rows[0])
            db.executemany(f"INSERT INTO {child} VALUES ({marks})", (key + row for row in rows))


def _save_replay(db, scope, timeline):
    from .metrics import summaries
    game = timeline.game.copy()
    ctrl = game["control"] = game["control"].copy()
    events = [(e["id"], e["p"], e["tick"], e["side"], e["actor"], e["k"], _json(e))
              for e in ctrl.pop("events")]
    rosters = [(side, i, p["id"], p["name"], _json(p))
               for side, players in enumerate(ctrl.pop("rosters")) for i, p in enumerate(players)]
    head = (game["id"], game.get("formation"), game.get("opposition"),
            (game.get("plan") or {}).get("mentality"), _json(game))
    data = (head, events, rosters, summaries(timeline))
    rid = _digest("replay", scope, data)
    _put(db, "replays", (rid,), data)
    return rid


def _save_tracking(db, scope, record):
    meta = record.copy()
    rows = [(i, row["side"], row["id"], row["start"], _json(row["points"]))
            for i, row in enumerate(meta.pop("tracks"))]
    data = ((meta["match_id"], meta["step"], _json(meta)), rows)
    tid = _digest("tracking", scope, data)
    _put(db, "tracking_sets", (tid,), data)
    return tid


def _save(db, book):
    scope, snapshot = book.pin["scope"], book.pin["snapshot"]
    key = (scope, snapshot)
    config = book.config.copy()
    schedule = config.pop("fixtures")
    played = config.pop("matches")
    squad = book.squad.copy() if book.squad is not None else None
    players = []
    if squad is not None:
        require((squad["scope"], squad["snapshot"]) == key)
        players = [(i, p["id"], p["name"], _json(p)) for i, p in enumerate(squad.pop("players"))]
    # Bind dated readings to this generation's checksum. Older v1 headers
    # carry no readings. Keep them separate from the archived recruitment data.
    if book.observations:
        from .observations import pack
        if squad is None:
            squad = dict(book.pin, readingsOnly=True)
        squad["readings"] = pack(book.observations, config["today"])
    header = (config["today"], book.source, _json(config), _json(book.scouts),
              _json(squad), int(book.tracking is not None))
    matches = []
    tracks = book.tracking or {}
    require(tracks.keys() <= book.games.keys() and book.totals.keys() <= book.matches.keys()
            and book.appearances.keys() <= book.matches.keys())
    for i, m in enumerate(played):
        mid = m["match"]
        replay = _save_replay(db, scope, book.games[mid]) if mid in book.games else None
        tracking = _save_tracking(db, scope, tracks[mid]) if mid in tracks else None
        matches.append((mid, i, m["date"], m["opponent_id"], m["competition"], m["venue"],
                        _json(m), _json(book.totals.get(mid)), replay, tracking))
    fixtures = [(i, f["date"], f["opponent_id"], f["competition"], f["venue"],
                 int(f["played"]), f.get("match"), _json(f)) for i, f in enumerate(schedule)]
    # An appearance's player_id is local to the match. unique_id is the
    # persistent identity for comparing that player across games in this save.
    appearances = [(mid, i, int(p["player_id"]), int(p["unique_id"]),
                    p["team"], int(p["minutes"]), _json(p))
                   for mid, rows in sorted(book.appearances.items()) for i, p in enumerate(rows)]
    parts = (matches, fixtures, players, appearances)
    checksum = _digest("snapshot", key, header, parts)
    _put(db, "snapshots", key, (header + (checksum,), *parts))


def write(root, book):
    """Ingest one verified generation atomically. Never overwrite another app's file."""
    require(book.grant is None and book.pin["scope"] == book.config["scope"])
    with _ACCESS:
        _write(path(root), book)


def _write(file, book):
    require(not file.parent.is_symlink())
    file.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    if not os.path.lexists(file):
        _check_sidecars(file)
        # Build privately, then publish without clobbering a concurrent creator.
        with tempfile.TemporaryDirectory(dir=file.parent) as tmp:
            staged = Path(tmp) / file.name
            staged.touch(mode=0o600)
            with _connection(staged, write=True, new=True) as db:
                _save(db, book)
            try:
                os.link(staged, file)
                return
            except FileExistsError:
                pass
    with _connection(file, write=True) as db:
        _save(db, book)


def _load_replay(db, scope, rid):
    from .metrics import decode
    data = _fetch(db, "replays", (rid,))
    require(data and _digest("replay", scope, data) == rid)
    header, events, players, metrics = data
    game = json.loads(header[-1])
    game["control"]["events"] = [json.loads(e[-1]) for e in events]
    rosters = [[], []]
    for side, _, _, _, record in players:
        rosters[side].append(json.loads(record))
    game["control"]["rosters"] = rosters
    return game, decode(metrics)


def _load_tracking(db, scope, tid):
    data = _fetch(db, "tracking_sets", (tid,))
    require(data and _digest("tracking", scope, data) == tid)
    header, tracks = data
    meta = json.loads(header[-1])
    meta["tracks"] = [dict(side=side, id=pid, start=start, points=json.loads(points))
                      for _, side, pid, start, points in tracks]
    return meta


def _load(db, scope, snapshot):
    from .service import Book
    key = (scope, snapshot)
    data = _fetch(db, "snapshots", key)
    if data is None:
        return None
    head, matches, fixtures, players, appearances = data
    require(_digest("snapshot", key, head[:-1], data[1:]) == head[-1])
    _, source, raw, scouts, roster, has_tracking, _ = head
    config = json.loads(raw)
    require(config["scope"] == scope)
    config["fixtures"] = [json.loads(row[-1]) for row in fixtures]
    config["matches"] = []
    squad = json.loads(roster)
    observations = []
    if squad is not None:
        require((squad["scope"], squad["snapshot"]) == key)
        squad["players"] = [json.loads(row[-1]) for row in players]
        if "readings" in squad:
            from .observations import unpack
            observations = unpack(squad.pop("readings"), config["today"])
            if squad.pop("readingsOnly", False):
                require(not players)
                squad = None
    games, totals, summaries = {}, {}, {}
    tracking = {} if has_tracking else None
    for mid, _, _, _, _, _, record, stats, rid, tid in matches:
        config["matches"].append(json.loads(record))
        if (stats := json.loads(stats)) is not None:
            totals[mid] = stats
        if rid is not None:
            games[mid], summaries[mid] = _load_replay(db, scope, rid)
        if tid is not None:
            tracking[mid] = _load_tracking(db, scope, tid)
    book = Book(config, games, snapshot, source, totals, json.loads(scouts),
                tracking=tracking, squad=squad)
    book.observations = observations
    for mid, *_, record in appearances:
        book.appearances.setdefault(mid, []).append(json.loads(record))
    book.summaries = summaries
    return book


def read(root, scope, snapshot):
    """Look up one exact pin through read-only SQLite. Never guess the latest."""
    try:
        with _ACCESS, _connection(path(root)) as db:
            return _load(db, scope, snapshot)
    except (sqlite3.Error, OSError, ValueError, TypeError, KeyError, IndexError,
            OverflowError, RecursionError):
        return None
