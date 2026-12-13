from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, ConfigDict


class TeamBase(BaseModel):
    name: str
    # In an Einzelturnier only name (the player) is needed: player1_name defaults to it, player2_name stays "".
    player1_name: str = ""
    player2_name: str = ""
    birth_date: Optional[str] = None  # Einzelturnier: e.g. 24.03.2016 in, ISO YYYY-MM-DD out
    gender: Optional[str] = None      # "m", "w" or "d" (Junge/Mädchen … are understood)


class TeamCreate(TeamBase):
    pass


class TeamResponse(TeamBase):
    id: int
    tournament_id: int
    is_active: bool

    model_config = ConfigDict(from_attributes=True)


class TournamentBase(BaseModel):
    name: str
    swiss_rounds_count: int = 5
    ko_teams_count: int = 4
    best_of_sets: int = 5
    is_singles: bool = False  # Einzelturnier; only set at creation
    age_classes: Optional[str] = None  # "Name: Jahrgang von-bis" per line (player_classes)


class TournamentCreate(TournamentBase):
    pass


class TournamentUpdate(BaseModel):
    name: Optional[str] = None
    swiss_rounds_count: Optional[int] = None
    ko_teams_count: Optional[int] = None
    best_of_sets: Optional[int] = None
    is_active: Optional[bool] = None  # False: abschließen, True: wieder öffnen
    age_classes: Optional[str] = None


class TournamentResponse(TournamentBase):
    id: int
    is_active: bool
    current_round_number: int  # derived from the rounds
    ko_enabled: bool  # the KO phase has started (derived from the rounds)
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class IndividualGameResponse(BaseModel):
    id: int
    team_match_id: int
    game_order: int
    is_doubles: bool
    player_a_name: Optional[str] = None
    player_b_name: Optional[str] = None
    sets_won_a: int
    sets_won_b: int
    is_completed: bool
    winner_team_side: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class TeamMatchResponse(BaseModel):
    id: int
    round_id: int
    team_a_id: int
    team_b_id: Optional[int] = None
    is_bye: bool
    team_a: Optional[TeamResponse] = None
    team_b: Optional[TeamResponse] = None
    team_a_p1_name: Optional[str] = None
    team_a_p2_name: Optional[str] = None
    team_b_p1_name: Optional[str] = None
    team_b_p2_name: Optional[str] = None
    score_a: int
    score_b: int
    is_completed: bool
    winner_team_id: Optional[int] = None
    ko_slot: Optional[int] = None
    ko_label: Optional[str] = None  # "Finale" or "Spiel um Platz 3" in the Finale round
    individual_games: List[IndividualGameResponse] = []

    model_config = ConfigDict(from_attributes=True)


class RoundResponse(BaseModel):
    id: int
    tournament_id: int
    round_number: int
    round_type: str
    ko_stage: Optional[str] = None
    is_completed: bool
    is_active: bool
    team_matches: List[TeamMatchResponse] = []

    model_config = ConfigDict(from_attributes=True)


class GameResultUpdate(BaseModel):
    # Final set count of a single, e.g. 3:1. 0:0 resets the game.
    sets_a: int
    sets_b: int


class StandingsRow(BaseModel):
    rank: int
    team_id: int
    team_name: str
    player1: str
    player2: str
    matches_played: int
    won_matches: int
    drawn_matches: int
    lost_matches: int
    game_points: int       # Won individual games (e.g. 4, 3, 2)
    game_points_lost: int  # Lost individual games
    buchholz: float        # Sum of opponents' game_points
    fine_buchholz: float   # Feinwertung: sum of opponents' Buchholz
    sets_won: int
    sets_lost: int
    set_diff: int


class PlacementRow(StandingsRow):
    place: int       # Endplatzierung: KO result first, then the Swiss rank (placement.final_placement)
    swiss_rank: int


class ClassPlacementRow(PlacementRow):
    class_name: str  # e.g. "AK I weiblich"
    class_place: int
    birth_date: Optional[str] = None
    gender: Optional[str] = None


class CertificateRow(BaseModel):
    key: str                      # stable per player: "<team_id>-<player index>"
    team_id: int
    name: str
    group: Optional[str] = None   # Altersklasse/Geschlecht, e.g. "AK I weiblich"; None without classes
    place: int                    # place within the group (or the tournament)
    overall_place: int
    preselected: bool             # places 1-4


class CertificatesResponse(BaseModel):
    final: bool   # the final placement is decided (certificates.placement_is_final)
    split: bool   # split by Altersklasse/Geschlecht
    certificates: List[CertificateRow]
