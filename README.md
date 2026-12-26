# <img src="docs/mark.svg" alt="" width="36" height="36"> FM Analytics Hub

Northbridge are 1–0 down at half-time. Nico Vale has had three shots. Do you take him off?

[**Explore the match report**](https://gawainchin.github.io/fm-analytics-hub/) · [Trace both goals](https://gawainchin.github.io/fm-analytics-hub/#goals) · [Watch Vale’s second half (30s)](https://gawainchin.github.io/fm-analytics-hub/#video)

FM Analytics Hub puts the two halves of a Football Manager match side by side. **The browser demo uses a fictional club.** You can explore Northbridge’s match without installing anything. The demo can’t open your own saves or replays.

[**Compare the four skins**](#choose-a-skin) · [Try Pixel](https://gawainchin.github.io/fm-analytics-hub/?skin=pixel) · [Open Football Annual](https://gawainchin.github.io/fm-analytics-hub/?skin=annual)

## Kingswell United 1–2 Northbridge FC

Vale stayed on and scored twice. He received five fewer passes after half-time but took twice as many shots. Where did he find the space?

[![Nico Vale’s first and second halves. His share of recorded positions in the box rose from 5% to 31%.](docs/preview.png)](https://gawainchin.github.io/fm-analytics-hub/)

| What changed? | First half | Second half |
| --- | ---: | ---: |
| [Passes Vale received](https://gawainchin.github.io/fm-analytics-hub/#heatmaps) | 20 | 15 |
| Vale’s shots | 3 | 6 |
| [Vale’s recorded positions inside the box](docs/vale.png) | 21/450 | 138/450 |
| [Median distance between Vale and Quinn](https://gawainchin.github.io/fm-analytics-hub/#front-three) | 18.8 m | 12.0 m |
| [Completed passes out of defence](https://gawainchin.github.io/fm-analytics-hub/#build-up) | 16/26 | 23/26 |

[Follow the equaliser and winner](https://gawainchin.github.io/fm-analytics-hub/#goals) pass by pass. Ellis Quinn supplied both assists. Compare where he played the final ball at 54:05 and 78:20.

Northbridge asked for shorter passes and narrower wingers at the break. The comparison shows how the match changed. It cannot isolate the effect of either instruction. The spacing figures use shared samples during selected attacking passages.

[Open the full heatmaps](docs/vale.png) · [Compare the front three](docs/front-three.png) · [Download the offline report](https://github.com/gawainchin/fm-analytics-hub/releases/download/v3.2.4/fm-analytics-hub-3.2.4-offline-report.zip)

## Choose a skin

Use **Skin** in the Office header, in an open review or on the [match report](https://gawainchin.github.io/fm-analytics-hub/). Try the same comeback in four styles.

| Open the report | What changes | Office preview |
| --- | --- | --- |
| [FM Classic](https://gawainchin.github.io/fm-analytics-hub/?skin=fm) | The default navy desk with a blue club rail and a match inbox | [Office](docs/office.png) |
| [Classic CM](https://gawainchin.github.io/fm-analytics-hub/?skin=cm) | Compact tables, green backgrounds and yellow highlights | [Office](docs/office-cm.png) |
| [Pixel](https://gawainchin.github.io/fm-analytics-hub/?skin=pixel) | Pixel shirts, floodlights and a stadium scoreboard | [Office](docs/office-pixel.png) |
| [Football Annual](https://gawainchin.github.io/fm-analytics-hub/?skin=annual) | Print-style headlines, cream paper and an illustrated match story | [Office](docs/office-annual.png) |

[![The four Northbridge Office skins](docs/skins.png)](docs/skins.png)

See all four skins in the [match review](https://gawainchin.github.io/fm-analytics-hub/#video) and the [guided MCP chat](https://gawainchin.github.io/fm-analytics-hub/#mcp-video). Each film lasts 30 seconds.

Switching keeps your current report and any unsaved review in place. Only the appearance is remembered in browser storage. The Office and GitHub Pages remember separate choices. If storage is disabled, you can still switch for the current page. The earlier offline archive retains its original appearance.

## The Manager’s Office

Would you keep the wingers narrow against Harbourside? Review the evidence in your inbox, save your decision and check it before the next fixture. The local Office also includes four results, player ratings, starting tactics and a private notebook.

To try it, use Git, Python 3.11+, Node.js 20+ and npm on macOS or Linux. The first installation downloads dependencies. Analysis runs locally afterwards.

```sh
git clone https://github.com/gawainchin/fm-analytics-hub.git
cd fm-analytics-hub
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

## Chat with the analyst

[Try the recorded conversation](https://gawainchin.github.io/fm-analytics-hub/chat.html) · [Watch the MCP walkthrough](https://gawainchin.github.io/fm-analytics-hub/#mcp-video) · [Connect your own client](MCP.md)

**You** — Did we play out better after half-time?

**Analyst** — Northbridge completed 16 of 26 passes out of defence before half-time and 23 of 26 after it.

**You** — Show me a failed pass from that match.

**Analyst** — At 33:05, Kingswell intercepted Leon Venn’s pass. Jay Keene then found Florian Dray, who passed to Dane Voss at 33:09.

Expand **MCP · catalog → query → evidence** under the reply to see which match event the analyst checked. The sequence ends with a pass. It doesn’t tell us whether Kingswell got a shot away.

The video shows the local guided chat. The [browser replay](https://gawainchin.github.io/fm-analytics-hub/chat.html) uses six recorded MCP answers. Your typing stays in the tab.

For **live MCP calls**, run these commands from the checkout with Python 3.11+ and Node.js 20+ for the PNG renderer.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-mcp.txt
npm --prefix office ci
.venv/bin/python -B chat_demo.py
```

Open [the local chat](http://127.0.0.1:27219/). The **Live MCP** indicator means the client has connected to the local stdio server. This guided demo recognises six question types, including follow-ups. It uses Python calculations and templates without an AI key. For broader questions, [connect your own MCP client](MCP.md). Stop the local demo with Ctrl+C.

## Command-line demo

Use Git and Python 3.11 or later. The text reports use the standard library.

```sh
git clone https://github.com/gawainchin/fm-analytics-hub.git
cd fm-analytics-hub
python3 -m fm31.ask catalog
python3 -m fm31.ask query '{"area":"exits","matches":[8104],"split":"HT"}'
```

Look for `windows[0].us` and `windows[1].us`. Northbridge attempted 26 passes out of their own third in each half. See the [developer guide](DEVELOPMENT.md) for the calculations and tests.

## Data and privacy

- [The sample generator](sample_career.py) creates all matches, players and positions. Fixed starting elevens, six-second tracking samples and invented shot values make the comparison repeatable.
- The Office binds to IPv4 loopback. Its analytics index and notebook are separate files under `.local/`. Download a copy from **Notebook** before moving the checkout. Keep the notebook, backups and exports private.
- The command line and MCP tools do not read notebook entries. The Office can include specific reviews when you select them. An external chat client may transmit its own conversation and tool results to its provider.
- The [public page](docs/) contains a static fictional report. The offline ZIP contains that same page. Extract it and open `index.html` with the other files alongside it.

Independent fan project. FM Analytics Hub is unaffiliated with Sports Interactive or SEGA. The [Archivo font licence](docs/fonts/OFL.txt) applies to the bundled typeface. No general software licence has been granted for this release.
