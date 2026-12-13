import csv
import datetime
import io
from typing import List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import Response, StreamingResponse
from sqlalchemy.orm import Session

from backend.app import progression
from backend.app.archive_pdf import build_archive_pdf
from backend.app.auth import require_admin
from backend.app.certificates import certificates
from backend.app.database import get_db
from backend.app.match_format import format_of
from backend.app.models import Team, Tournament
from backend.app.participant_import import read_registrations
from backend.app.placement import final_placement
from backend.app.player_classes import parse_age_classes, top_per_class
from backend.app.schemas import (
    CertificatesResponse,
    ClassPlacementRow,
    PlacementRow,
    StandingsRow,
    TournamentCreate,
    TournamentResponse,
    TournamentUpdate,
)
from backend.app.swiss_system import calculate_standings
from backend.app.websocket_hub import ws_manager

router = APIRouter(prefix="/api/tournaments", tags=["Tournaments"])


def _get(tournament_id: int, db: Session) -> Tournament:
    t = db.get(Tournament, tournament_id)
    if not t:
        raise HTTPException(status_code=404, detail="Turnier nicht gefunden")
    return t


def _check_age_classes(text: Optional[str]) -> None:
    try:
        parse_age_classes(text)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.get("", response_model=List[TournamentResponse])
def list_tournaments(db: Session = Depends(get_db)):
    """Every tournament, running (is_active) and abgeschlossen, newest first.

    An empty database gets a first tournament, so a fresh install opens straight into one.
    """
    if not db.query(Tournament).first():
        db.add(Tournament(name="Tischtennis Hobbyturnier", is_active=True))
        db.commit()
    return db.query(Tournament).order_by(Tournament.id.desc()).all()


@router.post("", response_model=TournamentResponse, dependencies=[Depends(require_admin)])
async def create_tournament(payload: TournamentCreate, db: Session = Depends(get_db)):
    """A new running tournament next to the others; nothing else is closed."""
    if not payload.name.strip():
        raise HTTPException(status_code=400, detail="Der Turniername darf nicht leer sein.")
    _check_age_classes(payload.age_classes)
    tournament = Tournament(**{**payload.model_dump(), "name": payload.name.strip()}, is_active=True)
    db.add(tournament)
    db.commit()
    db.refresh(tournament)
    await ws_manager.broadcast({"type": "TOURNAMENT_CREATED", "tournament_id": tournament.id})
    return tournament


@router.get("/admin-check", dependencies=[Depends(require_admin)])
def check_admin_pin():
    """Lets the admin tab verify a PIN before unlocking; require_admin does the check."""
    return {"message": "Admin-PIN korrekt."}


@router.get("/{tournament_id}", response_model=TournamentResponse)
def get_tournament(tournament_id: int, db: Session = Depends(get_db)):
    return _get(tournament_id, db)


@router.delete("/{tournament_id}", dependencies=[Depends(require_admin)])
async def delete_tournament(tournament_id: int, db: Session = Depends(get_db)):
    t = _get(tournament_id, db)
    try:
        progression.delete_tournament(t, db)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    db.commit()
    await ws_manager.broadcast({"type": "TOURNAMENT_DELETED", "tournament_id": tournament_id})
    return {"message": "Turnier gelöscht."}


@router.put("/{tournament_id}", response_model=TournamentResponse, dependencies=[Depends(require_admin)])
async def update_tournament(tournament_id: int, payload: TournamentUpdate, db: Session = Depends(get_db)):
    t = _get(tournament_id, db)
    _check_age_classes(payload.age_classes)
    for field, val in payload.model_dump(exclude_unset=True).items():
        setattr(t, field, val)

    db.commit()
    db.refresh(t)

    await ws_manager.broadcast({"type": "TOURNAMENT_UPDATED", "tournament_id": t.id})
    return t


@router.post("/{tournament_id}/reset", dependencies=[Depends(require_admin)])
async def reset_tournament(tournament_id: int, db: Session = Depends(get_db)):
    """Deletes all teams, rounds and results of this tournament; its settings stay."""
    t = _get(tournament_id, db)
    progression.reset_tournament(t, db)
    db.commit()
    await ws_manager.broadcast({"type": "TOURNAMENT_UPDATED", "tournament_id": t.id})
    return {"message": "Turnier zurückgesetzt."}


@router.get("/{tournament_id}/standings", response_model=List[StandingsRow])
def get_standings(tournament_id: int, db: Session = Depends(get_db)):
    return calculate_standings(tournament_id, db)


@router.get("/{tournament_id}/placement", response_model=List[PlacementRow])
def get_placement(tournament_id: int, db: Session = Depends(get_db)):
    return final_placement(_get(tournament_id, db), db)


@router.get("/{tournament_id}/certificates", response_model=CertificatesResponse)
def get_certificates(tournament_id: int, db: Session = Depends(get_db)):
    """Who gets a certificate for which place, split by Altersklasse/Geschlecht if the tournament has classes."""
    tournament = _get(tournament_id, db)
    return certificates(tournament, final_placement(tournament, db))


@router.post("/{tournament_id}/teams/csv", dependencies=[Depends(require_admin)])
async def import_teams_csv(tournament_id: int, file: UploadFile = File(...), db: Session = Depends(get_db)):
    """A registration list (see participant_import), e.g. the registration form's Google Sheet as CSV.

    Names already registered are skipped, so the sheet can be imported again after new registrations.
    An unreadable Geburtsdatum or Geschlecht doesn't stop the player: it is left empty and reported.
    """
    tournament = _get(tournament_id, db)
    fmt = format_of(tournament)
    content = await file.read()
    registrations = read_registrations(content.decode("utf-8-sig", errors="ignore"))

    known = {t.name.casefold() for t in Team.active(db, tournament.id)}
    imported, skipped, warnings = [], [], []
    for r in registrations:
        try:
            team = fmt.new_team(tournament.id, r["name"], r["player1"], r["player2"], r["birth_date"], r["gender"])
        except ValueError as e:
            try:
                team = fmt.new_team(tournament.id, r["name"], r["player1"], r["player2"])
            except ValueError:
                continue  # incomplete row
            warnings.append(f"{team.name}: {e}")
        if team.name.casefold() in known:
            skipped.append(team.name)
            continue
        known.add(team.name.casefold())
        db.add(team)
        imported.append(team.name)

    db.commit()
    await ws_manager.broadcast({"type": "TEAMS_UPDATED", "tournament_id": tournament_id})
    message = f"{len(imported)} {fmt.unit} erfolgreich importiert"
    if skipped:
        message += f", {len(skipped)} bereits vorhanden"
    return {"message": message, "teams": imported, "skipped": skipped, "warnings": warnings}


@router.get("/{tournament_id}/export/csv")
def export_standings_csv(tournament_id: int, db: Session = Depends(get_db)):
    fmt = format_of(_get(tournament_id, db))
    output = io.StringIO()
    writer = csv.writer(output, delimiter=";")
    writer.writerow(fmt.standings_csv_header())
    for s in calculate_standings(tournament_id, db):
        writer.writerow(fmt.standings_csv_row(s))

    output.seek(0)
    return StreamingResponse(
        io.BytesIO(output.getvalue().encode("utf-8-sig")),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename=turnier_ergebnisse_{tournament_id}.csv"}
    )


@router.get("/{tournament_id}/export/placement-csv")
def export_placement_csv(tournament_id: int, db: Session = Depends(get_db)):
    tournament = _get(tournament_id, db)
    fmt = format_of(tournament)
    output = io.StringIO()
    writer = csv.writer(output, delimiter=";")
    writer.writerow(fmt.placement_csv_header())
    for s in final_placement(tournament, db):
        writer.writerow(fmt.placement_csv_row(s))

    return StreamingResponse(
        io.BytesIO(output.getvalue().encode("utf-8-sig")),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename=endplatzierung_{tournament_id}.csv"}
    )


@router.get("/{tournament_id}/class-placement", response_model=List[ClassPlacementRow])
def get_class_placement(tournament_id: int, db: Session = Depends(get_db)):
    """The top 4 of each Altersklasse/Geschlecht from the final placement, for the report to the Kreis."""
    return _class_placement(_get(tournament_id, db), db)


@router.get("/{tournament_id}/export/class-placement-csv")
def export_class_placement_csv(tournament_id: int, db: Session = Depends(get_db)):
    output = io.StringIO()
    writer = csv.writer(output, delimiter=";")
    writer.writerow(["Klasse", "Platz in Klasse", "Name", "Geburtsdatum", "Geschlecht", "Gesamtplatz"])
    for r in _class_placement(_get(tournament_id, db), db):
        birth = datetime.date.fromisoformat(r["birth_date"]).strftime("%d.%m.%Y") if r["birth_date"] else ""
        writer.writerow([r["class_name"], r["class_place"], r["team_name"], birth, r["gender"] or "", r["place"]])

    return StreamingResponse(
        io.BytesIO(output.getvalue().encode("utf-8-sig")),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename=top4_je_klasse_{tournament_id}.csv"}
    )


def _class_placement(tournament: Tournament, db: Session) -> List[dict]:
    players = {t.id: t for t in tournament.teams}
    rows = top_per_class(final_placement(tournament, db), players, parse_age_classes(tournament.age_classes))
    return [{**r, "class_name": r["class"]} for r in rows]


@router.get("/{tournament_id}/export/pdf")
def export_archive_pdf(tournament_id: int, db: Session = Depends(get_db)):
    return Response(
        build_archive_pdf(_get(tournament_id, db), db),
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename=turnier_archiv_{tournament_id}.pdf"},
    )
