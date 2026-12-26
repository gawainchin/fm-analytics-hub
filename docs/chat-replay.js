// Generated from the fictional stdio server by chat_demo.py --record.
window.fmReplay = {
  "exits": {
    "trace": [
      {
        "tool": "catalog",
        "arguments": {}
      },
      {
        "tool": "query",
        "arguments": {
          "request": {
            "area": "exits",
            "matches": [
              8104
            ],
            "split": "HT"
          }
        }
      }
    ],
    "pin": {
      "scope": "demo:northbridge",
      "snapshot": "095f0e022193d04fceced5f39deb7b19d452bb5aa4f7d0695339e1a9a573a54c"
    },
    "text": "Northbridge completed 16 of 26 passes out of defence before half-time and 23 of 26 after it.",
    "note": "These passes started in the defensive third and went beyond it."
  },
  "example": {
    "trace": [
      {
        "tool": "catalog",
        "arguments": {}
      },
      {
        "tool": "query",
        "arguments": {
          "request": {
            "area": "exits",
            "matches": [
              8104
            ],
            "split": "HT"
          }
        }
      },
      {
        "tool": "evidence",
        "arguments": {
          "reference": {
            "match": 8104,
            "event": 312,
            "period": 1,
            "tick": 7941,
            "tag": "50e969e8f8fdf1200a45"
          }
        }
      }
    ],
    "pin": {
      "scope": "demo:northbridge",
      "snapshot": "095f0e022193d04fceced5f39deb7b19d452bb5aa4f7d0695339e1a9a573a54c"
    },
    "text": "At 33:05, Kingswell intercepted Leon Venn’s pass. Jay Keene then found Florian Dray, who passed to Dane Voss at 33:09.",
    "note": "The three recorded actions end with a pass, so they don’t establish a shot."
  },
  "risk": {
    "trace": [
      {
        "tool": "catalog",
        "arguments": {}
      },
      {
        "tool": "query",
        "arguments": {
          "request": {
            "area": "exits",
            "matches": [
              8104
            ],
            "split": "HT"
          }
        }
      }
    ],
    "pin": {
      "scope": "demo:northbridge",
      "snapshot": "095f0e022193d04fceced5f39deb7b19d452bb5aa4f7d0695339e1a9a573a54c"
    },
    "text": "Quick threats followed 6 of 10 lost exits before the break and 1 of 3 afterwards.",
    "note": "Kingswell won the ball within five seconds and reached the final third or shot within fifteen. This comparison cannot identify the cause."
  },
  "map": {
    "trace": [
      {
        "tool": "catalog",
        "arguments": {}
      },
      {
        "tool": "evidence",
        "arguments": {
          "reference": {
            "match": 8104,
            "side": 0,
            "offset": 0
          }
        }
      },
      {
        "tool": "evidence",
        "arguments": {
          "reference": {
            "match": 8104,
            "side": 0,
            "offset": 8
          }
        }
      },
      {
        "tool": "visual",
        "arguments": {
          "request": {
            "kind": "player",
            "panels": [
              {
                "match": 8104,
                "players": [
                  109
                ],
                "end": "HT"
              },
              {
                "match": 8104,
                "players": [
                  109
                ],
                "start": "HT"
              }
            ]
          }
        }
      }
    ],
    "pin": {
      "scope": "demo:northbridge",
      "snapshot": "095f0e022193d04fceced5f39deb7b19d452bb5aa4f7d0695339e1a9a573a54c"
    },
    "text": "Nico Vale’s positions before and after half-time.",
    "note": "Northbridge FC v Kingswell United · 2030-08-24 · 00:00–HT · Nico Vale in the box for 21/450 positions, 20 receptions and 3 shots · 450/450 usable samples, 1 repeated.\nNorthbridge FC v Kingswell United · 2030-08-24 · HT–FT · Nico Vale in the box for 138/450 positions, 15 receptions and 6 shots · 450/450 usable samples, 3 repeated.",
    "image": "vale.png"
  },
  "vale": {
    "trace": [
      {
        "tool": "catalog",
        "arguments": {}
      },
      {
        "tool": "query",
        "arguments": {
          "request": {
            "area": "season",
            "view": "players",
            "name": "Vale"
          }
        }
      }
    ],
    "pin": {
      "scope": "demo:northbridge",
      "snapshot": "095f0e022193d04fceced5f39deb7b19d452bb5aa4f7d0695339e1a9a573a54c"
    },
    "text": "Nico Vale scored 4 goals in 4 competitive games (360 minutes) from 3.66 expected goals.",
    "note": "Season to 2030-08-25. All figures are fictional."
  },
  "form": {
    "trace": [
      {
        "tool": "catalog",
        "arguments": {}
      },
      {
        "tool": "query",
        "arguments": {
          "request": {
            "area": "season"
          }
        }
      }
    ],
    "pin": {
      "scope": "demo:northbridge",
      "snapshot": "095f0e022193d04fceced5f39deb7b19d452bb5aa4f7d0695339e1a9a573a54c"
    },
    "text": "Across 4 competitive matches Northbridge have 2 wins, 1 draw and 1 loss. They scored 6 and conceded 5.",
    "note": "Season to 2030-08-25. Future fixtures are excluded."
  }
};
