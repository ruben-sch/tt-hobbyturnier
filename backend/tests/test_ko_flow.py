import pytest


def start_ko(client, t_id, team_count):
    seeds = [s["team_id"] for s in client.get(f"/api/tournaments/{t_id}/standings").json()]
    res = client.post(f"/api/tournaments/{t_id}/rounds/start-ko", params={"team_count": team_count})
    assert res.status_code == 200
    return seeds, res.json()


def by_slot(round_data):
    return sorted(round_data["team_matches"], key=lambda m: m["ko_slot"])


def test_semifinal_to_final_with_deciding_doubles(client, t_id, add_teams, play):
    add_teams(t_id, 4)
    seeds, semis = start_ko(client, t_id, 4)

    assert semis["round_type"] == "ko"
    assert semis["ko_stage"] == "Halbfinale"
    sf1, sf2 = by_slot(semis)
    assert (sf1["team_a_id"], sf1["team_b_id"]) == (seeds[0], seeds[3])
    assert (sf2["team_a_id"], sf2["team_b_id"]) == (seeds[1], seeds[2])

    # Next stage only after all matches are finished
    res = client.post(f"/api/tournaments/{t_id}/rounds/advance-ko")
    assert res.status_code == 400

    # First to 3 wins ends the match, the 4th single is not needed
    sf1_done = play(sf1["id"], "AAA")
    assert sf1_done["is_completed"] is True
    assert (sf1_done["score_a"], sf1_done["score_b"]) == (3, 0)
    assert sf1_done["winner_team_id"] == seeds[0]

    # 2:2 adds the deciding doubles as 5th game
    sf2_tied = play(sf2["id"], "ABAB")
    assert sf2_tied["is_completed"] is False
    assert len(sf2_tied["individual_games"]) == 5
    doubles = next(g for g in sf2_tied["individual_games"] if g["game_order"] == 5)
    assert doubles["is_doubles"] is True

    sf2_done = play(sf2["id"], "B")
    assert sf2_done["is_completed"] is True

    assert (sf2_done["score_a"], sf2_done["score_b"]) == (2, 3)
    assert sf2_done["winner_team_id"] == seeds[2]

    res = client.post(f"/api/tournaments/{t_id}/rounds/advance-ko")
    assert res.status_code == 200
    final = res.json()
    assert final["ko_stage"] == "Finale"
    assert final["round_number"] == semis["round_number"] + 1
    final_match, third_place = by_slot(final)
    assert (final_match["team_a_id"], final_match["team_b_id"]) == (seeds[0], seeds[2])
    assert final_match["ko_label"] == "Finale"
    # The semifinal losers play for place 3 in the same round
    assert (third_place["team_a_id"], third_place["team_b_id"]) == (seeds[3], seeds[1])
    assert third_place["ko_label"] == "Spiel um Platz 3"

    ko_tree = client.get(f"/api/monitors/{t_id}/dashboard").json()["ko_tree"]
    assert [stage["stage"] for stage in ko_tree] == ["Halbfinale", "Finale"]
    assert ko_tree[0]["matches"][0]["winner_team_id"] == seeds[0]


def test_quarterfinal_seeding_and_semifinal_pairings(client, t_id, add_teams, play):
    add_teams(t_id, 8)
    seeds, quarters = start_ko(client, t_id, 8)

    assert quarters["ko_stage"] == "Viertelfinale"
    pairs = [(m["team_a_id"], m["team_b_id"]) for m in by_slot(quarters)]
    assert pairs == [(seeds[0], seeds[7]), (seeds[3], seeds[4]), (seeds[1], seeds[6]), (seeds[2], seeds[5])]

    for m in by_slot(quarters):
        play(m["id"], "AAA")

    semis = client.post(f"/api/tournaments/{t_id}/rounds/advance-ko").json()
    assert semis["ko_stage"] == "Halbfinale"
    pairs = [(m["team_a_id"], m["team_b_id"]) for m in by_slot(semis)]
    assert pairs == [(seeds[0], seeds[3]), (seeds[1], seeds[2])]


def test_ko_needs_enough_teams(client, t_id, add_teams):
    add_teams(t_id, 3)
    res = client.post(f"/api/tournaments/{t_id}/rounds/start-ko", params={"team_count": 4})
    assert res.status_code == 400
    assert "Nicht genügend Teams" in res.json()["detail"]


def test_advance_without_ko_round(client, t_id):
    res = client.post(f"/api/tournaments/{t_id}/rounds/advance-ko")
    assert res.status_code == 400
    assert "Keine vorherige KO-Runde" in res.json()["detail"]


def test_correcting_a_single_away_from_2_2_drops_the_deciding_doubles(client, t_id, add_teams, play):
    add_teams(t_id, 4)
    _, semis = start_ko(client, t_id, 4)
    sf = by_slot(semis)[0]

    tied = play(sf["id"], "ABAB")
    assert len(tied["individual_games"]) == 5
    play(sf["id"], "B")

    # Game 2 was actually won by A: 3:1 after the singles, doubles no longer counts
    game2 = next(g for g in tied["individual_games"] if g["game_order"] == 2)
    res = client.post(f"/api/matches/{sf['id']}/games/{game2['id']}/result", json={"sets_a": 3, "sets_b": 2})
    assert res.status_code == 200

    m = client.get(f"/api/matches/{sf['id']}").json()
    assert len(m["individual_games"]) == 4
    assert (m["score_a"], m["score_b"], m["is_completed"]) == (3, 1, True)
    assert m["winner_team_id"] == sf["team_a_id"]


def test_advancing_closes_the_finished_ko_round(client, t_id, add_teams, play):
    add_teams(t_id, 4)
    _, semis = start_ko(client, t_id, 4)
    for m in by_slot(semis):
        play(m["id"], "AAA")

    final = client.post(f"/api/tournaments/{t_id}/rounds/advance-ko").json()

    rounds = {r["id"]: r for r in client.get(f"/api/tournaments/{t_id}/rounds").json()}
    assert (rounds[semis["id"]]["is_completed"], rounds[semis["id"]]["is_active"]) == (True, False)
    assert (rounds[final["id"]]["is_completed"], rounds[final["id"]]["is_active"]) == (False, True)

    data = client.get(f"/api/monitors/{t_id}/dashboard").json()
    assert (data["current_round"], data["ko_stage"]) == (final["round_number"], "Finale")


def test_deciding_doubles_uses_the_registered_players(client, t_id, add_teams, play):
    add_teams(t_id, 4)
    _, semis = start_ko(client, t_id, 4)
    sf = by_slot(semis)[0]

    tied = play(sf["id"], "ABAB")

    doubles = next(g for g in tied["individual_games"] if g["is_doubles"])
    assert (doubles["player_a_name"], doubles["player_b_name"]) == ("P0A / P0B", "P3A / P3B")


@pytest.mark.parametrize("team_count", [2, 6, 16])
def test_ko_starts_with_4_or_8_teams_only(client, t_id, add_teams, team_count):
    add_teams(t_id, 16)
    res = client.post(f"/api/tournaments/{t_id}/rounds/start-ko", params={"team_count": team_count})
    assert res.status_code == 400
    assert "4 oder 8 Teams" in res.json()["detail"]


def test_nothing_follows_the_final(client, t_id, add_teams, play):
    add_teams(t_id, 4)
    _, semis = start_ko(client, t_id, 4)
    for m in by_slot(semis):
        play(m["id"], "AAA")
    final = client.post(f"/api/tournaments/{t_id}/rounds/advance-ko").json()
    play(final["team_matches"][0]["id"], "AAA")

    res = client.post(f"/api/tournaments/{t_id}/rounds/advance-ko")
    assert res.status_code == 400
    assert "Das Finale ist die letzte KO-Runde" in res.json()["detail"]


def finish_ko(client, t_id, play):
    _, semis = start_ko(client, t_id, 4)
    for m in by_slot(semis):
        play(m["id"], "AAA")
    final = client.post(f"/api/tournaments/{t_id}/rounds/advance-ko").json()
    for m in by_slot(final):  # final and Spiel um Platz 3
        play(m["id"], "AAA")
    return semis


def test_no_swiss_round_once_the_ko_phase_started(client, t_id, add_teams, play):
    add_teams(t_id, 4)
    _, semis = start_ko(client, t_id, 4)
    for m in by_slot(semis):
        play(m["id"], "AAA")
    client.post(f"/api/rounds/{semis['id']}/complete")

    res = client.post(f"/api/tournaments/{t_id}/rounds/next-swiss")
    assert res.status_code == 400
    assert "KO-Phase" in res.json()["detail"]


def test_ko_starts_only_once(client, t_id, add_teams, play):
    add_teams(t_id, 4)
    finish_ko(client, t_id, play)
    final = client.get(f"/api/tournaments/{t_id}/rounds").json()[-1]
    client.post(f"/api/rounds/{final['id']}/complete")

    res = client.post(f"/api/tournaments/{t_id}/rounds/start-ko", params={"team_count": 4})
    assert res.status_code == 400
    assert "bereits gestartet" in res.json()["detail"]


def test_deleting_the_ko_rounds_allows_swiss_and_ko_again(client, t_id, add_teams, play):
    add_teams(t_id, 4)
    _, semis = start_ko(client, t_id, 4)
    assert client.delete(f"/api/rounds/{semis['id']}").status_code == 200

    assert client.post(f"/api/tournaments/{t_id}/rounds/next-swiss").status_code == 200


def test_final_round_ends_the_ko_phase_and_decides_places_1_to_4(client, t_id, add_teams, play):
    add_teams(t_id, 6)
    seeds, semis = start_ko(client, t_id, 4)
    sf1, sf2 = by_slot(semis)
    play(sf1["id"], "BBB")  # seed 4 beats seed 1
    play(sf2["id"], "AAA")  # seed 2 beats seed 3

    placement = client.get(f"/api/tournaments/{t_id}/placement").json()
    # Semis done, final not drawn yet: finalists by Swiss rank, then the semifinal losers, then the rest
    assert [p["team_id"] for p in placement] == [seeds[1], seeds[3], seeds[0], seeds[2], seeds[4], seeds[5]]

    final_match, third_place = by_slot(client.post(f"/api/tournaments/{t_id}/rounds/advance-ko").json())
    play(final_match["id"], "AAA")  # seed 4 wins the final
    play(third_place["id"], "BBB")  # seed 3 wins place 3

    res = client.post(f"/api/tournaments/{t_id}/rounds/advance-ko")
    assert res.status_code == 400
    assert "Finale" in res.json()["detail"]

    placement = client.get(f"/api/tournaments/{t_id}/placement").json()
    assert [p["team_id"] for p in placement] == [seeds[3], seeds[1], seeds[2], seeds[0], seeds[4], seeds[5]]
    assert [p["place"] for p in placement] == [1, 2, 3, 4, 5, 6]
    assert placement[0]["swiss_rank"] == 4

    csv_text = client.get(f"/api/tournaments/{t_id}/export/placement-csv").content.decode("utf-8-sig")
    lines = csv_text.strip().splitlines()
    assert lines[0] == "Platz;Mannschaft;Spieler 1;Spieler 2;Platz Vorrunde"
    assert lines[1].startswith("1;") and lines[1].endswith(";4")

    pdf = client.get(f"/api/tournaments/{t_id}/export/pdf")
    assert pdf.status_code == 200


def test_quarterfinal_losers_are_placed_5_to_8_by_swiss_rank(client, t_id, add_teams, play):
    add_teams(t_id, 9)
    seeds, quarters = start_ko(client, t_id, 8)
    for m in by_slot(quarters):
        play(m["id"], "AAA")

    placement = client.get(f"/api/tournaments/{t_id}/placement").json()
    assert [p["team_id"] for p in placement][4:] == [seeds[4], seeds[5], seeds[6], seeds[7], seeds[8]]


def test_placement_without_ko_is_the_swiss_standings(client, t_id, add_teams):
    add_teams(t_id, 3)
    standings = client.get(f"/api/tournaments/{t_id}/standings").json()
    placement = client.get(f"/api/tournaments/{t_id}/placement").json()
    assert [p["team_id"] for p in placement] == [s["team_id"] for s in standings]
