from typing import List

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from backend.app import match_flow, progression
from backend.app.auth import require_admin
from backend.app.database import get_db
from backend.app.models import Round, TeamMatch, Tournament
from backend.app.schemas import RoundResponse
from backend.app.websocket_hub import ws_manager

router = APIRouter(tags=["Rounds"])


def _tournament(tournament_id: int, db: Session) -> Tournament:
    tournament = db.get(Tournament, tournament_id)
    if not tournament:
        raise HTTPException(status_code=404, detail="Turnier nicht gefunden")
    return tournament


def _progress(step, tournament: Tournament, db: Session, *args) -> Round:
    """Runs a progression step and commits it; its ValueErrors become 400s."""
    try:
        new_round = step(tournament, *args, db=db)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    db.commit()
    db.refresh(new_round)
    return new_round


class SwapPairingsRequest(BaseModel):
    match_id_1: int
    match_id_2: int


@router.get("/api/tournaments/{tournament_id}/rounds", response_model=List[RoundResponse])
def get_rounds(tournament_id: int, db: Session = Depends(get_db)):
    return _tournament(tournament_id, db).rounds


@router.post(
    "/api/tournaments/{tournament_id}/rounds/next-swiss",
    response_model=RoundResponse,
    dependencies=[Depends(require_admin)],
)
async def create_next_swiss_round(tournament_id: int, db: Session = Depends(get_db)):
    new_round = _progress(progression.next_swiss_round, _tournament(tournament_id, db), db)
    await ws_manager.broadcast({"type": "ROUND_GENERATED", "round_id": new_round.id, "tournament_id": tournament_id})
    return new_round


@router.post(
    "/api/tournaments/{tournament_id}/rounds/start-ko",
    response_model=RoundResponse,
    dependencies=[Depends(require_admin)],
)
async def start_ko_round(tournament_id: int, team_count: int = 4, db: Session = Depends(get_db)):
    round_obj = _progress(progression.start_ko, _tournament(tournament_id, db), db, team_count)
    await ws_manager.broadcast({"type": "KO_STARTED", "tournament_id": tournament_id, "round_id": round_obj.id})
    return round_obj


@router.post(
    "/api/tournaments/{tournament_id}/rounds/advance-ko",
    response_model=RoundResponse,
    dependencies=[Depends(require_admin)],
)
async def advance_ko(tournament_id: int, db: Session = Depends(get_db)):
    round_obj = _progress(progression.advance_ko, _tournament(tournament_id, db), db)
    await ws_manager.broadcast({"type": "KO_ADVANCED", "tournament_id": tournament_id, "round_id": round_obj.id})
    return round_obj


@router.post("/api/rounds/{round_id}/swap-pairings", dependencies=[Depends(require_admin)])
async def swap_pairings(round_id: int, payload: SwapPairingsRequest, db: Session = Depends(get_db)):
    """Swaps team B of two matches of the round that haven't started yet."""
    m1 = db.query(TeamMatch).filter(TeamMatch.id == payload.match_id_1, TeamMatch.round_id == round_id).first()
    m2 = db.query(TeamMatch).filter(TeamMatch.id == payload.match_id_2, TeamMatch.round_id == round_id).first()
    if not m1 or not m2:
        raise HTTPException(status_code=404, detail="Begegnung(en) nicht gefunden")

    try:
        match_flow.swap_opponents(m1, m2, db)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    db.commit()
    await ws_manager.broadcast({"type": "ROUND_UPDATED", "round_id": round_id, "tournament_id": m1.round.tournament_id})
    return {"message": "Paarungen erfolgreich getauscht"}


@router.post("/api/rounds/{round_id}/complete", dependencies=[Depends(require_admin)])
async def complete_round(round_id: int, db: Session = Depends(get_db)):
    r = db.query(Round).filter(Round.id == round_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Runde nicht gefunden")

    try:
        progression.complete_round(r)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    db.commit()

    await ws_manager.broadcast({"type": "ROUND_COMPLETED", "round_id": round_id, "tournament_id": r.tournament_id})
    return {"message": f"Runde {r.round_number} abgeschlossen"}


@router.delete("/api/rounds/{round_id}", dependencies=[Depends(require_admin)])
async def delete_round(round_id: int, db: Session = Depends(get_db)):
    r = db.get(Round, round_id)
    if not r:
        raise HTTPException(status_code=404, detail="Runde nicht gefunden")

    tournament_id, round_number = r.tournament_id, r.round_number
    try:
        progression.delete_last_round(r, db)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    db.commit()

    await ws_manager.broadcast({"type": "ROUND_DELETED", "round_id": round_id, "tournament_id": tournament_id})
    return {"message": f"Runde {round_number} gelöscht"}
