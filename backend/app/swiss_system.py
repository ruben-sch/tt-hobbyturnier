import random
from typing import Dict, FrozenSet, Iterator, List, Optional, Sequence, Set, Tuple

from sqlalchemy.orm import Session

from backend.app.match_format import MatchFormat, format_of
from backend.app.models import Round, Team, TeamMatch, Tournament


def calculate_standings(tournament_id: int, db: Session) -> List[Dict]:
    """The standings (Tabelle) of a tournament from its completed Swiss matches, best team first."""
    tournament = db.get(Tournament, tournament_id)
    matches = db.query(TeamMatch).join(Round).filter(
        Round.tournament_id == tournament_id,
        Round.round_type == "swiss",
        TeamMatch.is_completed == True
    ).all()
    return compute_standings(Team.active(db, tournament_id).all(), matches, format_of(tournament))


def _row(team) -> Dict:
    return {
        "rank": 0,
        "team_id": team.id,
        "team_name": team.name,
        "player1": team.player1_name,
        "player2": team.player2_name,
        "matches_played": 0,
        "won_matches": 0,
        "drawn_matches": 0,
        "lost_matches": 0,
        "game_points": 0,       # games won (e.g. 4, 3, 2), in an Einzelturnier matches won
        "game_points_lost": 0,
        "buchholz": 0.0,
        "fine_buchholz": 0.0,
        "sets_won": 0,
        "sets_lost": 0,
        "set_diff": 0,
    }


def compute_standings(teams: Sequence, matches: Sequence, fmt: MatchFormat) -> List[Dict]:
    """
    Ranks teams by game points (in an Einzelturnier: wins), then Buchholz (the opponents' game
    points), then Feinwertung (the opponents' Buchholz), then set difference.

    teams are the active teams, matches the completed Swiss matches (objects with team_a_id,
    team_b_id, winner_team_id, score_a, score_b and individual_games). A match only counts
    while both teams are active: when a team withdraws (is deleted), its results are struck
    for its opponents too. Ruben decided this on 2026-11-29.
    """
    stats = {t.id: _row(t) for t in teams}
    opponents: Dict[int, List[int]] = {t.id: [] for t in teams}

    for m in matches:
        a_id, b_id = m.team_a_id, m.team_b_id
        winner = "A" if m.winner_team_id == a_id else "B" if b_id and m.winner_team_id == b_id else None
        points_a, points_b = fmt.match_points(m.score_a, m.score_b, winner)

        if b_id is None:  # bye
            if a_id in stats:
                row = stats[a_id]
                row["matches_played"] += 1
                row["won_matches"] += 1
                row["game_points"] += points_a
                row["game_points_lost"] += points_b
                row["sets_won"] += fmt.bye_sets()
            continue

        if a_id not in stats or b_id not in stats:
            continue
        a, b = stats[a_id], stats[b_id]
        a["matches_played"] += 1
        b["matches_played"] += 1
        opponents[a_id].append(b_id)
        opponents[b_id].append(a_id)

        a["game_points"] += points_a
        a["game_points_lost"] += points_b
        b["game_points"] += points_b
        b["game_points_lost"] += points_a

        if points_a > points_b:
            a["won_matches"] += 1
            b["lost_matches"] += 1
        elif points_b > points_a:
            b["won_matches"] += 1
            a["lost_matches"] += 1
        else:
            a["drawn_matches"] += 1
            b["drawn_matches"] += 1

        for g in m.individual_games:
            a["sets_won"] += g.sets_won_a
            a["sets_lost"] += g.sets_won_b
            b["sets_won"] += g.sets_won_b
            b["sets_lost"] += g.sets_won_a

    for team_id, opp_list in opponents.items():
        stats[team_id]["buchholz"] = float(sum(stats[o]["game_points"] for o in opp_list))
        stats[team_id]["set_diff"] = stats[team_id]["sets_won"] - stats[team_id]["sets_lost"]
    for team_id, opp_list in opponents.items():
        stats[team_id]["fine_buchholz"] = float(sum(stats[o]["buchholz"] for o in opp_list))

    ranked = sorted(
        stats.values(),
        key=lambda x: (x["game_points"], x["buchholz"], x["fine_buchholz"], x["set_diff"]),
        reverse=True,
    )
    for idx, row in enumerate(ranked):
        row["rank"] = idx + 1
    return ranked


def get_played_pairings(tournament_id: int, db: Session) -> Set[Tuple[int, int]]:
    matches = db.query(TeamMatch).join(Round).filter(
        Round.tournament_id == tournament_id,
        TeamMatch.team_b_id.isnot(None)
    ).all()
    
    played = set()
    for m in matches:
        pair = (min(m.team_a_id, m.team_b_id), max(m.team_a_id, m.team_b_id))
        played.add(pair)
    return played


def get_teams_with_bye(tournament_id: int, db: Session) -> Set[int]:
    bye_matches = db.query(TeamMatch).join(Round).filter(
        Round.tournament_id == tournament_id,
        TeamMatch.team_b_id.is_(None)
    ).all()
    return {m.team_a_id for m in bye_matches}


# Stand-in opponent for the bye: with an odd team count, BYE joins the draw as
# an extra team, so "every team gets at most one bye" is just another rematch
# to avoid, and the look-ahead plans the byes along with the matches.
BYE = -1

# Upper bound on search steps per look-ahead depth. Only reached when the
# history no longer fits a round robin (manual swaps, teams added or
# deactivated mid-tournament); the search then retries with less look-ahead.
LOOKAHEAD_BUDGET = 200_000


class _BudgetExceeded(Exception):
    pass


def _pair_key(a: int, b: int) -> Tuple[int, int]:
    return (min(a, b), max(a, b))


def _ranked_pairings(
    team_ids: List[int],
    played_pairs: Set[Tuple[int, int]]
) -> Iterator[List[Tuple[int, int]]]:
    """
    Yields every rematch-free pairing of team_ids (sorted by rank), most
    preferred first: the highest ranked team meets the next highest ranked
    team it hasn't played yet.
    """
    if not team_ids:
        yield []
        return

    first = team_ids[0]
    rest = team_ids[1:]
    for i, opponent in enumerate(rest):
        if _pair_key(first, opponent) not in played_pairs:
            for sub in _ranked_pairings(rest[:i] + rest[i+1:], played_pairs):
                yield [(first, opponent)] + sub


def _round_candidates(
    team_ids: List[int],
    played_pairs: Set[Tuple[int, int]]
) -> Iterator[List[Tuple[int, int]]]:
    """Like _ranked_pairings, but the bye goes to the lowest ranked team possible."""
    if BYE not in team_ids:
        yield from _ranked_pairings(team_ids, played_pairs)
        return

    teams = [t for t in team_ids if t != BYE]
    for bye_team in reversed(teams):
        if _pair_key(bye_team, BYE) not in played_pairs:
            rest = [t for t in teams if t != bye_team]
            for sub in _ranked_pairings(rest, played_pairs):
                yield sub + [(bye_team, BYE)]


def _can_split_into_rounds(
    open_pairs: FrozenSet[Tuple[int, int]],
    rounds: int,
    failed: Set[Tuple[FrozenSet[Tuple[int, int]], int]],
    budget: List[int]
) -> bool:
    """True if `rounds` more complete, rematch-free rounds can be drawn from open_pairs."""
    if rounds == 0:
        return True
    if (open_pairs, rounds) in failed:
        return False

    neighbours: Dict[int, Set[int]] = {}
    for a, b in open_pairs:
        neighbours.setdefault(a, set()).add(b)
        neighbours.setdefault(b, set()).add(a)

    def pair_up(unpaired: FrozenSet[int], chosen: List[Tuple[int, int]]) -> bool:
        budget[0] -= 1
        if budget[0] < 0:
            raise _BudgetExceeded()
        if not unpaired:
            return _can_split_into_rounds(open_pairs.difference(chosen), rounds - 1, failed, budget)
        # Most constrained team first keeps the search small
        team = min(unpaired, key=lambda t: (len(neighbours[t] & unpaired), t))
        for opponent in sorted(neighbours[team] & unpaired):
            chosen.append(_pair_key(team, opponent))
            if pair_up(unpaired - {team, opponent}, chosen):
                return True
            chosen.pop()
        return False

    # Every team needs an open opponent in each of the remaining rounds
    if all(len(n) >= rounds for n in neighbours.values()) and pair_up(frozenset(neighbours), []):
        return True
    failed.add((open_pairs, rounds))
    return False


def pair_round_with_lookahead(
    team_ids: List[int],
    played_pairs: Set[Tuple[int, int]],
    future_rounds: int
) -> Optional[List[Tuple[int, int]]]:
    """
    Pairs team_ids (sorted by rank, even count, may contain BYE) without
    rematches, such that `future_rounds` more rematch-free rounds remain
    possible afterwards. Drawing each round greedily paints itself into a
    corner: two rounds before the end of a round robin the open pairs form
    cycles, and an odd cycle can't be paired.

    Falls back to less look-ahead if the full one can't be met (or the search
    runs out of budget); None means this round itself can't avoid a rematch.
    """
    open_pairs = frozenset(
        _pair_key(a, b) for i, a in enumerate(team_ids) for b in team_ids[i+1:]
    ) - played_pairs

    for lookahead in range(future_rounds, -1, -1):
        failed: Set[Tuple[FrozenSet[Tuple[int, int]], int]] = set()
        budget = [LOOKAHEAD_BUDGET]
        try:
            for pairing in _round_candidates(team_ids, played_pairs):
                rest = open_pairs.difference(_pair_key(a, b) for a, b in pairing)
                if _can_split_into_rounds(rest, lookahead, failed, budget):
                    return pairing
        except _BudgetExceeded:
            continue
        if lookahead == 0:
            break
    return None


def generate_swiss_round_pairings(tournament_id: int, db: Session) -> List[Tuple[int, Optional[int]]]:
    """
    Generates pairings for the next Swiss round.
    Returns list of (team_a_id, team_b_id).
    If odd number of teams, one team gets (team_id, None) for BYE.
    """
    standings = calculate_standings(tournament_id, db)
    played_pairs = get_played_pairings(tournament_id, db)
    played_pairs |= {_pair_key(t, BYE) for t in get_teams_with_bye(tournament_id, db)}

    ordered_team_ids = [s["team_id"] for s in standings]

    swiss_rounds_played = db.query(Round).filter(
        Round.tournament_id == tournament_id,
        Round.round_type == "swiss"
    ).count()
    if swiss_rounds_played == 0:
        # Round 1: random draw
        random.shuffle(ordered_team_ids)

    if len(ordered_team_ids) % 2 != 0:
        ordered_team_ids.append(BYE)

    tournament = db.get(Tournament, tournament_id)
    future_rounds = max(0, min(
        tournament.swiss_rounds_count - swiss_rounds_played - 1,
        # A round robin is over after (team count - 1) rounds, BYE included
        len(ordered_team_ids) - 2 - swiss_rounds_played,
    ))

    pairings = pair_round_with_lookahead(ordered_team_ids, played_pairs, future_rounds)

    if pairings is None:
        # A rematch is unavoidable (more rounds than opponents): pair neighbours
        pairings = [(ordered_team_ids[i], ordered_team_ids[i+1]) for i in range(0, len(ordered_team_ids), 2)]

    return [(b, None) if a == BYE else (a, None if b == BYE else b) for a, b in pairings]
