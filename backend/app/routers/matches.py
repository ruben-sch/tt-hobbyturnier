from typing import Any, Dict, List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from backend.app import match_flow
from backend.app.auth import require_admin
from backend.app.database import get_db
from backend.app.live_status import live_matches
from backend.app.models import TeamMatch
from backend.app.schemas import (
    GameResultUpdate,
    IndividualGameResponse,
    TeamMatchResponse,
)

router = APIRouter(prefix="/api/matches", tags=["Matches"])


@router.get("/live")
def get_live_matches(db: Session = Depends(get_db)) -> List[Dict[str, Any]]:
    """The open round of every running tournament, mixed, for result entry (each match labelled with its class)."""
    return live_matches(db)


@router.get("/{match_id}", response_model=TeamMatchResponse)
def get_match(match_id: int, db: Session = Depends(get_db)):
    match = db.get(TeamMatch, match_id)
    if not match:
        raise HTTPException(status_code=404, detail="Begegnung nicht gefunden")
    return match


@router.post(
    "/{match_id}/games/{game_id}/result",
    response_model=IndividualGameResponse,
    dependencies=[Depends(require_admin)],
)
async def set_game_result(match_id: int, game_id: int, payload: GameResultUpdate, db: Session = Depends(get_db)):
    """Records the final set count of a game (e.g. 3:1). 0:0 resets the game to open."""
    try:
        _, game = await match_flow.enter_game_result(match_id, game_id, payload.sets_a, payload.sets_b, db)
    except LookupError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    return game
