"""
The round lifecycle of a tournament: Swiss rounds, then optionally a KO phase.

Only one round per tournament is open at a time (Tournament.open_round); tournaments run
independently. Swiss rounds come first; once the KO phase has started (Tournament.ko_enabled)
there are no more Swiss rounds and no second KO start, until its rounds are deleted again.
A round opens with its matches and games set up (match_flow) and closes once every match is
completed. Errors are ValueErrors with a German message; callers commit.
"""
from typing import List, Optional, Tuple

from sqlalchemy.orm import Session

from backend.app.match_flow import open_match
from backend.app.match_format import format_of
from backend.app.models import FINAL_STAGE, THIRD_PLACE_SLOT, Round, Team, Tournament
from backend.app.swiss_system import calculate_standings, generate_swiss_round_pairings

# (team_a_id, team_b_id or None for a bye, KO slot or None)
Pairing = Tuple[int, Optional[int], Optional[int]]

# Seeding by Swiss rank (1-based): 1–4, 2–3 for the semis; 1–8, 4–5, 2–7, 3–6 for the quarters.
KO_SEEDING = {
    4: ("Halbfinale", [(1, 4), (2, 3)]),
    8: ("Viertelfinale", [(1, 8), (4, 5), (2, 7), (3, 6)]),
}
NEXT_KO_STAGE = {2: "Finale", 4: "Halbfinale"}


def next_swiss_round(tournament: Tournament, db: Session) -> Round:
    _ensure_no_open_round(tournament)
    if tournament.ko_enabled:
        raise ValueError("Die KO-Phase läuft bereits, es gibt keine weiteren Schweizer Runden.")
    if Team.active(db, tournament.id).count() < 2:
        raise ValueError(f"Es werden mindestens 2 {format_of(tournament).participants} benötigt.")
    pairings = [(a, b, None) for a, b in generate_swiss_round_pairings(tournament.id, db)]
    return _open_round(tournament, "swiss", None, pairings, db)


def start_ko(tournament: Tournament, team_count: int, db: Session) -> Round:
    if team_count not in KO_SEEDING:
        raise ValueError("Die KO-Runde startet mit 4 oder 8 Teams.")
    _ensure_no_open_round(tournament)
    if tournament.ko_enabled:
        raise ValueError("Die KO-Phase wurde bereits gestartet.")
    standings = calculate_standings(tournament.id, db)
    if len(standings) < team_count:
        raise ValueError(f"Nicht genügend Teams vorhanden ({len(standings)} < {team_count}) für die KO-Runde.")

    stage, seeding = KO_SEEDING[team_count]
    seeds = [s["team_id"] for s in standings]
    pairings = [(seeds[a - 1], seeds[b - 1], slot) for slot, (a, b) in enumerate(seeding, start=1)]

    tournament.ko_teams_count = team_count
    return _open_round(tournament, "ko", stage, pairings, db)


def advance_ko(tournament: Tournament, db: Session) -> Round:
    """Closes the finished KO round and pairs its winners in slot order (winner 1 vs 2, 3 vs 4).

    After the Halbfinale the Finale round also holds the Spiel um Platz 3 of the two losers.
    """
    last_round = next((r for r in reversed(tournament.rounds) if r.round_type == "ko"), None)
    if not last_round:
        raise ValueError("Keine vorherige KO-Runde gefunden.")
    if last_round.ko_stage == FINAL_STAGE:
        raise ValueError("Das Finale ist die letzte KO-Runde.")
    if any(not m.is_completed for m in last_round.team_matches):
        raise ValueError("Es sind noch nicht alle Begegnungen der aktuellen KO-Runde abgeschlossen.")

    played = sorted(last_round.team_matches, key=lambda m: m.ko_slot)
    winners = [m.winner_team_id for m in played]
    if len(winners) not in NEXT_KO_STAGE:
        raise ValueError(f"Ungültige Anzahl an Siegern für Folgerunde ({len(winners)})")

    _close(last_round)
    stage = NEXT_KO_STAGE[len(winners)]
    pairings = [(winners[i], winners[i + 1], i // 2 + 1) for i in range(0, len(winners), 2)]
    if stage == FINAL_STAGE:
        losers = [m.team_b_id if m.winner_team_id == m.team_a_id else m.team_a_id for m in played]
        pairings.append((losers[0], losers[1], THIRD_PLACE_SLOT))
    return _open_round(tournament, "ko", stage, pairings, db)


def complete_round(round_obj: Round) -> None:
    open_matches = sum(1 for m in round_obj.team_matches if not m.is_completed)
    if open_matches:
        raise ValueError(f"Es sind noch {open_matches} Spiele nicht abgeschlossen.")
    _close(round_obj)


def delete_last_round(round_obj: Round, db: Session) -> None:
    """Deletes the latest round with all its matches and results; standings follow because they are computed.

    Only the latest round may go, so later pairings never rest on a deleted one. Removing the
    last KO round ends the KO phase again (both follow from the remaining rounds).
    """
    tournament = round_obj.tournament
    latest = tournament.rounds[-1]
    if latest.id != round_obj.id:
        raise ValueError(f"Nur die letzte Runde (Runde {latest.round_number}) kann gelöscht werden.")

    tournament.rounds.remove(round_obj)
    db.delete(round_obj)
    db.flush()


def reset_tournament(tournament: Tournament, db: Session) -> None:
    """Deletes every team, round, match and game of this tournament; its settings stay."""
    for round_obj in list(tournament.rounds):
        db.delete(round_obj)
    db.flush()  # matches reference teams, so they go first
    for team in list(tournament.teams):
        db.delete(team)
    db.flush()
    db.refresh(tournament)


def delete_tournament(tournament: Tournament, db: Session) -> None:
    """Deletes a tournament with everything in it. Only abgeschlossene tournaments may go."""
    if tournament.is_active:
        raise ValueError("Nur abgeschlossene Turniere können gelöscht werden.")
    reset_tournament(tournament, db)
    db.delete(tournament)
    db.flush()


def _close(round_obj: Round) -> None:
    round_obj.is_active = False


def _ensure_no_open_round(tournament: Tournament) -> None:
    open_round = tournament.open_round
    if open_round:
        raise ValueError(f"Runde {open_round.round_number} ist noch aktiv und nicht abgeschlossen.")


def _open_round(
    tournament: Tournament, round_type: str, ko_stage: Optional[str], pairings: List[Pairing], db: Session
) -> Round:
    new_round = Round(
        tournament_id=tournament.id,
        round_number=tournament.current_round_number + 1,
        round_type=round_type,
        ko_stage=ko_stage,
        is_active=True,
    )
    tournament.rounds.append(new_round)
    db.flush()

    fmt = format_of(tournament)
    for team_a_id, team_b_id, slot in pairings:
        team_b = db.get(Team, team_b_id) if team_b_id is not None else None
        open_match(new_round, db.get(Team, team_a_id), team_b, slot, fmt, db)

    db.flush()
    db.refresh(new_round)
    return new_round
