import atexit
import contextlib
import os
import tempfile

# mutmut runs every mutant in its own worker process, several at once. Before the app
# (and its engine) is imported, give each worker its own database instead of the shared file.
if "MUTANT_UNDER_TEST" in os.environ and "DATABASE_URL" not in os.environ:
    _mutant_db = os.path.join(tempfile.gettempdir(), f"tt-mutmut-{os.getpid()}.db")
    os.environ["DATABASE_URL"] = f"sqlite:///{_mutant_db}"

    @atexit.register
    def _remove_mutant_db():
        with contextlib.suppress(OSError):
            os.remove(_mutant_db)

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from backend.app.auth import pin_attempts  # noqa: E402
from backend.app.database import Base, engine  # noqa: E402
from backend.app.main import app  # noqa: E402
from backend.app.mcp_server import mcp  # noqa: E402

# Sent on every request so the tests also pass where admin endpoints check the PIN.
ADMIN = {"X-Admin-Pin": "admin123"}

WIN_A = {"sets_a": 3, "sets_b": 0}
WIN_B = {"sets_a": 0, "sets_b": 3}


@pytest.fixture(autouse=True)
def no_pin_lockout():
    """Every test starts without failed admin-PIN attempts; all test clients share one address."""
    pin_attempts.clear()
    yield
    pin_attempts.clear()


@pytest.fixture
def clean_db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield
    Base.metadata.drop_all(bind=engine)


@pytest.fixture(scope="session")
def mcp_http():
    """Client that runs the app lifespan (MCP session manager), which may only start once per instance.
    mutmut runs the whole suite twice in one process, so a manager that already ran and shut down is
    marked as fresh again (its run() clears all other state on exit)."""
    mcp.session_manager._has_started = False
    with TestClient(app) as http:
        yield http


@pytest.fixture
def client(clean_db):
    return TestClient(app, headers=ADMIN)


@pytest.fixture
def t_id(client):
    return client.get("/api/tournaments").json()[0]["id"]


@pytest.fixture
def add_teams(client):
    def _add(t_id, count):
        ids = []
        for i in range(count):
            res = client.post(f"/api/tournaments/{t_id}/teams", json={
                "name": f"Team {i}", "player1_name": f"P{i}A", "player2_name": f"P{i}B"
            })
            assert res.status_code == 200
            ids.append(res.json()["id"])
        return ids
    return _add


@pytest.fixture
def play(client):
    """Enters results for a match from a string like "AABB" (winner side per game, in game order)."""
    def _play(match_id, winners):
        for side in winners:
            match = client.get(f"/api/matches/{match_id}").json()
            game = next(g for g in sorted(match["individual_games"], key=lambda g: g["game_order"])
                        if not g["is_completed"])
            res = client.post(f"/api/matches/{match_id}/games/{game['id']}/result",
                              json=WIN_A if side == "A" else WIN_B)
            assert res.status_code == 200
        return client.get(f"/api/matches/{match_id}").json()
    return _play
