"""Urkunden: the list of certificates from the final placement (backend/app/certificates.py)."""
from backend.tests.test_ko_flow import by_slot, start_ko


def get(client, t_id):
    res = client.get(f"/api/tournaments/{t_id}/certificates")
    assert res.status_code == 200
    return res.json()


def test_one_certificate_per_player_once_the_finale_round_is_played(client, t_id, add_teams, play):
    add_teams(t_id, 5)
    seeds, semis = start_ko(client, t_id, 4)
    for m in by_slot(semis):
        play(m["id"], "AAA")
    assert get(client, t_id)["final"] is False

    final_match, third_place = by_slot(client.post(f"/api/tournaments/{t_id}/rounds/advance-ko").json())
    play(final_match["id"], "AAA")
    assert get(client, t_id)["final"] is False  # Spiel um Platz 3 still open
    play(third_place["id"], "BBB")

    data = get(client, t_id)
    assert data["final"] is True and data["split"] is False
    rows = data["certificates"]
    assert len(rows) == 10  # 5 teams with 2 players each
    placement = client.get(f"/api/tournaments/{t_id}/placement").json()
    winner = placement[0]
    assert [(r["name"], r["place"], r["group"]) for r in rows[:2]] == [
        (winner["player1"], 1, None), (winner["player2"], 1, None)]
    assert [r["place"] for r in rows] == [1, 1, 2, 2, 3, 3, 4, 4, 5, 5]
    assert [r["preselected"] for r in rows].count(True) == 8
    assert len({r["key"] for r in rows}) == 10


def test_without_ko_the_placement_is_final_once_the_tournament_is_closed(client, t_id, add_teams):
    add_teams(t_id, 2)
    assert get(client, t_id)["final"] is False
    client.put(f"/api/tournaments/{t_id}", json={"is_active": False})
    assert get(client, t_id)["final"] is True


def test_ko_running_is_not_final_even_when_closed(client, t_id, add_teams):
    add_teams(t_id, 4)
    start_ko(client, t_id, 4)
    client.put(f"/api/tournaments/{t_id}", json={"is_active": False})
    assert get(client, t_id)["final"] is False


def test_singles_with_age_classes_are_split_by_class_and_gender(client):
    t_id = client.post("/api/tournaments", json={
        "name": "mini-Meisterschaften", "is_singles": True, "age_classes": "AK I: 2014-2015\nAK II: 2016-",
    }).json()["id"]
    for name, birth, gender in [("Lena Maier", "2016-03-24", "w"), ("Tim Roth", "2015-11-02", "m"),
                                ("Ole Berg", "2018-05-05", "m"), ("Mia Kurz", "2017-07-07", "w"),
                                ("Ben Ott", "2014-01-01", "m")]:
        client.post(f"/api/tournaments/{t_id}/teams", json={"name": name, "birth_date": birth, "gender": gender})

    data = get(client, t_id)
    assert data["split"] is True
    groups = [(r["group"], r["place"]) for r in data["certificates"]]
    assert groups == [("AK I männlich", 1), ("AK I männlich", 2), ("AK II männlich", 1),
                      ("AK II weiblich", 1), ("AK II weiblich", 2)]
    assert all(r["key"].endswith("-0") for r in data["certificates"])
    assert sorted(r["overall_place"] for r in data["certificates"]) == [1, 2, 3, 4, 5]


def test_unknown_tournament(client):
    assert client.get("/api/tournaments/999/certificates").status_code == 404
