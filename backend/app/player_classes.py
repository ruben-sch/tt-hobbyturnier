"""
Altersklassen and Geschlecht of players, for the report of the top places to the Kreis.

Everyone plays in one tournament (Ruben, 2026-12-10); the classes only group the final placement
in the export. A tournament's classes are lines of "Name: Jahrgang von-bis", e.g.
"AK I: 2014-2015", "U11: 2016-" or "Senioren: -1976". Each class is split by Geschlecht.
Pure functions, no DB.
"""
import re
from datetime import date, datetime
from typing import Dict, Iterable, List, NamedTuple, Optional

GENDERS = {"m": "männlich", "w": "weiblich", "d": "divers"}
NO_CLASS = "ohne Altersklasse"
TOP_PLACES = 4

_LINE = re.compile(r"^\s*(?P<name>[^:]+?)\s*:\s*(?P<lo>\d{4})?\s*-\s*(?P<hi>\d{4})?\s*$")
_DATE_FORMATS = ("%d.%m.%Y", "%Y-%m-%d", "%d.%m.%y", "%d/%m/%Y")


class AgeClass(NamedTuple):
    name: str
    first_year: Optional[int]  # oldest Jahrgang, None: no limit
    last_year: Optional[int]   # youngest Jahrgang, None: no limit

    def contains(self, year: int) -> bool:
        return (self.first_year is None or year >= self.first_year) and (
            self.last_year is None or year <= self.last_year)


def parse_age_classes(text: Optional[str]) -> List[AgeClass]:
    """The classes from their text form; raises ValueError (German) on a line it can't read."""
    classes = []
    for line in (text or "").splitlines():
        if not line.strip():
            continue
        match = _LINE.match(line)
        if not match or not (match["lo"] or match["hi"]):
            raise ValueError(
                f"Altersklasse „{line.strip()}“ nicht lesbar. Format: Name: Jahrgang von-bis, z. B. „AK I: 2014-2015“.")
        lo = int(match["lo"]) if match["lo"] else None
        hi = int(match["hi"]) if match["hi"] else None
        if lo and hi and lo > hi:
            raise ValueError(f"Altersklasse „{match['name']}“: {lo} liegt nach {hi}.")
        classes.append(AgeClass(match["name"], lo, hi))
    return classes


def normalize_birth_date(value: Optional[str]) -> Optional[str]:
    """ISO date (YYYY-MM-DD) from the usual German spellings, None when empty; ValueError if unreadable."""
    value = (value or "").strip()
    if not value:
        return None
    value = value.split(" ")[0]  # a spreadsheet may add a time
    for fmt in _DATE_FORMATS:
        try:
            parsed = datetime.strptime(value, fmt).date()
        except ValueError:
            continue
        if parsed.year > date.today().year:  # "%d.%m.%y" reads 12 as 2012, 30 as 2030
            parsed = parsed.replace(year=parsed.year - 100)
        return parsed.isoformat()
    raise ValueError(f"Geburtsdatum „{value}“ nicht lesbar (z. B. 24.03.2016).")


def normalize_gender(value: Optional[str]) -> Optional[str]:
    """"m", "w" or "d" from the usual spellings (Junge, Mädchen, weiblich, female …), None when empty."""
    value = (value or "").strip().lower()
    if not value:
        return None
    if value.startswith(("männ", "maenn")):
        return "m"
    if value.startswith(("mä", "mae", "w", "f", "da")):
        return "w"  # Mädchen, weiblich, female, Dame
    if value.startswith(("m", "j", "h")):
        return "m"  # männlich, male, Junge, Herr
    if value.startswith("d"):
        return "d"
    raise ValueError(f"Geschlecht „{value}“ nicht erkannt (m, w oder d).")


def class_label(birth_date: Optional[str], gender: Optional[str], classes: List[AgeClass]) -> str:
    """The class a player is reported in, e.g. "AK I weiblich"; without classes only the Geschlecht."""
    parts = []
    if classes:
        year = int(birth_date[:4]) if birth_date else None
        age_class = next((c for c in classes if year is not None and c.contains(year)), None)
        parts.append(age_class.name if age_class else NO_CLASS)
    parts.append(GENDERS.get(gender or "", "ohne Geschlecht"))
    return " ".join(parts)


def _class_order(classes: List[AgeClass]) -> Dict[str, int]:
    names = [c.name for c in classes] + [NO_CLASS] if classes else [""]
    genders = list(GENDERS.values()) + ["ohne Geschlecht"]
    labels = [" ".join(p for p in (n, g) if p) for n in names for g in genders]
    return {label: i for i, label in enumerate(labels)}


def top_per_class(placement: Iterable[Dict], players: Dict[int, object], classes: List[AgeClass],
                  top: int = TOP_PLACES) -> List[Dict]:
    """The best `top` of each class from the final placement (best first), classes in their defined order.

    players maps team_id to the Team (birth_date, gender). Each row gets "class" and "class_place".
    """
    grouped: Dict[str, List[Dict]] = {}
    for row in placement:
        player = players[row["team_id"]]
        label = class_label(player.birth_date, player.gender, classes)
        group = grouped.setdefault(label, [])
        if len(group) < top:
            group.append({**row, "class": label, "class_place": len(group) + 1,
                          "birth_date": player.birth_date, "gender": player.gender})
    order = _class_order(classes)
    return [row for label in sorted(grouped, key=lambda lbl: order.get(lbl, len(order)))
            for row in grouped[label]]
