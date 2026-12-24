"""The saved token, and HTTP: the platform's API and presigned storage links. Standard library only."""
import json
import os
import urllib.error
import urllib.request
from pathlib import Path

DEFAULT_API = os.environ.get("PANDAI_API", "https://pandai-jdue.onrender.com")  # production API on Render
CONFIG = Path(os.environ.get("PANDAI_CONFIG", Path.home() / ".config" / "icaic" / "config.json"))


class ApiError(Exception):
    def __init__(self, message, status=None):
        super().__init__(message)
        self.status = status


def load_config() -> dict:
    """PANDAI_TOKEN wins over the saved token: on Kaggle and Colab it comes from a notebook secret."""
    cfg = json.loads(CONFIG.read_text()) if CONFIG.exists() else {}
    if DEFAULT_API and not cfg.get("api"):
        cfg["api"] = DEFAULT_API
    if os.environ.get("PANDAI_TOKEN"):
        cfg["token"] = os.environ["PANDAI_TOKEN"]
    return cfg


def save_config(cfg: dict):
    CONFIG.parent.mkdir(parents=True, exist_ok=True)
    CONFIG.touch(mode=0o600)
    CONFIG.write_text(json.dumps(cfg, indent=1))


def request(cfg: dict, method: str, path: str, body=None):
    """An open response from the API. The free server sleeps when idle and needs a minute to wake."""
    if not cfg.get("token") or not cfg.get("api"):
        raise ApiError("not logged in: run `pandai login`")
    req = urllib.request.Request(
        cfg["api"].rstrip("/") + path, method=method,
        data=None if body is None else json.dumps(body).encode(),
        headers={"Authorization": f"Bearer {cfg['token']}", "Content-Type": "application/json"})
    try:
        return urllib.request.urlopen(req, timeout=180)
    except urllib.error.HTTPError as e:
        try:
            detail = json.loads(e.read()).get("detail", e.reason)
        except ValueError:
            detail = e.reason
        raise ApiError(detail if isinstance(detail, str) else json.dumps(detail), e.code) from None
    except (urllib.error.URLError, TimeoutError) as e:
        raise ApiError(f"cannot reach {cfg['api']}: {getattr(e, 'reason', e)}") from None


def api(cfg: dict, method: str, path: str, body=None) -> dict:
    with request(cfg, method, path, body) as r:
        return json.loads(r.read() or b"{}")


def upload(slot: dict, file: Path):
    """PUT a file to the storage link the API gave out (slot: its answer with upload_url, headers)."""
    with open(file, "rb") as f:
        req = urllib.request.Request(slot["upload_url"], data=f, method="PUT",
                                     headers=slot["headers"] | {"Content-Length": str(file.stat().st_size)})
        try:
            urllib.request.urlopen(req, timeout=3600).close()
        except OSError as e:
            raise ApiError(f"upload failed: {e}") from None


def download(source, dest):
    """source: a URL or an open response. dest: a path or an open binary file."""
    try:
        with (urllib.request.urlopen(source, timeout=300) if isinstance(source, str) else source) as r:
            out = open(dest, "wb") if isinstance(dest, (str, Path)) else dest
            try:
                while piece := r.read(2**20):
                    out.write(piece)
            finally:
                if out is not dest:
                    out.close()
    except OSError as e:
        raise ApiError(f"download failed: {e}") from None
