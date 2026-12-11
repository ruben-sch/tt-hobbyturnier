import os
from datetime import UTC, datetime
from typing import Optional

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text, false
from sqlalchemy.orm import Query, Session, relationship

from backend.app.database import Base


def admin_pin() -> str:
    """The Turnierleitung's PIN, for every tournament. Set TT_ADMIN_PIN on a public server: admin123 is guessable."""
    return os.getenv("TT_ADMIN_PIN", "").strip() or "admin123"


class Tournament(Base):
    __tablename__ = "tournaments"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(200), nullable=False)
    created_at = Column(DateTime, default=lambda: datetime.now(UTC).replace(tzinfo=None))  # naive UTC
    is_active = Column(Boolean, default=True)  # "läuft"; False: abgeschlossen (history). Several may run at once.

    # Tournament configuration
    swiss_rounds_count = Column(Integer, default=5)
    ko_teams_count = Column(Integer, default=4)  # 4 or 8
    best_of_sets = Column(Integer, default=5)     # 3 or 5
    # Einzelturnier: a "team" is one player and a match is a single game. Chosen at creation, not changed later.
    is_singles = Column(Boolean, nullable=False, default=False, server_default=false())
    # Altersklassen for the export of the top places per class, one "Name: Jahrgang von-bis" per
    # line (see player_classes); None: grouped by Geschlecht only.
    age_classes = Column(Text, nullable=True)
    # Older databases still hold table_count, tables_per_match, admin_pin, current_round_number and
    # ko_enabled columns; they are unused (the last two are derived from the rounds below).

    teams = relationship("Team", back_populates="tournament", cascade="all, delete-orphan")
    rounds = relationship(
        "Round", back_populates="tournament", cascade="all, delete-orphan", order_by="Round.round_number"
    )

    @property
    def current_round_number(self) -> int:
        """Number of the latest round, 0 before the first one."""
        return self.rounds[-1].round_number if self.rounds else 0

    @property
    def ko_enabled(self) -> bool:
        """The KO phase has started: from now on only KO rounds follow."""
        return any(r.round_type == "ko" for r in self.rounds)

    @property
    def open_round(self) -> Optional["Round"]:
        """The one round being played (see progression), None between rounds."""
        return next((r for r in self.rounds if r.is_active), None)


class Team(Base):
    __tablename__ = "teams"

    id = Column(Integer, primary_key=True, index=True)
    tournament_id = Column(Integer, ForeignKey("tournaments.id"), nullable=False)
    name = Column(String(100), nullable=False)
    player1_name = Column(String(100), nullable=False)
    player2_name = Column(String(100), nullable=False)  # "" in an Einzelturnier
    # Einzelturnier, optional: for the export per Altersklasse/Geschlecht (player_classes)
    birth_date = Column(String(10), nullable=True)  # ISO YYYY-MM-DD
    gender = Column(String(1), nullable=True)       # "m", "w" or "d"
    is_active = Column(Boolean, default=True)  # False once deleted; kept for past matches

    tournament = relationship("Tournament", back_populates="teams")
    matches_as_a = relationship("TeamMatch", foreign_keys="TeamMatch.team_a_id", back_populates="team_a")
    matches_as_b = relationship("TeamMatch", foreign_keys="TeamMatch.team_b_id", back_populates="team_b")

    @staticmethod
    def active(db: Session, tournament_id: int) -> Query:
        """The teams taking part: listed, ranked and paired."""
        return db.query(Team).filter(Team.tournament_id == tournament_id, Team.is_active == True)


class Round(Base):
    __tablename__ = "rounds"

    id = Column(Integer, primary_key=True, index=True)
    tournament_id = Column(Integer, ForeignKey("tournaments.id"), nullable=False)
    round_number = Column(Integer, nullable=False)
    round_type = Column(String(20), default="swiss")  # "swiss" or "ko"
    ko_stage = Column(String(50), nullable=True)       # e.g. "Viertelfinale", "Halbfinale", "Finale"
    # The round is open (being played) while is_active; closed rounds are completed. Older databases
    # still hold an is_completed column, which is unused.
    is_active = Column(Boolean, default=False)

    tournament = relationship("Tournament", back_populates="rounds")
    team_matches = relationship("TeamMatch", back_populates="round", cascade="all, delete-orphan")

    @property
    def is_completed(self) -> bool:
        return not self.is_active

    @is_completed.setter
    def is_completed(self, value: bool) -> None:
        self.is_active = not value


# The Finale round holds the final (slot 1) and the Spiel um Platz 3 of the semifinal losers (slot 2).
FINAL_STAGE = "Finale"
THIRD_PLACE_SLOT = 2


class TeamMatch(Base):
    __tablename__ = "team_matches"

    id = Column(Integer, primary_key=True, index=True)
    round_id = Column(Integer, ForeignKey("rounds.id"), nullable=False)
    team_a_id = Column(Integer, ForeignKey("teams.id"), nullable=False)
    team_b_id = Column(Integer, ForeignKey("teams.id"), nullable=True)  # None: bye (Swiss)
    # No table numbers: they are written on the match sheet by hand (older databases keep unused columns).

    # Players at position 1 and 2 of Team A and Team B (fixed order from registration)
    team_a_p1_name = Column(String(100), nullable=True)
    team_a_p2_name = Column(String(100), nullable=True)
    team_b_p1_name = Column(String(100), nullable=True)
    team_b_p2_name = Column(String(100), nullable=True)

    # Score of individual games won (e.g. 4-0, 3-1, 2-2 in swiss, or 3-2 in KO)
    score_a = Column(Integer, default=0)
    score_b = Column(Integer, default=0)
    is_completed = Column(Boolean, default=False)
    winner_team_id = Column(Integer, ForeignKey("teams.id"), nullable=True)

    # KO progression: winners of slots 1+2, 3+4 … meet in the next KO round (progression.advance_ko)
    ko_slot = Column(Integer, nullable=True)
    next_match_id = Column(Integer, ForeignKey("team_matches.id"), nullable=True)  # unused, kept for older databases

    round = relationship("Round", back_populates="team_matches")
    team_a = relationship("Team", foreign_keys=[team_a_id], back_populates="matches_as_a")
    team_b = relationship("Team", foreign_keys=[team_b_id], back_populates="matches_as_b")
    individual_games = relationship(
        "IndividualGame",
        back_populates="team_match",
        cascade="all, delete-orphan",
        order_by="IndividualGame.game_order",
    )

    @property
    def is_bye(self) -> bool:
        return self.team_b_id is None

    @property
    def is_third_place(self) -> bool:
        """The Spiel um Platz 3: slot 2 of the Finale round (see progression.advance_ko)."""
        return self.round is not None and self.round.ko_stage == FINAL_STAGE and self.ko_slot == THIRD_PLACE_SLOT

    @property
    def ko_label(self) -> Optional[str]:
        """What a KO match is called on screens: "Finale", "Spiel um Platz 3" or None (other stages)."""
        if self.round is None or self.round.ko_stage != FINAL_STAGE:
            return None
        return "Spiel um Platz 3" if self.is_third_place else "Finale"


class IndividualGame(Base):
    __tablename__ = "individual_games"

    id = Column(Integer, primary_key=True, index=True)
    team_match_id = Column(Integer, ForeignKey("team_matches.id"), nullable=False)
    game_order = Column(Integer, nullable=False)  # see match_format layouts; 5: deciding doubles (KO)
    is_doubles = Column(Boolean, default=False)

    player_a_name = Column(String(100), nullable=True)
    player_b_name = Column(String(100), nullable=True)

    sets_won_a = Column(Integer, default=0)
    sets_won_b = Column(Integer, default=0)
    is_completed = Column(Boolean, default=False)
    winner_team_side = Column(String(1), nullable=True)  # "A" or "B"

    team_match = relationship("TeamMatch", back_populates="individual_games")



class OAuthClient(Base):
    """An MCP client (e.g. claude.ai) registered via OAuth dynamic client registration."""
    __tablename__ = "oauth_clients"

    client_id = Column(String(64), primary_key=True)
    data = Column(Text, nullable=False)  # OAuthClientInformationFull as JSON


class OAuthToken(Base):
    """Issued MCP access/refresh token. Only the SHA-256 of the token is stored."""
    __tablename__ = "oauth_tokens"

    token_hash = Column(String(64), primary_key=True)
    kind = Column(String(10), nullable=False)  # "access" or "refresh"
    client_id = Column(String(64), nullable=False)
    grant_id = Column(String(64), nullable=False, index=True)  # shared by a token pair, for revocation
    pin_fingerprint = Column(String(64), nullable=False)  # admin PIN at issue time; a new TT_ADMIN_PIN revokes
    expires_at = Column(Integer, nullable=False)
