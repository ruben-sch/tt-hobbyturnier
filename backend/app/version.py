"""Which build is running: set at image build time, read from git when run from a checkout."""
import os
import subprocess
from functools import lru_cache
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
TAG_PREFIX = "tt-hobbyturnier-v"


def _git(*args: str) -> str | None:
    try:
        out = subprocess.run(
            ["git", *args], cwd=REPO_ROOT, capture_output=True, text=True, timeout=2, check=True
        )
    except (OSError, subprocess.SubprocessError):
        return None
    return out.stdout.strip() or None


def version_from_tag(described: str) -> str:
    """tt-hobbyturnier-v1.8.0-3-gabc1234 -> 1.8.0-3-gabc1234"""
    return described.removeprefix(TAG_PREFIX)


@lru_cache
def build_info() -> dict:
    """The image gets APP_VERSION/GIT_SHA/BUILD_TIME as build args (deploy.yml); a checkout
    (dev.sh, run.sh on the tournament laptop) asks git; without either it is "dev"."""
    version = os.getenv("APP_VERSION")
    sha = os.getenv("GIT_SHA")
    if not version:
        described = _git("describe", "--tags", "--match", f"{TAG_PREFIX}*", "--dirty")
        version = version_from_tag(described) if described else "dev"
    if not sha:
        sha = _git("rev-parse", "--short", "HEAD")
    return {"version": version, "sha": sha, "built_at": os.getenv("BUILD_TIME") or None}
