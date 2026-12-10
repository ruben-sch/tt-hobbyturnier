"""Altersklassen/Geschlecht, the registration import and the top 4 per class (Vereinsturniere 2027)."""
import io
from types import SimpleNamespace

import pytest

from backend.app.participant_import import read_registrations
from backend.app.player_classes import (
    AgeClass,
    class_label,
    normalize_birth_date,
    normalize_gender,
    parse_age_classes,
    top_per_class,
)

MINI_CLASSES = "AK I: 2014-2015\nAK II: 2016-2017\nAK III: 2018-"


def test_parse_age_classes():
    assert parse_age_classes(MINI_CLASSES + "\n\nSenioren: -1976") == [
        AgeClass("AK I", 2014, 2015), AgeClass("AK II", 2016, 2017), AgeClass("AK III", 2018, None),
        AgeClass("Senioren", None, 1976),
    ]
    assert parse_age_classes(None) == []
    for bad in ("AK I 2014-2015", "AK I: -", "AK I: 2016-2014"):
        with pytest.raises(ValueError):
            parse_age_classes(bad)


@pytest.mark.parametrize("raw, iso", [
    ("24.03.2016", "2016-03-24"), ("2016-03-24", "2016-03-24"), ("24/03/2016", "2016-03-24"),
    ("24.03.16", "2016-03-24"), ("01.01.70", "1970-01-01"), ("24.03.2016 00:00:00", "2016-03-24"),
    ("", None), (None, None),
])
def test_normalize_birth_date(raw, iso):
    assert normalize_birth_date(raw) == iso


def test_unreadable_birth_date():
    with pytest.raises(ValueError, match="Geburtsdatum"):
        normalize_birth_date("März 2016")


@pytest.mark.parametrize("raw, gender", [
    ("m", "m"), ("männlich", "m"), ("Junge", "m"), ("Herren", "m"), ("male", "m"), ("maennlich", "m"),
    ("w", "w"), ("weiblich", "w"), ("Mädchen", "w"), ("Maedchen", "w"), ("Damen", "w"), ("female", "w"),
    ("divers", "d"), ("", None),
])
def test_normalize_gender(raw, gender):
    assert normalize_gender(raw) == gender


def test_unknown_gender():
    with pytest.raises(ValueError, match="Geschlecht"):
        normalize_gender("x")


def test_class_label():
    classes = parse_age_classes(MINI_CLASSES)
    assert class_label("2015-06-01", "w", classes) == "AK I weiblich"
    assert class_label("2019-06-01", "m", classes) == "AK III männlich"
    assert class_label("2010-06-01", "m", classes) == "ohne Altersklasse männlich"
    assert class_label(None, None, classes) == "ohne Altersklasse ohne Geschlecht"
    assert class_label("2015-06-01", "w", []) == "weiblich"


def test_top_per_class_keeps_the_placement_order_and_the_class_order():
    classes = parse_age_classes("AK I: 2014-2015\nAK II: 2016-")
    born = {1: ("2016-01-01", "m"), 2: ("2014-01-01", "w"), 3: ("2014-05-01", "m"), 4: ("2017-01-01", "m"),
            5: ("2016-02-01", "m"), 6: ("2016-03-01", "m"), 7: ("2016-04-01", "m")}
    players = {i: SimpleNamespace(birth_date=b, gender=g) for i, (b, g) in born.items()}
    placement = [{"team_id": i, "place": i} for i in (1, 2, 3, 4, 5, 6, 7)]

    rows = top_per_class(placement, players, classes)
    assert [(r["class"], r["class_place"], r["team_id"]) for r in rows] == [
        ("AK I männlich", 1, 3), ("AK I weiblich", 1, 2),
        ("AK II männlich", 1, 1), ("AK II männlich", 2, 4), ("AK II männlich", 3, 5), ("AK II männlich", 4, 6),
    ]  # player 7 is 5th in AK II männlich


def test_read_a_google_forms_sheet():
    text = ("Zeitstempel,Vorname,Nachname,Geburtsdatum,Geschlecht,E-Mail der Eltern\n"
            "01.12.2026 10:00:00,Lena,Maier,24.03.2016,weiblich,a@b.de\n"
            ",,,,,\n"
            "01.12.2026 11:00:00,Tim,Roth,02.11.2015,männlich,\n")
    assert read_registrations(text) == [
        {"name": "Lena Maier", "player1": "", "player2": "", "birth_date": "24.03.2016", "gender": "weiblich"},
        {"name": "Tim Roth", "player1": "", "player2": "", "birth_date": "02.11.2015", "gender": "männlich"},
    ]


def test_read_fixed_layouts():
    assert [r["name"] for r in read_registrations("Name\nAnna\nBernd")] == ["Anna", "Bernd"]
    teams = read_registrations("Teamname;Spieler1;Spieler2\nAsse;A;B")
    assert teams == [{"name": "Asse", "player1": "A", "player2": "B", "birth_date": "", "gender": ""}]
    assert read_registrations("Asse;A;B")[0]["player2"] == "B"
    assert read_registrations("") == []
    assert read_registrations("Name des Kindes;Geschlecht\nLea;w")[0] == {
        "name": "Lea", "player1": "", "player2": "", "birth_date": "", "gender": "w"}


# --- API -----------------------------------------------------------------------------------------

def singles(client, **extra):
    res = client.post("/api/tournaments", json={"name": "Minis", "is_singles": True, "best_of_sets": 3, **extra})
    assert res.status_code == 200, res.text
    return res.json()["id"]


def upload(client, t_id, text):
    return client.post(f"/api/tournaments/{t_id}/teams/csv",
                       files={"file": ("anmeldungen.csv", io.BytesIO(text.encode()), "text/csv")}).json()


def test_import_sheet_twice_skips_known_players_and_reports_bad_cells(client):
    t_id = singles(client, age_classes=MINI_CLASSES)
    sheet = ("Zeitstempel;Vorname;Nachname;Geburtsdatum;Geschlecht\n"
             "x;Lena;Maier;24.03.2016;Mädchen\n"
             "x;Tim;Roth;irgendwann;Junge\n")
    res = upload(client, t_id, sheet)
    assert res["teams"] == ["Lena Maier", "Tim Roth"]
    assert res["warnings"] == ["Tim Roth: Geburtsdatum „irgendwann“ nicht lesbar (z. B. 24.03.2016)."]

    res = upload(client, t_id, sheet + "x;Ole;Berg;05.05.2018;m\n")
    assert res["teams"] == ["Ole Berg"]
    assert res["skipped"] == ["Lena Maier", "Tim Roth"]
    assert res["message"] == "1 Spieler erfolgreich importiert, 2 bereits vorhanden"

    players = {p["name"]: p for p in client.get(f"/api/tournaments/{t_id}/teams").json()}
    assert (players["Lena Maier"]["birth_date"], players["Lena Maier"]["gender"]) == ("2016-03-24", "w")
    assert players["Tim Roth"]["birth_date"] is None


def test_late_registration_by_hand_with_birth_date_and_gender(client):
    t_id = singles(client)
    res = client.post(f"/api/tournaments/{t_id}/teams",
                      json={"name": "Mia Kurz", "birth_date": "07.07.2017", "gender": "w"})
    assert res.status_code == 200
    assert (res.json()["birth_date"], res.json()["gender"]) == ("2017-07-07", "w")

    res = client.post(f"/api/tournaments/{t_id}/teams", json={"name": "X", "gender": "?"})
    assert res.status_code == 400


def test_age_classes_are_validated(client):
    res = client.post("/api/tournaments", json={"name": "X", "is_singles": True, "age_classes": "AK I"})
    assert res.status_code == 400
    t_id = singles(client)
    assert client.put(f"/api/tournaments/{t_id}", json={"age_classes": "U11: 2016-"}).status_code == 200
    assert client.put(f"/api/tournaments/{t_id}", json={"age_classes": "kaputt"}).status_code == 400
    assert client.get(f"/api/tournaments/{t_id}").json()["age_classes"] == "U11: 2016-"


def test_top_4_per_class_export(client):
    t_id = singles(client, age_classes="AK I: 2014-2015\nAK II: 2016-")
    upload(client, t_id, "Vorname;Nachname;Geburtsdatum;Geschlecht\n"
                         "Lena;Maier;24.03.2016;w\nTim;Roth;02.11.2015;m\nOle;Berg;05.05.2018;m\n")

    rows = client.get(f"/api/tournaments/{t_id}/class-placement").json()
    assert [(r["class_name"], r["class_place"], r["team_name"]) for r in rows] == [
        ("AK I männlich", 1, "Tim Roth"), ("AK II männlich", 1, "Ole Berg"), ("AK II weiblich", 1, "Lena Maier"),
    ]

    lines = client.get(f"/api/tournaments/{t_id}/export/class-placement-csv").content.decode("utf-8-sig").splitlines()
    assert lines[0] == "Klasse;Platz in Klasse;Name;Geburtsdatum;Geschlecht;Gesamtplatz"
    assert lines[1].startswith("AK I männlich;1;Tim Roth;02.11.2015;m;")
