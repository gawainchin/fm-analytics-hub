"""End-to-end checks on the generated career. Uses disposable SQLite files only."""
from base64 import b64decode
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import shutil
import subprocess
import unittest

from fm31 import appearances, service, store, tracking
from fm31.visual import visual
from fm31.visual_data import prepare
from sample_career import CLUB, IDENTITY, LEAGUE, NEXT, SCOPE, TODAY, build_book


ROOT = Path(__file__).resolve().parent
TRIO = [109, 107, 111]


def chart(kind):
    ids = [109] if kind == "player" else TRIO
    return dict(kind=kind, panels=[dict(match=8104, players=ids, end="HT"),
                                   dict(match=8104, players=ids, start="HT")])


class SampleCareer(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.book = build_book()

    def query(self, area, **kwargs):
        return self.book.query(self.book.pin, dict(area=area, **kwargs))

    def test_repeatable_isolated_generation_and_calendar(self):
        other = build_book()
        self.assertEqual(other.pin, self.book.pin)
        self.assertEqual(other.config["identity"], IDENTITY)
        self.assertEqual(other.pin["scope"], SCOPE)
        self.assertEqual(other.config["today"], TODAY)
        self.assertEqual(other.upcoming(), [NEXT])
        self.assertEqual(list(other.matches), [8101, 8102, 8103, 8104])
        self.assertEqual([other.games[mid].game["score"] for mid in other.matches],
                         [[1, 1], [0, 2], [3, 1], [2, 1]])
        self.assertTrue(all(m["date"] <= TODAY and m["played"] for m in other.matches.values()))
        other.config["identity"]["club"] = "A different team"
        self.assertEqual(self.book.config["identity"]["club"], CLUB)
        with self.assertRaises(ValueError):
            self.book.query(dict(self.book.pin, scope="demo:another"), dict(area="season"))

    def test_all_sheets_reconcile_to_rosters_and_shots(self):
        fixtures, rows = {}, []
        for mid, timeline in self.book.games.items():
            m = self.book.matches[mid]
            names = [CLUB, m["opponent"]]
            venues = names if m["venue"] == "H" else names[::-1]
            fixtures[mid] = (*venues, m["competition"])
            rows.extend(self.book.appearances[mid])
            self.assertEqual([len(s) for s in timeline.rosters], [11, 11])
            self.assertEqual(len(self.book.appearances[mid]), 22)
            for side, name in enumerate(names):
                players = [r for r in self.book.appearances[mid] if r["team"] == name]
                totals = self.book.totals[mid][side]
                self.assertEqual(sum(int(p["minutes"]) for p in players), 990)
                shots = [e for e in timeline.events if e["side"] == side and e["k"] == "shot"]
                self.assertEqual(len(shots), totals["shots"])
                self.assertEqual(sum(e["result"] == "Goal" for e in shots), totals["goals"])
                self.assertAlmostEqual(sum(e["xg"] for e in shots), totals["xG"])
                self.assertAlmostEqual(sum(float(p["xg"]) for p in players), totals["xG"])
                for field, key in (("goals", "goals"), ("shots", "shots"), ("on_target", "onTarget")):
                    self.assertEqual(sum(int(p[field]) for p in players), totals[key])
        self.assertEqual(appearances.collect(self.book, fixtures, rows), self.book.appearances)
        self.assertEqual(len(rows), 88)
        self.assertEqual(sum(len(g.events) for g in self.book.games.values()), 3310)

    def test_half_time_contrast_and_bound_evidence(self):
        report = self.query("exits", matches=[8104], split="HT")
        self.assertEqual([(w["us"]["completed"], w["us"]["attempts"],
                           w["us"]["exitThreats"], w["us"]["exitLosses"]) for w in report["windows"]],
                         [(16, 26, 6, 10), (23, 26, 1, 3)])
        references = report["evidence"]
        events = [self.book.evidence(self.book.pin, **ref)["actions"][0] for ref in references]
        self.assertEqual(sorted(bool(e.get("danger")) for e in events), [False, True])
        with self.assertRaises(ValueError):
            self.book.evidence(self.book.pin, **dict(references[0], match=8103))
        goals = [e for e in self.book.games[8104].goals if e["side"] == 0]
        self.assertEqual([(g["t"], g["n"]) for g in goals], [("54:08", "Nico Vale"), ("78:23", "Nico Vale")])
        self.assertTrue(all(self.book.games[8104].events[g["i"]-1]["n"] == "Ellis Quinn" for g in goals))

    def test_season_ids_minutes_tactics_and_readings(self):
        s = self.query("season")
        self.assertEqual(s["counts"], dict(played=4, results=4, sheets=4, plans=4, xG=4))
        self.assertEqual(s["team"]["goals"], [6, 5])
        self.assertEqual(s["team"]["xG"], [6.54, 5.52])
        self.assertEqual(self.query("season", competition=LEAGUE)["team"]["games"], 3)
        self.assertEqual(self.query("season", view="tactics")["total"], 2)
        player, = self.query("season", view="players", name="Nico Vale")["rows"]
        self.assertEqual((player["player"], player["minutes"], player["goals"]), (700109, 360, 4))
        with self.assertRaises(ValueError):
            self.query("season", view="players", player=109)
        development = self.query("season", view="development", player=700109)
        self.assertEqual((development["observations"], development["compared"]), (2, 14))
        self.assertEqual(development["detail"]["examples"], [["finishing", 15, 16], ["first_touch", 14, 15]])

    def test_all_analytics_areas_round_trip_in_the_real_store(self):
        requests = [dict(area="season", view=view) for view in ("overview", "players", "tactics", "development")]
        requests += [dict(area=area, matches=[8104]) for area in ("change", "exits", "creation", "opposition", "memory")]
        requests += [dict(area="trends", matches=list(self.book.matches)),
                     dict(area="combinations", matches=[8104], players=TRIO),
                     dict(area="spacing", matches=[8104], players=TRIO, phase="attack"),
                     dict(area="recruitment", role="runner", budget=1500000),
                     dict(area="cover", slots=[["DL", "DL"], ["DM", "DM"], ["STC", "STC"]])]
        self.assertEqual({r["area"] for r in requests}, set(self.book.catalog()["areas"]))
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.assertEqual(service.current(root).pin, self.book.pin)
            self.assertFalse(store.path(root).exists())
            indexed = service.ingest(root)
            self.assertEqual(indexed.storage, "sqlite")
            self.assertEqual(indexed.appearances, self.book.appearances)
            self.assertEqual(indexed.observations, self.book.observations)
            self.assertEqual(indexed.tracking, self.book.tracking)
            self.assertEqual(indexed.catalog(), self.book.catalog())
            for request in requests:
                with self.subTest(request=request):
                    result = indexed.query(indexed.pin, request)
                    self.assertEqual(result, self.book.query(self.book.pin, request))
                    self.assertLessEqual(len(service.compact(result).encode()), 6500)
                    if request["area"] == "memory":
                        self.assertEqual(result["coverage"], "unavailable")
                    else:
                        self.assertIn(result["coverage"], ("observed", "complete"))
            self.assertFalse((root / "notebook.sqlite3").exists())

    def test_tracking_and_visual_samples_for_both_halves(self):
        for mid, record in self.book.tracking.items():
            game = self.book.games[mid].game
            self.assertIs(tracking._validate(record, game, self.book.matches[mid]), record)
            self.assertEqual(len(record["tracks"]), 22)
            self.assertTrue(all(len(p["points"]) == 900 for p in record["tracks"]))
        p = prepare(self.book, self.book.pin, chart("player"))["panels"]
        self.assertEqual([(s["inside"], s["samples"], s["receptions"], s["shotCount"]) for s in p],
                         [(21, 450, 20, 3), (138, 450, 15, 6)])
        trio = prepare(self.book, self.book.pin, chart("trio"))["panels"]
        self.assertTrue(all(s["frontThree"] for s in trio))
        self.assertEqual([(s["pairs"][0]["near"], s["samples"]) for s in trio], [(0, 50), (9, 61)])

    @unittest.skipUnless(shutil.which("node"), "Install Node to exercise the Office review model")
    def test_office_reviews_from_the_same_timeline(self):
        script = """
const {compare} = require('./review_model.js')
const game = JSON.parse(require('fs').readFileSync(0, 'utf8'))
const result = {}
for (const [kind, subjects, key] of [['feet', [], 'Completed exits'], ['nine', [109, 107], 'Pair exchanges'],
                                    ['ten', [210], 'Shots']]) {
  const report = compare(game, {match: game.id, kind, subjects, marks: []})
  result[kind] = report.halves.map(h => h.values[key].unit)
}
console.log(JSON.stringify(result))
"""
        review = subprocess.run(["node", "-e", script], check=True, timeout=10, cwd=ROOT,
                                input=json.dumps(self.book.games[8104].game), text=True, capture_output=True)
        self.assertEqual(json.loads(review.stdout), dict(feet=[16, 23], nine=[6, 8], ten=[7, 4]))

    @unittest.skipUnless(shutil.which("node") and (ROOT / "office/node_modules/@napi-rs/canvas").is_dir(),
                         "Install the Office dependencies for PNG rendering")
    def test_png_rendering_without_exposing_position_arrays(self):
        for kind in ("player", "trio"):
            image = visual(self.book.pin, chart(kind), load=lambda: self.book)
            self.assertNotIn("error", image)
            self.assertTrue(b64decode(image["png"], validate=True).startswith(b"\x89PNG\r\n\x1a\n"))
            for panel in image["panels"]:
                self.assertFalse({"full", "teams", "received", "shots"} & panel.keys())


if __name__ == "__main__":
    unittest.main()
