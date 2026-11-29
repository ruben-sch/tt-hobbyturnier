"""
The life of one match: opened with its games (or as a bye), opponents swapped before it
starts, results entered game by game and the match recomputed from them.

Errors are ValueErrors (400) and LookupErrors (404) with a German message. Callers commit,
except enter_game_result, the one step both result entry adapters (REST and MCP) share,
which commits and broadcasts the SCORE_UPDATE itself.
"""
from typing import Optional, Tuple

from sqlalchemy.orm import Session

from backend.app import match_rules
from backend.app.match_format import MatchFormat, format_of
from backend.app.match_sheet import add_deciding_doubles, create_games
from backend.app.models import IndividualGame, Round, Team, TeamMatch
from backend.app.websocket_hub import ws_manager


def _set_team_b(match: TeamMatch, team_b: Optional[Team]) -> None:
    match.team_b_id = team_b.id if team_b else None
    match.team_b_p1_name = team_b.player1_name if team_b else None
    match.team_b_p2_name = team_b.player2_name if team_b else None


def open_match(round_obj: Round, team_a: Team, team_b: Optional[Team], ko_slot: Optional[int],
               fmt: MatchFormat, db: Session) -> TeamMatch:
    """A new match with its games; without team_b it is a bye, already won by team A."""
    match = TeamMatch(
        round_id=round_obj.id,
        team_a_id=team_a.id,
        ko_slot=ko_slot,
        team_a_p1_name=team_a.player1_name,
        team_a_p2_name=team_a.player2_name,
        score_a=0,
        score_b=0,
        is_completed=False,
    )
    _set_team_b(match, team_b)
    db.add(match)
    if team_b is None:
        _apply(match, fmt.bye_result())
    db.flush()
    if team_b is not None:
        create_games(match, fmt, db)
    return match


def has_started(match: TeamMatch) -> bool:
    """A match has started once it is completed or any game has a result."""
    return match.is_completed or any(g.sets_won_a or g.sets_won_b for g in match.individual_games)


def swap_opponents(m1: TeamMatch, m2: TeamMatch, db: Session) -> None:
    """Swaps team B of two matches that haven't started and sets up their games again."""
    if has_started(m1) or has_started(m2):
        raise ValueError("Begegnung bereits begonnen; Tausch nicht mehr möglich.")
    team_b1, team_b2 = m1.team_b, m2.team_b
    for match, team_b in ((m1, team_b2), (m2, team_b1)):
        _set_team_b(match, team_b)
        for game in list(match.individual_games):
            match.individual_games.remove(game)
            db.delete(game)
    db.flush()
    for match in (m1, m2):
        db.refresh(match)
        if match.team_b_id is not None:
            create_games(match, format_of(match.round.tournament), db)


def find_game(match_id: int, game_id: int, db: Session) -> Tuple[TeamMatch, IndividualGame]:
    match = db.get(TeamMatch, match_id)
    if match is None:
        raise LookupError("Begegnung nicht gefunden")
    game = next((g for g in match.individual_games if g.id == game_id), None)
    if game is None:
        raise LookupError("Einzelspiel nicht gefunden")
    return match, game


def record_game_result(match: TeamMatch, game: IndividualGame, sets_a: int, sets_b: int, db: Session) -> None:
    """Records the final set count of a game (0:0 reopens it) and recomputes the match."""
    fmt = format_of(match.round.tournament)
    result = match_rules.game_result(sets_a, sets_b, fmt.best_of_sets)
    game.sets_won_a, game.sets_won_b = result.sets_a, result.sets_b
    game.is_completed = result.is_completed
    game.winner_team_side = result.winner_side
    recompute(match, db)


def recompute(match: TeamMatch, db: Session) -> None:
    """Applies the format's match result, adding or dropping the deciding doubles."""
    result = format_of(match.round.tournament).match_result(match.round.round_type, match.individual_games)
    if result.needs_doubles:
        add_deciding_doubles(match, db)
    if result.drop_doubles:
        doubles = next(g for g in match.individual_games if g.is_doubles)
        match.individual_games.remove(doubles)
        db.delete(doubles)
    _apply(match, result)


def _apply(match: TeamMatch, result: match_rules.MatchResult) -> None:
    match.score_a, match.score_b = result.score_a, result.score_b
    match.is_completed = result.is_completed
    match.winner_team_id = {"A": match.team_a_id, "B": match.team_b_id}.get(result.winner_side)


async def enter_game_result(
    match_id: int, game_id: int, sets_a: int, sets_b: int, db: Session
) -> Tuple[TeamMatch, IndividualGame]:
    """Result entry as the web UI and MCP do it: record, commit, tell every view."""
    match, game = find_game(match_id, game_id, db)
    record_game_result(match, game, sets_a, sets_b, db)
    db.commit()
    db.refresh(game)
    db.refresh(match)
    await ws_manager.broadcast({
        "type": "SCORE_UPDATE",
        "match_id": match.id,
        "game_id": game.id,
        "tournament_id": match.round.tournament_id,
        "sets_won_a": game.sets_won_a,
        "sets_won_b": game.sets_won_b,
        "is_game_completed": game.is_completed,
        "match_score_a": match.score_a,
        "match_score_b": match.score_b,
        "is_match_completed": match.is_completed,
    })
    return match, game
