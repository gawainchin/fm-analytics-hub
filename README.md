# FM Analytics Hub

**Go beyond the Data Hub.** FM Analytics Hub is a local match-analysis companion for Football Manager. See where your forwards played, trace a goal back through the build-up and save a tactical question for the next match.

[**Explore the interactive match report**](https://gawainchin.github.io/fm-analytics-hub/) · [Download the offline report](https://github.com/gawainchin/fm-analytics-hub/releases/download/v3.2.4/fm-analytics-hub-3.2.4-offline-report.zip) · [Set up MCP](MCP.md)

[**▶ Watch the 30-second introduction**](https://gawainchin.github.io/fm-analytics-hub/#video) · [Open the MP4 (4.9 MB)](https://gawainchin.github.io/fm-analytics-hub/FM-Analytics-Hub-Intro.mp4)

[![Watch the FM Analytics Hub introduction. Follow Northbridge’s 2–1 comeback through pass maps, player heatmaps and the winning goal.](docs/FM-Analytics-Hub-Cover.jpg)](https://gawainchin.github.io/fm-analytics-hub/#video)

The **3.2.4 public edition** runs on a fictional Northbridge FC career. It includes the analytics engine, local web app, SQLite storage, PNG renderer and read-only tools. You can run it without a game installation or AI account. This edition cannot open your own `.fm` save or replay files.

## Try it

| What you want to do | Where to start |
| --- | --- |
| Compare the two halves in your browser | [Open the interactive report](https://gawainchin.github.io/fm-analytics-hub/). Try **Front three**, then step through **Goals**. |
| Run the analysis with Python alone | [Command-line demo](#command-line-demo) |
| Review a match and save a plan | [The Manager’s Office](#the-managers-office) |
| Ask questions from a local MCP client | [Setup and example requests](MCP.md) |
| Inspect the calculations or run the tests | [Architecture and verification](DEVELOPMENT.md) |

### Command-line demo

Use Git and Python 3.11 or later. The text reports use the standard library.

```sh
git clone https://github.com/gawainchin/fm-analytics-hub.git
cd fm-analytics-hub
python3 -m fm31.ask catalog
python3 -m fm31.ask query '{"area":"exits","matches":[8104],"split":"HT"}'
```

Look for `windows[0].us` and `windows[1].us` in the JSON. Northbridge attempted 26 passes out of their own third in each half.

| Kingswell United away | First half | Second half |
| --- | ---: | ---: |
| Completed exits | 16/26 | 23/26 |
| Quick threats after exit losses | 6/10 | 1/3 |
| [Nico Vale in the penalty area](docs/vale.png) | 21/450 positions | 138/450 positions |
| [Vale and Quinn within eight metres](docs/front-three.png) | 0/50 shared samples | 9/61 shared samples |

A quick threat means the opponent took over within five seconds and reached the final third or shot within fifteen. The last row compares simultaneous positions during selected attacking passages. The two halves show what changed. They cannot establish which instruction caused it.

### The Manager’s Office

From the checkout above, use a macOS or Linux terminal with Python 3.11+, Node.js 20+ and npm. The first installation downloads dependencies. Analysis runs locally afterwards.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-office.txt
npm --prefix office ci
npm --prefix office run build
.venv/bin/python office_server.py
```

The app opens at [127.0.0.1:27218](http://127.0.0.1:27218/). Use Ctrl+C in the terminal to stop it. To start it again, run the final command.

![Northbridge FC’s Office showing the inbox, build-up comparison, player ratings and next fixture.](docs/office.png)

1. Open **Review the evidence** in the build-up message. Compare failed exits with the threats that followed them.
2. Choose a verdict and save a check for the Harbourside fixture. Reopen **Match plans** to see it. The fixture is still in the future.
3. In **Analytics**, open **Match visuals** for player and front-three maps. Under **Season**, compare four results, 88 player appearances across both teams, opening tactics and two dated squad readings.

## Data and privacy

- [The sample generator](sample_career.py) creates all matches, players and positions. Fixed starting elevens, six-second tracking samples and invented shot values make the comparison repeatable.
- The Office binds to IPv4 loopback. Its analytics index and notebook are separate files under `.local/`. Download a copy from **Notebook** before moving the checkout. Keep the notebook, backups and exports private.
- The command line and MCP tools do not read notebook entries. The Office can include specific reviews when you select them. An external chat client may transmit its own conversation and tool results to its provider.
- The [public page](docs/) contains a static fictional report. The offline ZIP contains that same page. Extract it and open `index.html` with the other files alongside it.

Independent fan project. FM Analytics Hub is unaffiliated with Sports Interactive or SEGA. The [Archivo font licence](docs/fonts/OFL.txt) applies to the bundled typeface. No general software licence has been granted for this release.
