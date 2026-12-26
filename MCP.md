# Ask FM Analytics Hub from a local client

The server uses the Model Context Protocol over standard input and output (stdio). It starts with the same fictional Northbridge career as the [Office](README.md#the-managers-office). A language model is optional. Python computes the answers, including the denominators.

## Set up the server

Run these commands from the repository root. If you already installed the Office, reuse its virtual environment and skip the first and third lines.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-mcp.txt
npm --prefix office ci
```

The npm step installs the local renderer for PNGs. Text queries work without Node.js.

Register a local stdio server in your client. Use the actual absolute paths on your machine. This example uses the common `mcpServers` configuration shape. The launcher works even when the client starts in another directory.

```json
{
  "mcpServers": {
    "fm-analytics-hub": {
      "command": "/absolute/path/to/fm-analytics-hub/.venv/bin/python",
      "args": ["-B", "/absolute/path/to/fm-analytics-hub/run_mcp.py"]
    }
  }
}
```

If your client takes separate fields, use the same command and the two arguments above. To print the paths for this checkout, run `pwd` in its root. Restart the client after changing its configuration.

To check the connection without a chat client, run the integration test below. It starts a new server, discovers its tools, follows an event reference and checks the PNG when the renderer is available.

```sh
.venv/bin/python -B -m unittest -v test_public.Stdio
```

## Follow one question

Try asking your client “Compare Northbridge’s exits before and after half-time at Kingswell. Show a failed exit that led to danger, then draw Nico Vale’s two heatmaps.”

| Tool | Input | Result |
| --- | --- | --- |
| `catalog` | `{}` | Scope, snapshot, played matches, tracking coverage, available areas and filters |
| `query` | `pin` and `request` | Compact JSON with the selection, values, coverage and any evidence references |
| `evidence` | `pin` and `reference` | One roster page or the event sequence behind a result |
| `visual` | `pin` and `request` | A short caption and PNG, or a bounded error |

Call `catalog` first. Copy **only** its `scope` and `snapshot` into `pin`. Replace the placeholder below with the full returned snapshot string.

```json
{
  "pin": {"scope": "demo:northbridge", "snapshot": "<snapshot from catalog>"},
  "request": {"area": "exits", "matches": [8104], "split": "HT"}
}
```

For a sequence, pass one complete object from `evidence` in the query result as the next call’s `reference`. Keep the match, event, period, tick and tag together. If the reference is stale, call `catalog` again and repeat the query.

For a player, first look up the match roster. This reference returns the last three starters in the demo. Side 0 is Northbridge and side 1 is the opposition.

```json
{"match": 8104, "side": 0, "offset": 8}
```

Nico Vale is `109` in this replay. Use the following `request` with the same `pin` for `visual`.

```json
{
  "kind": "player",
  "panels": [
    {"match": 8104, "players": [109], "end": "HT"},
    {"match": 8104, "players": [109], "start": "HT"}
  ]
}
```

A player comparison accepts one or two panels. For a trio, use `"kind":"trio"` with three same-side players per panel and up to four panels. Verify each panel’s roster separately. [Player example](docs/vale.png) · [Trio example](docs/front-three.png)

## Other questions

Pass these objects as `request` to `query`, with the current pin.

| Manager question | Request |
| --- | --- |
| Did our chance quality change? | `{"area":"change","matches":[8104],"split":"HT"}` |
| How often did our forwards combine? | `{"area":"combinations","matches":[8104],"players":[109,107]}` |
| Did they play closer together? | `{"area":"spacing","matches":[8104],"players":[109,107,111],"phase":"attack","split":"HT"}` |
| Who generated shots? | `{"area":"creation","matches":[8104],"players":[109]}` |
| Where did the opponents threaten? | `{"area":"opposition","matches":[8104]}` |
| Did exits improve across matches? | `{"area":"trends","matches":[8101,8102,8103,8104]}` |
| What does the season look like? | `{"area":"season"}` |
| How did the opening systems compare? | `{"area":"season","view":"tactics","group":"plan"}` |
| What is Vale’s stable player ID? | `{"area":"season","view":"players","name":"Vale"}` |
| Did any of his attributes change? | `{"area":"season","view":"development","player":700109}` |
| Which forwards fit a link role? | `{"area":"recruitment","role":"link"}` |
| Who can cover a position? | `{"area":"cover","slots":[["DL","DL"],["DM","DM"]]}` |

The season player ID `700109` is distinct from the roster ID `109`. Tactical memory requires an explicit selection inside the Office. The MCP server cannot make that selection or access the notebook.

## Command-line equivalents

From the repository root, these examples use the same calculations without a client. Add `--scope` and `--snapshot` with the values from your catalog to reject a changed source between calls.

```sh
python3 -m fm31.ask catalog
python3 -m fm31.ask query '{"area":"season","view":"players","name":"Vale"}'
python3 -m fm31.ask evidence '{"match":8104,"side":0,"offset":8}'
python3 -m fm31.ask visual '{"kind":"trio","panels":[{"match":8104,"players":[109,107,111],"end":"HT"},{"match":8104,"players":[109,107,111],"start":"HT"}]}' > front-three.png
```

The last command writes binary PNG bytes to standard output and the caption to standard error. Run it after installing the Office npm dependencies. Use a fresh filename to preserve existing images.
