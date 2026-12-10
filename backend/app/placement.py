"""
The final placement (Endplatzierung) of a tournament: the KO phase decides the top places,
the Swiss standings the rest.

Places 1-4 come from the Finale round (final, Spiel um Platz 3), quarterfinal losers follow by
their Swiss rank, then every team that didn't reach the KO phase by its Swiss rank. While the
KO phase is still running, teams whose place isn't decided yet keep their Swiss order within
the stage they reached. Without a KO phase the placement is the Swiss standings.
"""
from typing import Dict, List

from sqlalchemy.orm import Session

from backend.app.models import FINAL_STAGE, THIRD_PLACE_SLOT, Tournament
from backend.app.swiss_system import calculate_standings

# Tiers, best first: places decided in the Finale round, then teams still in the KO, then
# quarterfinal losers, then teams outside the KO phase.
_FINAL_WINNER, _FINAL_LOSER, _THIRD_WINNER, _THIRD_LOSER = 0, 1, 2, 3
_QUARTER_LOSER, _NO_KO = 4, 5


def _tiers(tournament: Tournament) -> Dict[int, int]:
    tiers: Dict[int, int] = {}
    for r in (r for r in tournament.rounds if r.round_type == "ko"):
        is_final_round = r.ko_stage == FINAL_STAGE
        for m in r.team_matches:
            third = is_final_round and m.ko_slot == THIRD_PLACE_SLOT
            alive, out = (_THIRD_WINNER, _THIRD_LOSER) if third else (_FINAL_WINNER, _FINAL_LOSER)
            for team_id in (m.team_a_id, m.team_b_id):  # KO matches have no byes
                if not m.is_completed:
                    tiers[team_id] = alive  # undecided: ordered by Swiss rank within its stage
                elif team_id == m.winner_team_id:
                    tiers[team_id] = alive
                elif is_final_round:
                    tiers[team_id] = out
                elif r.ko_stage == "Viertelfinale":
                    tiers[team_id] = _QUARTER_LOSER
                else:
                    tiers[team_id] = _THIRD_WINNER  # semifinal loser: plays for place 3 next
    return tiers


def final_placement(tournament: Tournament, db: Session) -> List[Dict]:
    """Every active team with its place ("place"), best first, plus its Swiss standings row."""
    standings = calculate_standings(tournament.id, db)
    tiers = _tiers(tournament)
    ordered = sorted(standings, key=lambda s: (tiers.get(s["team_id"], _NO_KO), s["rank"]))
    return [{**s, "place": i, "swiss_rank": s["rank"]} for i, s in enumerate(ordered, start=1)]
