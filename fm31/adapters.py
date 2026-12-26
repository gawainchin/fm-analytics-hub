"""Transport-independent dispatch. Local client inputs never select file names."""
from .service import current, compact
from .events import require


# Only these fixed public hints may cross the boundary. Keep paths, exception
# traces, caller-supplied field names and private notebook values out of errors.
STALE_PIN = "The career or report changed. Reload the catalog and use its new pin."
SOURCE_ERROR = "Cannot verify the local report. Restart the demo and run catalog again."
ERRORS = {
    "Invalid season": ("invalid_selection", "Use the July starting year as a number, up to the current season."),
    "Invalid season dates": ("invalid_range", "Use inclusive YYYY-MM-DD dates within the selected July–June season, up to the save date."),
    "Invalid season competition": ("invalid_selection", "Choose competitive, all or a competition from a played fixture."),
    "Invalid season view": ("invalid_selection", "Choose overview, players, tactics or development."),
    "Invalid season rank": ("invalid_selection", "Use non-negative whole minutes and sort by minutes, goals, assists, shots, rating, xG, npxG or xG90."),
    "Invalid season page": ("invalid_selection", "Use the next offset from this report, or start at zero."),
    "Invalid season grouping": ("invalid_selection", "Group opening tactics by plan or opposition."),
    "Invalid season name": ("invalid_selection", "Search with 1–80 characters before selecting a player."),
    "Unknown season player": ("invalid_selection", "Look up a stable player ID in this season view. Match roster IDs apply to a single match."),
    "Wrong career, branch or stale snapshot": ("stale_pin", STALE_PIN),
    "Unknown area": ("invalid_area", "Choose an area listed in the catalog."),
    "Unsupported filter": ("unsupported_filter", "Use only the filters listed for this area in the catalog."),
    "Empty or reversed window": ("invalid_range", "The start must come before the end."),
    "Split must be inside the selected time range": ("invalid_range", "Split must be inside the selected time range. Change it or clear the split."),
    "Clock outside selected period": ("invalid_range", "This time is outside the selected half. Use HT, FT or a time in that half."),
    "Use HT, FT or [period@]MM:SS": ("invalid_range", "Enter HT, FT or MM:SS. Use 1@46:00 for first-half stoppage time."),
    "Invalid score state": ("invalid_selection", "Choose all, level, ahead or behind for our team."),
    "Invalid phase": ("invalid_selection", "Choose all, attack, defend or recovery."),
    "Invalid side": ("invalid_selection", "Choose side 0 for our team or 1 for the opponent."),
    "Three players required": ("invalid_selection", "Choose three players from the same match and team."),
    "Two or three players required": ("invalid_selection", "Choose two or three players from the same match and team."),
    "Player not on selected side": ("invalid_selection", "Choose distinct players from this match and team. Check the roster with evidence."),
    "Unverified match": ("invalid_selection", "Choose distinct verified match IDs from the current career."),
    "Multiple meetings. Use match IDs": ("invalid_selection", "Multiple meetings found. Use match IDs."),
    "Match-local player IDs cannot cross matches": ("invalid_selection", "Compare up to four matches. Player filters require one match."),
    "Stale reference": ("stale_reference", "Repeat the query and use the complete event reference it returns."),
    "Stale event": ("stale_reference", "Repeat the query and use its new event reference."),
    "Narrow the selection": ("result_too_large", "Select fewer matches or a shorter period."),
}
SELECTION_HINTS = {
    "cover": 'Supply 1–11 in/out position pairs in slots, for example [["DL","DL"]].',
    "recruitment": "Choose physical, link or runner. Check the age range and non-negative fee budget.",
    "memory": "Choose one to five matches. Only the local Office can grant selected reviews.",
}


def problem(code, message):
    return {"code":code, "error":message}


def execute(op, args, load=current):
    try:
        if not isinstance(args,dict) or len(compact(args).encode())>3072:
            return problem("invalid_request","Use a JSON object no larger than 3072 bytes.")
    except (ValueError,TypeError,RecursionError,OverflowError):
        return problem("invalid_request","Check the JSON input.")
    try:
        b=load()
    except (OSError,KeyError,ValueError,TypeError,IndexError,OverflowError,RecursionError):
        return problem("unavailable_source",SOURCE_ERROR)
    try:
        if op=="catalog" and not args:
            data=b.catalog()
        elif op=="query" and set(args)=={"pin","request"}:
            data=b.query(args["pin"],args["request"])
        elif op=="evidence" and set(args)=={"pin","reference"}:
            data=b.evidence(args["pin"],**args["reference"])
        else:
            return problem("invalid_request","Check the operation and its required fields.")
        require(len(compact(data).encode())<=7000, "Narrow the selection")
        return data
    except (OSError,KeyError,ValueError,TypeError,IndexError,OverflowError,RecursionError) as exc:
        if isinstance(exc,ValueError) and str(exc) in ERRORS:
            return problem(*ERRORS[str(exc)])
        if op=="evidence":
            return problem("invalid_reference","Use a complete event reference or a roster match and side. Check the page offset.")
        request=args.get("request")
        area=request.get("area") if isinstance(request,dict) else None
        hint=SELECTION_HINTS.get(area) if isinstance(area,str) else None
        return problem("invalid_selection",hint or "Check match IDs, player IDs and the filters listed for this area.")


def http_problem(result):
    from fastapi.responses import JSONResponse
    code=result["code"]
    status=409 if code in {"stale_pin","stale_reference","unavailable_source"} else 400
    return JSONResponse({"detail":result["error"],"code":code},status_code=status)
