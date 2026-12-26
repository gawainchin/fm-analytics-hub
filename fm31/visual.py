"""On-demand local PNG delivery. No network, file selection or client-supplied coordinates."""
import base64
import hashlib
from pathlib import Path
import shutil
import subprocess
from threading import BoundedSemaphore

from .adapters import problem, SOURCE_ERROR, STALE_PIN
from .service import BASE, compact, current
from .visual_data import prepare, VisualError

RENDERER = BASE / "office" / "render-match.cjs"
SLOTS = BoundedSemaphore(2)
INVALID = (ValueError, KeyError, TypeError, IndexError, OverflowError, RecursionError, OSError)
RAW = {"full", "teams", "received", "shots"}


def _render(data):
    # Finder-launched Office may not inherit the interactive shell's Homebrew PATH.
    node = shutil.which("node") or next((p for p in ("/opt/homebrew/bin/node", "/usr/local/bin/node")
                                         if Path(p).is_file()), None)
    if not node:
        raise OSError("Missing local renderer")
    raw = subprocess.run([node, str(RENDERER)], cwd=BASE, input=compact(data).encode(),
                         stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                         timeout=12, check=True).stdout
    if not raw.startswith(b"\x89PNG\r\n\x1a\n") or len(raw)>5_000_000:
        raise OSError("Invalid image")
    return base64.b64encode(raw).decode("ascii")


def describe(panel):
    p = panel
    start = f'{p["team"]} v {p["opponent"]} · {p["date"]} · {p["start"]}–{p["end"]}'
    samples = f'{p["samples"]}/{p["expectedSamples"]} usable samples, {p["repeatedSamples"]} repeated'
    if "pairs" in p:
        pair = p["pairs"][0]
        detail = (f'{p["players"][0]} and {p["players"][1]} within 8 m in '
                  f'{pair["near"]}/{p["samples"]} shared samples, median {pair["median"]:.1f} m')
    else:
        shots = p["shotCount"]
        detail = (f'{p["players"][0]} in the box for {p["inside"]}/{p["samples"]} positions, '
                  f'{p["receptions"]} receptions and {shots} shot{"s" if shots!=1 else ""}')
        lost = p["missingReceptions"] + p["missingShots"]
        if lost:
            detail += f' ({lost} without locations)'
    return f'{start} · {detail} · {samples}.'


def visual(pin, request, load=current):
    """Short public metadata plus a PNG. Ordinary queries never render or include an image."""
    try:
        if not isinstance(pin,dict) or not isinstance(request,dict) or len(compact([pin,request]).encode())>3000:
            return problem("invalid_request","Use a pin and one bounded visual request.")
        book = load()
        if pin != book.pin:
            return problem("stale_pin",STALE_PIN)
        data = prepare(book,pin,request)
    except VisualError as exc:
        return problem("invalid_visual",str(exc))
    except INVALID:
        return problem("unavailable_source",SOURCE_ERROR)
    if not SLOTS.acquire(timeout=1):
        return problem("renderer_busy","Two charts are being drawn. Try again in a moment.")
    try:
        png = _render(data)
    except (OSError,subprocess.SubprocessError,ValueError):
        return problem("renderer_unavailable","The local chart renderer is unavailable. Check the Office installation and retry.")
    finally:
        SLOTS.release()
    try:
        if load().pin != pin:
            return problem("stale_pin",STALE_PIN)
    except INVALID:
        return problem("unavailable_source",SOURCE_ERROR)
    panels = [{k:v for k,v in p.items() if k not in RAW} for p in data["panels"]]
    name = "player-heatmap" if data["kind"]=="player" else (
        "front-three" if all(p["frontThree"] for p in panels) else "trio-spacing")
    token = hashlib.sha256(compact([pin,request]).encode()).hexdigest()[:10]
    return dict(pin,kind=data["kind"],side=data["side"],asOf=data["asOf"],panels=panels,
                filename=f'fm-{name}-{data["asOf"]}-{token}.png',png=png,
                caption="\n".join(describe(p) for p in panels))
