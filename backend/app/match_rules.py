"""
Scoring rules of a match, without database or HTTP.

Between 2er-Teams a match is 4 singles: Swiss matches may end 2:2, KO matches end at
3 wins and 2:2 after the singles calls for a deciding doubles. In an Einzelturnier a
match is one game, so it can't be drawn and has no doubles; its score is that game's
set count (3:1 says more than 1:0). Only the final set count of each game is recorded.
Which of these rules a tournament plays is picked by match_format.
"""
from typing import NamedTuple, Optional, Sequence

TEAM_SINGLES = 4  # singles of a team match
KO_WINS_NEEDED = 3


class GameResult(NamedTuple):
    sets_a: int
    sets_b: int
    is_completed: bool
    winner_side: Optional[str]  # "A", "B" or None while open


class MatchResult(NamedTuple):
    score_a: int
    score_b: int
    is_completed: bool
    winner_side: Optional[str]  # None while open and for a Swiss draw
    needs_doubles: bool = False  # KO tied 2:2 after the singles, no doubles game yet
    drop_doubles: bool = False   # a doubles game exists but the singles no longer stand at 2:2


OPEN = MatchResult(0, 0, False, None)


def sets_to_win(best_of_sets: int) -> int:
    return best_of_sets // 2 + 1


def game_result(sets_a: int, sets_b: int, best_of_sets: int) -> GameResult:
    """Validates a final set count; 0:0 reopens the game. Raises ValueError with a German message."""
    if sets_a == 0 and sets_b == 0:
        return GameResult(0, 0, False, None)
    needed = sets_to_win(best_of_sets)
    if min(sets_a, sets_b) >= 0 and max(sets_a, sets_b) == needed and min(sets_a, sets_b) < needed:
        return GameResult(sets_a, sets_b, True, "A" if sets_a > sets_b else "B")
    raise ValueError(f"Ungültiges Ergebnis {sets_a}:{sets_b}. Gespielt wird auf {needed} Gewinnsätze.")


def _wins(games, side: str) -> int:
    return sum(1 for g in games if g.is_completed and g.winner_team_side == side)


def team_match_result(round_type: str, games: Sequence) -> MatchResult:
    """
    Recomputes a team match from its games (objects with is_doubles, is_completed,
    winner_team_side, game_order), so corrections work both ways.
    """
    games = sorted(games, key=lambda g: g.game_order)
    singles = [g for g in games if not g.is_doubles]
    doubles = next((g for g in games if g.is_doubles), None)
    singles_a, singles_b = _wins(singles, "A"), _wins(singles, "B")

    if round_type == "ko":
        tied = singles_a == 2 and singles_b == 2
        counted = games if tied else singles
        score_a, score_b = _wins(counted, "A"), _wins(counted, "B")
        winner = "A" if score_a >= KO_WINS_NEEDED else "B" if score_b >= KO_WINS_NEEDED else None
        return MatchResult(
            score_a, score_b, winner is not None, winner,
            needs_doubles=tied and doubles is None,
            drop_doubles=not tied and doubles is not None,
        )

    completed = len(singles) >= TEAM_SINGLES and all(g.is_completed for g in singles[:TEAM_SINGLES])
    winner = None
    if completed and singles_a != singles_b:
        winner = "A" if singles_a > singles_b else "B"
    return MatchResult(singles_a, singles_b, completed, winner)


def single_game_match_result(games: Sequence) -> MatchResult:
    """An Einzelturnier match: its one game decides it, the game's set count is the score."""
    game = next(iter(games), None)
    if game is None or not game.is_completed:
        return OPEN
    return MatchResult(game.sets_won_a, game.sets_won_b, True, game.winner_team_side)
