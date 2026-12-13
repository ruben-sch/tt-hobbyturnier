"""
Certificates (Urkunden) from the final placement: who gets one, for which place, in which class.

The frontend prints the four texts (Turnier, Name, Platz, Datum) onto preprinted sheets and lets the
Turnierleitung edit them first; this module only decides the list. A tournament with Altersklassen
(player_classes) is split by Altersklasse/Geschlecht and the place counts within the class, like the
export to the Kreis. In a 2er-Team tournament each player gets a certificate. Places 1-4 are
preselected (TOP_PLACES), the rest are there for "alle Teilnehmer".
"""
from typing import Dict, List, Optional

from backend.app.match_format import format_of
from backend.app.models import FINAL_STAGE, Tournament
from backend.app.player_classes import TOP_PLACES, parse_age_classes, top_per_class


def placement_is_final(tournament: Tournament) -> bool:
    """The final placement is decided: every match of the Finale round (final and Spiel um Platz 3)
    is played, or, without a KO phase, the tournament is abgeschlossen."""
    final_round = next((r for r in tournament.rounds if r.round_type == "ko" and r.ko_stage == FINAL_STAGE), None)
    if final_round is not None:
        return bool(final_round.team_matches) and all(m.is_completed for m in final_round.team_matches)
    return not tournament.is_active and not tournament.ko_enabled


def certificates(tournament: Tournament, placement: List[Dict]) -> Dict:
    """{"final", "split", "certificates"}: one row per certificate, classes in their defined order
    and places ascending within each. A row's "group" is its class (None without classes) and
    "place" the place within it; "overall_place" is the place in the whole tournament."""
    classes = parse_age_classes(tournament.age_classes)
    if classes:
        players = {t.id: t for t in tournament.teams}
        rows = [(r, r["class"], r["class_place"])
                for r in top_per_class(placement, players, classes, top=len(placement))]
    else:
        rows = [(r, None, r["place"]) for r in placement]

    names_of = format_of(tournament).certificate_names
    result = []
    for row, group, place in rows:
        for i, name in enumerate(n for n in names_of(row) if n):
            result.append(_certificate(row, group, place, name, i))
    return {"final": placement_is_final(tournament), "split": bool(classes), "certificates": result}


def _certificate(row: Dict, group: Optional[str], place: int, name: str, player: int) -> Dict:
    return {
        "key": f"{row['team_id']}-{player}",
        "team_id": row["team_id"],
        "name": name,
        "group": group,
        "place": place,
        "overall_place": row["place"],
        "preselected": place <= TOP_PLACES,
    }
