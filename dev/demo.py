"""Everything on this computer, with demo data: `make demo`, then http://localhost:3100.

Postgres runs in Docker (dev/pg.py); sign-in, the judge and file storage are the local stand-ins in
this folder. Nothing touches Neon, Modal, R2 or Hugging Face. Every start begins with fresh demo
data; --keep continues with the last one. Ctrl-C stops everything except Postgres.
"""
import os
import signal
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import pg

ROOT = Path(__file__).resolve().parents[1]
PORTS = {"auth": 4000, "api": 8000, "web": 3100}  # `npm run dev`, which uses Neon, is on 3000


def wait_for(name: str, process: subprocess.Popen):
    port = PORTS[name]
    for _ in range(120):
        if process.poll() is not None:
            sys.exit(f"{name} stopped before it answered; its own message is above")
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{port}/", timeout=2)
            return
        except urllib.error.HTTPError:
            return  # it answers
        except OSError:
            time.sleep(0.5)
    sys.exit(f"{name} did not answer on port {port}")


def main():
    keep = "--keep" in sys.argv
    env = os.environ | {
        "PYTHONPATH": f"{ROOT}{os.pathsep}{ROOT / 'api'}",
        "DATABASE_URL": pg.url("icaic_demo", fresh=not keep),
        "NEON_AUTH_BASE_URL": f"http://localhost:{PORTS['auth']}/auth",
        "NEON_AUTH_JWKS_URL": f"http://127.0.0.1:{PORTS['auth']}/auth/jwks",
        "NEON_AUTH_COOKIE_SECRET": "only-for-the-local-demo-only-for-the-local-demo",
        "API_URL": f"http://localhost:{PORTS['api']}",
        # these would come from web/.env.development.local and lead to the real Neon
        "NEON_API_KEY": "", "NEON_BRANCH_ID": "", "NEON_FUNCTION_HOST_SUFFIX": "",
        "NEON_REALTIME_URL": "", "NEON_REALTIME_SECRET": "",
    }
    running = []

    def run(name, *cmd, cwd=ROOT):
        try:  # on macOS two programs can be on one port, and the browser picks either
            socket.create_connection(("localhost", PORTS[name]), 1).close()
            sys.exit(f"port {PORTS[name]} is taken: stop the program that uses it first")
        except OSError:
            pass
        running.append(subprocess.Popen(cmd, cwd=cwd, env=env))
        wait_for(name, running[-1])

    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    try:
        subprocess.run([sys.executable, "admin.py", "migrate"], cwd=ROOT / "api", env=env, check=True)
        run("auth", "node", "dev/auth.mjs")
        if not keep:
            subprocess.run([sys.executable, "dev/seed.py"], cwd=ROOT, env=env, check=True)
        run("api", sys.executable, "-m", "uvicorn", "local_api:app", "--app-dir", "dev", "--port", str(PORTS["api"]),
            "--log-level", "warning")
        web = ["npx", "next", *(["start"] if "--built" in sys.argv else ["dev"]), "-H", "127.0.0.1", "-p", str(PORTS["web"])]
        run("web", *web, cwd=ROOT / "web")
        print(f"\nhttp://localhost:{PORTS['web']}   password for everyone: practice-demo\n"
              "  900000000 admin   900000001 problem setter   202400001 to 202400008 students\n", flush=True)
        running[-1].wait()
    except KeyboardInterrupt:
        pass
    finally:
        for p in reversed(running):
            p.terminate()


if __name__ == "__main__":
    main()
