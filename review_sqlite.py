"""Local review repository. Keep portable records independent of match snapshots."""
from datetime import date
import json
import re
import sqlite3


MAX_ID = 2**53 - 1  # The browser must be able to represent every ID exactly.
NOTES = "original question intent proposal before after boundary observations reason"
LIMITS = {"ten": 1, "nine": 2, "feet": 0, "manual": 0}
# ECMAScript WhiteSpace and LineTerminator, as used by String.trim().
JS_TRIM = ("\t\v\f \n\r\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006"
           "\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff")


def _require(ok, reason):
    if not ok:
        raise ValueError(reason)


def _object(pairs):
    result = dict(pairs)
    _require(len(result) == len(pairs), "Duplicate JSON field")
    return result


def _fields(record, names):
    _require(isinstance(record, dict) and record.keys() == set(names.split()),
             "Invalid review record fields")


def _id(n):
    return type(n) is int and 0 < n <= MAX_ID


def _text(s):
    # The Office limits text by JavaScript string length (UTF-16 code units).
    return isinstance(s, str) and len(s.encode("utf-16-le")) <= 4000


def _nonempty(s):
    return _text(s) and bool(s.strip(JS_TRIM))


def _decision(r):
    _fields(r, "id rev match kind subjects status verdict marks " + NOTES)
    _require(isinstance(r["id"], str) and re.fullmatch(r"[a-zA-Z0-9-]{1,64}", r["id"])
             and _id(r["rev"]) and _id(r["match"]), "Invalid decision identity")
    kind, subjects = r["kind"], r["subjects"]
    _require(isinstance(kind, str) and kind in LIMITS and isinstance(subjects, list)
             and len(subjects) <= LIMITS[kind] and all(map(_id, subjects))
             and len(set(subjects)) == len(subjects), "Invalid decision subjects")
    _require(r["status"] in ("confirmed", "unknown", "unchanged")
             and r["verdict"] in ("", "Keep", "Adjust", "Test again", "Inconclusive")
             and all(_text(r[k]) for k in NOTES.split())
             and _nonempty(r["question"]) and _nonempty(r["original"]), "Invalid notes")
    if r["status"] == "confirmed":
        _require(all(_nonempty(r[k]) for k in ("before", "after", "boundary")),
                 "Missing confirmed change details")
    _require(isinstance(r["marks"], list), "Invalid observations")
    for m in r["marks"]:
        _fields(m, "p event metric actor side tick answer")
        _require(type(m["p"]) is int and m["p"] in (1, 2)
                 and type(m["side"]) is int and m["side"] in (0, 1)
                 and type(m["tick"]) is int and 0 <= m["tick"] <= MAX_ID
                 and _id(m["event"]) and _id(m["actor"]) and m["metric"] == "receptions"
                 and m["answer"] in ("Yes", "No", "Unclear"), "Invalid observation")


def _fixture_key(f):
    _fields(f, "fid team venue date competition")
    _require((f["fid"] is None or _id(f["fid"])) and _id(f["team"])
             and f["venue"] in ("H", "A", "N") and _text(f["competition"])
             and _text(f["date"]) and date.fromisoformat(f["date"]).isoformat() == f["date"],
             "Invalid fixture")
    # Match review_store.js even when a fixture with a stable ID is rescheduled.
    return json.dumps(["fixture", f["fid"]] if f["fid"] else
                      [f["team"], f["venue"], f["date"], f["competition"]])


def _parse(raw, scope):
    _require(isinstance(raw, str), "Expected a JSON string")
    try:
        data = json.loads(raw, object_pairs_hook=_object)
    except RecursionError as exc:
        raise ValueError("Excessive nesting") from exc
    _fields(data, "version scope decisions followups")
    _require(type(data["version"]) is int and data["version"] in (1, 2)
             and data["scope"] == scope and isinstance(data["decisions"], list)
             and isinstance(data["followups"], list), "Wrong version, scope or record lists")
    decisions, followups = {}, {}
    for r in data["decisions"]:
        _decision(r)
        _require(r["id"] not in decisions, "Duplicate decision")
        decisions[r["id"]] = r
    has_findings = False
    for f in data["followups"]:
        fields = "parent fixture check player match rev status"
        if isinstance(f, dict) and "finding" in f:
            fields += " finding"
            _require(data["version"] == 2 and _nonempty(f["finding"]) and _id(f.get("match")),
                     "A finding requires a played match and a v2 backup")
            has_findings = True
        _fields(f, fields)
        _require(isinstance(f["parent"], str) and f["parent"] in decisions
                 and _nonempty(f["check"]) and _text(f["player"]) and _id(f["rev"])
                 and (f["match"] is None or _id(f["match"]))
                 and f["status"] == ("planned" if f["match"] is None else "played"),
                 "Invalid follow-up or missing parent")
        key = (f["parent"], _fixture_key(f["fixture"]))
        _require(key not in followups, "Duplicate follow-up")
        followups[key] = f
    _require(data["version"] == 1 or has_findings, "A v2 backup must contain a finding")
    return decisions, followups


class ReviewConflict(ValueError):
    """The stored follow-up has changed since the editor opened it."""


class ReviewRepository:
    """One explicitly selected career and branch per instance."""

    def __init__(self, path, scope):
        _require(_nonempty(scope) and scope == scope.strip(), "Invalid career scope")
        self.scope = scope
        self._db = sqlite3.connect(path)
        try:
            self._db.executescript("""
                PRAGMA foreign_keys = ON;
                BEGIN IMMEDIATE;
                CREATE TABLE IF NOT EXISTS review_decisions (
                    seq INTEGER PRIMARY KEY, scope TEXT NOT NULL, id TEXT NOT NULL,
                    record TEXT NOT NULL, UNIQUE(scope, id)
                );
                CREATE TABLE IF NOT EXISTS review_followups (
                    seq INTEGER PRIMARY KEY, scope TEXT NOT NULL, parent TEXT NOT NULL,
                    target TEXT NOT NULL, record TEXT NOT NULL, UNIQUE(scope, parent, target),
                    FOREIGN KEY(scope, parent) REFERENCES review_decisions(scope, id)
                );
                COMMIT;
            """)
        except sqlite3.Error:
            self.close()
            raise

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.close()

    def close(self):
        self._db.close()

    def preview(self, raw_json):
        return self._import(raw_json, apply=False)

    def import_json(self, raw_json):
        return self._import(raw_json, apply=True)

    def _import(self, raw_json, apply):
        decisions, followups = _parse(raw_json, self.scope)
        with self._db as db:
            # Recalculate conflicts under the write lock, even after a preview.
            if apply:
                db.execute("BEGIN IMMEDIATE")
            existing = {row[0] for row in db.execute(
                "SELECT id FROM review_decisions WHERE scope=?", (self.scope,))}
            fresh = [(self.scope, k, json.dumps(v)) for k, v in decisions.items()
                     if k not in existing]
            children = [(self.scope, p, k, json.dumps(v)) for (p, k), v in followups.items()
                        if p not in existing]
            if apply:
                db.executemany("INSERT INTO review_decisions(scope,id,record) VALUES(?,?,?)", fresh)
                db.executemany("INSERT INTO review_followups(scope,parent,target,record) VALUES(?,?,?,?)",
                               children)
            return dict(decisions=len(fresh), followups=len(children),
                        conflicts=len(decisions) - len(fresh))

    def export_json(self):
        with self._db as db:
            db.execute("BEGIN")
            data = dict(version=1, scope=self.scope)
            for key in ("decisions", "followups"):
                rows = db.execute(f"SELECT record FROM review_{key} WHERE scope=? ORDER BY seq",
                                  (self.scope,))
                data[key] = [json.loads(row[0]) for row in rows]
            if any("finding" in f for f in data["followups"]):
                data["version"] = 2
            return json.dumps(data, ensure_ascii=False, indent=2)

    def update_check(self, parent, fixture, check, expected_rev):
        return self._edit(parent, fixture, check, expected_rev, match=None)

    def save_finding(self, parent, fixture, match, text, expected_rev):
        _require(_id(match), "A finding requires a played match")
        return self._edit(parent, fixture, text, expected_rev, match=match)

    def _edit(self, parent, fixture, text, expected_rev, *, match):
        _require(_nonempty(parent) and _nonempty(text) and _id(expected_rev)
                 and expected_rev < MAX_ID, "Invalid follow-up edit")
        key = self.scope, parent, _fixture_key(fixture)
        with self._db as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT record FROM review_followups WHERE scope=? AND parent=? AND target=?",
                             key).fetchone()
            if row is None:
                raise ReviewConflict("Follow-up unavailable. Reopen the notebook.")
            item = json.loads(row[0])
            if item["fixture"] != fixture or item["rev"] != expected_rev:
                raise ReviewConflict("Fixture or revision changed. Reopen the follow-up.")
            if match is None:
                if item["status"] == "played":
                    raise ReviewConflict("The original check is locked after the match.")
                item["check"] = text
            else:
                if item["match"] is not None and item["match"] != match:
                    raise ReviewConflict("The follow-up is linked to another match.")
                item.update(finding=text, match=match, status="played")
            item["rev"] += 1
            db.execute("UPDATE review_followups SET record=? WHERE scope=? AND parent=? AND target=?",
                       (json.dumps(item), *key))
            return item
