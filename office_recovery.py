"""Two portable recovery copies per career. Never replace the manager's database."""
from hashlib import sha256
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from review_sqlite import _parse


def keep_copy(db: Path, scope: str, raw: str):
    decisions, _ = _parse(raw, scope)
    if not decisions:
        return  # A fresh database must not displace an existing recovery copy.
    directory = db.with_name(db.name + ".backups")
    key = sha256(scope.encode("utf-8")).hexdigest()
    latest = directory / (key + ".json")
    previous = directory / (key + ".previous.json")
    if directory.is_symlink() or latest.is_symlink() or previous.is_symlink():
        raise ValueError("Unexpected backup link")
    directory.mkdir(mode=0o700, exist_ok=True)
    data = raw.encode("utf-8")
    older = latest.read_bytes() if latest.is_file() else None
    if older == data:
        return
    with TemporaryDirectory(dir=directory) as tmp:
        def write(name, payload):
            staged = Path(tmp) / name.name
            with staged.open("xb") as f:
                os.fchmod(f.fileno(), 0o600)
                f.write(payload)
                f.flush()
                os.fsync(f.fileno())
            os.replace(staged, name)

        if older:
            try:
                _parse(older.decode("utf-8"), scope)
            except (ValueError, RecursionError):
                pass  # Do not replace a good prior copy with a damaged one.
            else:
                write(previous, older)
        write(latest, data)
