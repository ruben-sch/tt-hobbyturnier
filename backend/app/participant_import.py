"""
Reading registrations from a CSV file: a hand-made list or the download of the registration
form's Google Sheet (Datei > Herunterladen > CSV).

Without a header row the columns are fixed: Teamname;Spieler 1;Spieler 2 for 2er-Teams, the
player's name first in an Einzelturnier. With a header row (e.g. Zeitstempel, Vorname, Nachname,
Geburtsdatum, Geschlecht, E-Mail …) the columns are found by name and the rest is ignored.
Pure, no DB.
"""
import csv
import io
from typing import Dict, List, Optional

# A first cell like these marks a header row of the fixed layout
FIXED_HEADER_CELLS = {"team", "mannschaft", "teamname", "spieler", "name", "teilnehmer"}

# Columns about someone else than the player, e.g. "Name der/des Erziehungsberechtigten" in the
# mini registration form: never the player's name
NOT_THE_PLAYER = ("erziehungsberechtigt", "sorgeberechtigt", "eltern", "mutter", "vater", "ansprechp", "kontakt")


def _column_kind(header: str) -> Optional[str]:
    h = header.strip().lower()
    if any(word in h for word in NOT_THE_PLAYER):
        return None
    if "geburt" in h:
        return "birth_date"
    if "geschlecht" in h:
        return "gender"
    if "vorname" in h:
        return "first_name"
    if "nachname" in h or "familienname" in h:  # also "Vor- und Nachname", read as one name
        return "last_name"
    if "spieler 2" in h or "spieler2" in h:
        return "player2"
    if "spieler 1" in h or "spieler1" in h:
        return "player1"
    if h in ("name", "spieler", "teilnehmer", "teilnehmerin") or h.startswith("name "):
        return "name"
    if h in ("team", "teamname", "mannschaft"):
        return "name"
    return None


def _delimiter(text: str) -> str:
    first = text.lstrip().splitlines()[0] if text.strip() else ""
    return ";" if first.count(";") >= first.count(",") and ";" in first else ","


def _header_columns(row: List[str]) -> Optional[Dict[str, int]]:
    """Column index per kind if the row is a header naming at least a name column, else None."""
    columns: Dict[str, int] = {}
    for i, cell in enumerate(row):
        kind = _column_kind(cell)
        if kind and kind not in columns:
            columns[kind] = i
    has_name = "name" in columns or "first_name" in columns or "last_name" in columns
    has_extra = len(columns) > 1 or row[0].strip().lower() not in FIXED_HEADER_CELLS
    return columns if has_name and has_extra else None


def read_registrations(text: str) -> List[Dict[str, str]]:
    """Rows as dicts with name, player1, player2, birth_date and gender (raw text, "" when missing)."""
    rows = [r for r in csv.reader(io.StringIO(text), delimiter=_delimiter(text)) if any(c.strip() for c in r)]
    if not rows:
        return []

    columns = _header_columns(rows[0])
    if columns is None:
        if rows[0][0].strip().lower() in FIXED_HEADER_CELLS:
            rows = rows[1:]
        return [{"name": _cell(r, 0), "player1": _cell(r, 1), "player2": _cell(r, 2),
                 "birth_date": "", "gender": ""} for r in rows if _cell(r, 0)]

    result = []
    for r in rows[1:]:
        parts = [_name_part(_cell(r, columns.get(k))) for k in ("first_name", "last_name")]
        name = " ".join(p for p in parts if p) or _cell(r, columns.get("name"))
        result.append({
            "name": name,
            "player1": _cell(r, columns.get("player1")),
            "player2": _cell(r, columns.get("player2")),
            "birth_date": _cell(r, columns.get("birth_date")),
            "gender": _cell(r, columns.get("gender")),
        })
    return result


def _name_part(value: str) -> str:
    """A first or last name as typed into a form: single spaces, "jona" capitalized to "Jona"."""
    value = " ".join(value.split())
    return value.title() if value.islower() else value


def _cell(row: List[str], index: Optional[int]) -> str:
    return row[index].strip() if index is not None and index < len(row) else ""
