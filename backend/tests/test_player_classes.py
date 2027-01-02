"""Altersklassen/Geschlecht, the registration import and the top 4 per class (Vereinsturniere 2027)."""
import io
from datetime import date
from pathlib import Path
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

# The real mini registration form download (Dec 2026), names and contact data replaced: separate
# Vorname/Nachname columns plus a guardian name column, trailing spaces, lower case, quoted cells
# with commas, Junge/Mädchen, TT.MM.JJJJ, CRLF, no newline at the end
MINI_SHEET = (Path(__file__).parent / "fixtures" / "mini_anmeldungen_2027.csv").read_text(encoding="utf-8")

MINI_CLASSES = "AK I: 2014-2015\nAK II: 2016-2017\nAK III: 2018-"


def test_parse_age_classes():
    assert parse_age_classes(MINI_CLASSES + "\n\nSenioren: -1976") == [
        AgeClass("AK I", 2014, 2015), AgeClass("AK II", 2016, 2017), AgeClass("AK III", 2018, None),
        AgeClass("Senioren", None, 1976),
    ]
    assert parse_age_classes(None) == []
    assert parse_age_classes("U12: 2015-2015") == [AgeClass("U12", 2015, 2015)]
    for bad in ("AK I 2014-2015", "AK I: -"):
        with pytest.raises(ValueError, match="„AK I.*“ nicht lesbar. Format: Name: Jahrgang von-bis"):
            parse_age_classes(bad)
    with pytest.raises(ValueError, match="2016 liegt nach 2014"):
        parse_age_classes("AK I: 2016-2014")


@pytest.mark.parametrize("raw, iso", [
    ("24.03.2016", "2016-03-24"), ("2016-03-24", "2016-03-24"), ("24/03/2016", "2016-03-24"),
    ("24.03.16", "2016-03-24"), ("01.01.70", "1970-01-01"), ("24.03.30", "1930-03-24"),
    ("24.03.2016 00:00:00", "2016-03-24"),
    ("", None), (None, None),
])
def test_normalize_birth_date(raw, iso):
    assert normalize_birth_date(raw) == iso


def test_a_two_digit_year_of_this_year_stays_in_this_century():
    this_year = date.today().year
    assert normalize_birth_date(f"01.01.{this_year % 100:02d}") == f"{this_year}-01-01"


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


def test_top_per_class_orders_the_genders_like_the_kreis_report():
    players = {1: SimpleNamespace(birth_date=None, gender="d"), 2: SimpleNamespace(birth_date=None, gender="w"),
               3: SimpleNamespace(birth_date=None, gender="m"), 4: SimpleNamespace(birth_date=None, gender=None)}
    placement = [{"team_id": i, "place": i} for i in (1, 2, 3, 4)]
    assert [r["class"] for r in top_per_class(placement, players, [])] == [
        "männlich", "weiblich", "divers", "ohne Geschlecht"]  # not placement or alphabetical order


def test_top_per_class_puts_players_without_gender_into_their_age_class():
    classes = parse_age_classes("AK I: 2014-2015\nAK II: 2016-")
    players = {1: SimpleNamespace(birth_date="2016-01-01", gender="m"),
               2: SimpleNamespace(birth_date="2014-01-01", gender=None)}
    placement = [{"team_id": 1, "place": 1}, {"team_id": 2, "place": 2}]
    assert [r["class"] for r in top_per_class(placement, players, classes)] == [
        "AK I ohne Geschlecht", "AK II männlich"]


def test_read_a_google_forms_sheet():
    text = ("Zeitstempel,Vorname,Nachname,Geburtsdatum,Geschlecht,E-Mail der Eltern\n"
            "01.12.2026 10:00:00,Lena,Maier,24.03.2016,weiblich,a@b.de\n"
            ",,,,,\n"
            "01.12.2026 11:00:00,Tim,Roth,02.11.2015,männlich,\n")
    assert read_registrations(text) == [
        {"name": "Lena Maier", "player1": "", "player2": "", "birth_date": "24.03.2016", "gender": "weiblich"},
        {"name": "Tim Roth", "player1": "", "player2": "", "birth_date": "02.11.2015", "gender": "männlich"},
    ]


def test_read_the_mini_registration_form():
    assert [(r["name"], r["birth_date"], r["gender"]) for r in read_registrations(MINI_SHEET)] == [
        ("Arne Kramer", "18.09.2018", "Junge"),
        ("Daniel Weber", "10.04.2018", "Junge"),
        ("Jonas Weber", "27.04.2020", "Junge"),
        ("Mila Brandt", "04.07.2018", "Mädchen"),
    ]  # not the guardians' names ("max" twice would have skipped a child as already registered)


def test_a_name_column_counts_only_without_first_and_last_name():
    text = "Name der Eltern;Vorname;Nachname\nEva Roth;tim;  roth  \n"
    assert read_registrations(text)[0]["name"] == "Tim Roth"
    assert read_registrations("Name;Kontakt\nLea Berg;0170\n")[0]["name"] == "Lea Berg"
    assert read_registrations("Vorname;Nachname\nAnna-Lena;van Dyk\n")[0]["name"] == "Anna-Lena van Dyk"


def test_read_fixed_layouts():
    assert [r["name"] for r in read_registrations("Name\nAnna\nBernd")] == ["Anna", "Bernd"]
    teams = read_registrations("Teamname;Spieler1;Spieler2\nAsse;A;B")
    assert teams == [{"name": "Asse", "player1": "A", "player2": "B", "birth_date": "", "gender": ""}]
    assert read_registrations("Asse;A;B")[0] == {
        "name": "Asse", "player1": "A", "player2": "B", "birth_date": "", "gender": ""}
    assert read_registrations("") == []
    assert read_registrations("Name des Kindes;Geschlecht\nLea;w")[0] == {
        "name": "Lea", "player1": "", "player2": "", "birth_date": "", "gender": "w"}


@pytest.mark.parametrize("header", [
    "Name", "Spieler", "Teilnehmer", "Teilnehmerin", "Name des Kindes", "Vor- und Nachname"])
def test_a_name_column_is_found_after_other_columns(header):
    rows = read_registrations(f"Geburtsdatum;{header}\n24.03.2016;Lea Berg\n")
    assert [(r["name"], r["birth_date"]) for r in rows] == [("Lea Berg", "24.03.2016")]


@pytest.mark.parametrize("header", ["Team", "Teamname", "Mannschaft"])
def test_a_team_column_is_found_after_the_players(header):
    rows = read_registrations(f"Spieler 1;Spieler 2;{header}\nAnna;Bernd;Asse\n")
    assert rows == [{"name": "Asse", "player1": "Anna", "player2": "Bernd", "birth_date": "", "gender": ""}]


@pytest.mark.parametrize("text", [
    "Vorname;Familienname\nLea;Berg", "Vorname;Geburtsdatum\nLea Berg;2016", "Nachname;Geburtsdatum\nLea Berg;2016",
    "Vorname\nLea Berg",
])
def test_first_or_last_name_alone_makes_a_header(text):
    assert [r["name"] for r in read_registrations(text)] == ["Lea Berg"]


def test_a_fixed_header_cell_with_another_known_column_is_a_header():
    assert read_registrations("Name;Geburtsdatum\nLea;24.03.2016")[0]["birth_date"] == "24.03.2016"


def test_the_first_column_of_a_kind_wins():
    assert read_registrations("Name;Name Verein;Geburtsdatum\nLea;TTC;2016")[0]["name"] == "Lea"


def test_a_fixed_header_with_one_unknown_column_keeps_the_fixed_layout():
    assert read_registrations("Name;Verein\nAnna;TTC")[0] == {
        "name": "Anna", "player1": "TTC", "player2": "", "birth_date": "", "gender": ""}


@pytest.mark.parametrize("text, names", [
    ("\nVorname;Nachname\nLea;Berg\n", ["Lea Berg"]),           # blank line before the header
    ("Vorname;Nachname,Rufname\nLea;Berg\n", ["Lea Berg"]),      # as many ; as , counts as ;
    ("Vorname;Nachname;Notiz, frei\nLea;Berg;x\n", ["Lea Berg"]),
    ("Vorname,Nachname,Notiz; frei\nLea,Berg,x\n", ["Lea Berg"]),  # more , than ;
])
def test_the_delimiter_comes_from_the_header_line(text, names):
    assert [r["name"] for r in read_registrations(text)] == names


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


def test_import_the_mini_registration_form(client):
    t_id = singles(client, age_classes=MINI_CLASSES)
    res = client.post(f"/api/tournaments/{t_id}/teams/csv", files={
        "file": ("Anmeldungen.csv", io.BytesIO(MINI_SHEET.encode("utf-8-sig")), "text/csv")}).json()
    assert res["teams"] == ["Arne Kramer", "Daniel Weber", "Jonas Weber", "Mila Brandt"]
    assert (res["skipped"], res["warnings"]) == ([], [])

    players = {p["name"]: (p["birth_date"], p["gender"]) for p in client.get(f"/api/tournaments/{t_id}/teams").json()}
    assert players == {"Arne Kramer": ("2018-09-18", "m"), "Daniel Weber": ("2018-04-10", "m"),
                       "Jonas Weber": ("2020-04-27", "m"), "Mila Brandt": ("2018-07-04", "w")}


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
