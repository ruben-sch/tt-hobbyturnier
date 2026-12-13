"""
The Spielform of a tournament: 2er-Teams or Einzelturnier (Tournament.is_singles, fixed at creation).

Everything that differs between the two lives behind MatchFormat: how a team is registered,
which games a match has and what they are called, how a match is scored (via match_rules),
what a bye and a match are worth in the standings, and the CSV export columns. Callers get
the format with format_of(tournament) and never branch on is_singles themselves.
"""
from abc import ABC, abstractmethod
from typing import Dict, List, Optional, Sequence, Tuple

from backend.app import match_rules
from backend.app.match_rules import MatchResult
from backend.app.models import Team, Tournament
from backend.app.player_classes import normalize_birth_date, normalize_gender

# Positions of team A and team B per game_order
Layout = Dict[int, Tuple[int, int]]

STANDINGS_TAIL = ["Buchholz", "Feinwertung", "Sätze+", "Sätze-", "Satz-Diff"]


class MatchFormat(ABC):
    is_singles: bool
    unit: str  # "Teams" or "Spieler", for messages
    participants: str  # "Mannschaften" or "Spieler", for messages
    layout: Layout

    def __init__(self, best_of_sets: int):
        self.best_of_sets = best_of_sets
        self.sets_to_win = match_rules.sets_to_win(best_of_sets)

    @abstractmethod
    def new_team(self, tournament_id: int, name: str, player1: str = "", player2: str = "",
                 birth_date: Optional[str] = None, gender: Optional[str] = None) -> Team:
        """A registered team (or player); raises ValueError with a German message if incomplete.

        birth_date and gender only count in an Einzelturnier (see player_classes)."""

    @abstractmethod
    def certificate_names(self, s: Dict) -> List[str]:
        """Who gets a certificate (Urkunde) for a placement row: each player of a team."""

    @abstractmethod
    def game_label(self, game) -> str:
        """How the game is called on screens, the archive and in MCP answers."""

    @abstractmethod
    def match_result(self, round_type: str, games: Sequence) -> MatchResult:
        """The match recomputed from its games (see match_rules)."""

    @abstractmethod
    def bye_result(self) -> MatchResult:
        """A bye counts as a match won without losing a game (in an Einzelturnier: without losing a set)."""

    def bye_sets(self) -> int:
        """Sets credited for a bye: every game won without dropping a set."""
        return len(self.layout) * self.sets_to_win

    @abstractmethod
    def match_points(self, score_a: int, score_b: int, winner_side) -> Tuple[int, int]:
        """What a completed match adds to the standings' game points."""

    @abstractmethod
    def name_csv_header(self) -> List[str]:
        """Columns that name a team (or player) in CSV exports."""

    @abstractmethod
    def name_csv_cells(self, s: Dict) -> List:
        """The name cells of one standings row."""

    def placement_csv_header(self) -> List[str]:
        """Columns of the final placement (Endplatzierung) CSV export."""
        return ["Platz"] + self.name_csv_header() + ["Platz Vorrunde"]

    def placement_csv_row(self, s: Dict) -> List:
        """One placement row (see placement.final_placement) as CSV cells."""
        return [s["place"]] + self.name_csv_cells(s) + [s["swiss_rank"]]

    @abstractmethod
    def standings_csv_header(self) -> List[str]:
        """Columns of the standings CSV export."""

    @abstractmethod
    def standings_csv_row(self, s: Dict) -> List:
        """One standings row (see swiss_system.compute_standings) as CSV cells."""


class TeamFormat(MatchFormat):
    """2er-Teams: 4 singles (players cross over, then the direct duels), KO doubles at 2:2."""
    is_singles = False
    unit = "Teams"
    participants = "Mannschaften"
    layout = {1: (1, 2), 2: (2, 1), 3: (1, 1), 4: (2, 2)}

    def new_team(self, tournament_id, name, player1="", player2="", birth_date=None, gender=None):
        name, player1, player2 = name.strip(), player1.strip(), player2.strip()
        if not name or not player1 or not player2:
            raise ValueError("Bitte Teamnamen und beide Spieler angeben.")
        return Team(tournament_id=tournament_id, name=name, player1_name=player1, player2_name=player2)

    def certificate_names(self, s):
        return [s["player1"], s["player2"]]

    def game_label(self, game):
        return "Doppel" if game.is_doubles else f"Einzel {game.game_order}"

    def match_result(self, round_type, games):
        return match_rules.team_match_result(round_type, games)

    def bye_result(self):
        return MatchResult(len(self.layout), 0, True, "A")

    def match_points(self, score_a, score_b, winner_side):
        return score_a, score_b

    def name_csv_header(self):
        return ["Mannschaft", "Spieler 1", "Spieler 2"]

    def name_csv_cells(self, s):
        return [s["team_name"], s["player1"], s["player2"]]

    def standings_csv_header(self):
        return ["Platz", "Mannschaft", "Spieler 1", "Spieler 2",
                "Spiele", "S", "U", "N", "Spielpunkte", "Gegenpunkte"] + STANDINGS_TAIL

    def standings_csv_row(self, s):
        return [s["rank"], s["team_name"], s["player1"], s["player2"],
                s["matches_played"], s["won_matches"], s["drawn_matches"], s["lost_matches"],
                s["game_points"], s["game_points_lost"],
                s["buchholz"], s["fine_buchholz"], s["sets_won"], s["sets_lost"], s["set_diff"]]


class SinglesFormat(MatchFormat):
    """Einzelturnier: a "team" is one player (player2_name ""), a match is one game, a win is 1 point."""
    is_singles = True
    unit = "Spieler"
    participants = "Spieler"
    layout = {1: (1, 1)}

    def new_team(self, tournament_id, name, player1="", player2="", birth_date=None, gender=None):
        name = name.strip() or player1.strip()
        if not name:
            raise ValueError("Bitte den Namen des Spielers angeben.")
        return Team(tournament_id=tournament_id, name=name, player1_name=name, player2_name="",
                    birth_date=normalize_birth_date(birth_date), gender=normalize_gender(gender))

    def certificate_names(self, s):
        return [s["team_name"]]

    def game_label(self, game):
        return "Spiel"

    def match_result(self, round_type, games):
        return match_rules.single_game_match_result(games)

    def bye_result(self):
        return MatchResult(self.sets_to_win, 0, True, "A")

    def match_points(self, score_a, score_b, winner_side):
        return (1, 0) if winner_side == "A" else (0, 1) if winner_side == "B" else (0, 0)

    def name_csv_header(self):
        return ["Spieler"]

    def name_csv_cells(self, s):
        return [s["team_name"]]

    def standings_csv_header(self):
        # The player is the name and there are no draws
        return ["Platz", "Spieler", "Spiele", "S", "N"] + STANDINGS_TAIL

    def standings_csv_row(self, s):
        return [s["rank"], s["team_name"], s["matches_played"], s["won_matches"], s["lost_matches"],
                s["buchholz"], s["fine_buchholz"], s["sets_won"], s["sets_lost"], s["set_diff"]]


def format_of(tournament: Tournament) -> MatchFormat:
    cls = SinglesFormat if tournament.is_singles else TeamFormat
    return cls(tournament.best_of_sets or 5)
