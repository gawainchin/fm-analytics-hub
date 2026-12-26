"""Match records are historical observations. They cannot establish current availability."""
from collections import defaultdict

# Only football fields from the verified export. Never copy arbitrary extra CSV columns.
COLUMNS = ("match_id competition home away team player_id unique_id player starter minutes "
           "entered_minute left_minute rating player_of_match goals assists shots on_target "
           "xg npxg xa_inferred passes_completed passes_attempted distance_km saves xg_faced").split()


def _valid(rows, fixture, timeline, club):
    home, away, competition = fixture
    seen, people, teams = set(), set(), set()
    for row in rows:
        if ((row["home"], row["away"], row["competition"]) != fixture or
                row["team"] not in (home, away) or not row["player"]):
            return False
        side = int(row["team"] != club)
        pid, uid = int(row["player_id"]), int(row["unique_id"])
        on, off = int(row["entered_minute"]), int(row["left_minute"])
        if (pid <= 0 or uid <= 0 or (side,pid) in seen or uid in people or
                not 0 <= on <= off or int(row["minutes"]) != off - on):
            return False
        if timeline and timeline.rosters[side].get(pid, {}).get("name") != row["player"]:
            return False
        teams.add(side)
        seen.add((side,pid))
        people.add(uid)
    return teams == {0,1}


def collect(book, fixtures, rows):
    """Require the same checked home/away pair as the team totals, per match."""
    grouped = defaultdict(list)
    for row in rows:
        grouped[row.get("match_id")].append(row)
    result = {}
    for mid, fixture in fixtures.items():
        try:
            players = [{key: r[key] for key in COLUMNS} for r in grouped[str(mid)]]
            if _valid(players, fixture, book.games.get(mid), book.config["identity"]["club"]):
                result[mid] = players
        except (ValueError, TypeError, KeyError, OverflowError):
            # One incomplete export must not remove the verified event analysis.
            continue
    return result
