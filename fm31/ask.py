"""Read-only CLI for one bounded Project FM analytics operation."""
import argparse
import base64
import json
import sys

from review_sqlite import _object
from .adapters import execute, STALE_PIN, SOURCE_ERROR
from .service import compact, current


def main(argv=None):
    cli = argparse.ArgumentParser(
        prog="python -B -m fm31.ask", allow_abbrev=False,
        description="Explore the fictional Northbridge career. No notebook or network.",
        epilog='Use catalog first, then query \'{"area":"exits","matches":[8104]}\'. '
               'Pass one returned reference to evidence as JSON. '
               'Use --scope and --snapshot from catalog to reject changes between calls.')
    cli.add_argument("operation", choices=("catalog", "query", "evidence", "visual"))
    cli.add_argument("payload", nargs="?", metavar="JSON", help="Query, reference or visual request. Redirect visual stdout to a PNG.")
    cli.add_argument("--scope", help="Require this active career and branch")
    cli.add_argument("--snapshot", help="Require this active snapshot")
    args = cli.parse_args(argv)
    if (args.operation == "catalog") != (args.payload is None):
        cli.error("catalog takes no JSON. query and evidence require one JSON object.")
    try:
        if args.payload is not None:
            if len(args.payload.encode()) > 3072:
                raise ValueError
            payload = json.loads(args.payload, object_pairs_hook=_object)
            if not isinstance(payload, dict):
                raise ValueError
        try:
            book = current()
        except (OSError, ValueError, TypeError, KeyError, IndexError, OverflowError, RecursionError):
            print(compact({"error":SOURCE_ERROR}), file=sys.stderr)
            return 1
        if book.grant is not None:
            raise ValueError
        pin = dict(book.pin)
        if args.scope is not None:
            pin["scope"] = args.scope
        if args.snapshot is not None:
            pin["snapshot"] = args.snapshot
        if pin != book.pin:
            print(compact({"error":STALE_PIN}), file=sys.stderr)
            return 1
        if args.operation == "visual":
            from .visual import visual
            if sys.stdout.isatty():
                print(compact({"error":"Redirect visual output to a PNG file."}), file=sys.stderr)
                return 1
            result = visual(pin, payload, load=current)
            if "error" in result:
                print(compact({"error":result["error"]}), file=sys.stderr)
                return 1
            sys.stdout.buffer.write(base64.b64decode(result["png"],validate=True))
            print(result["caption"],file=sys.stderr)
            return 0
        params = {}
        if args.operation != "catalog":
            field = "request" if args.operation == "query" else "reference"
            params = {"pin": pin, field: payload}
        # Pin and execute against the same validated in-memory source.
        result = execute(args.operation, params, load=lambda: book)
    except (OSError, ValueError, TypeError, KeyError, IndexError, OverflowError, RecursionError):
        result = {"error": "Use a bounded JSON object without duplicate fields on a read-only snapshot."}
    if "error" in result:
        print(compact({"error":result["error"]}), file=sys.stderr)
        return 1
    print(compact(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
