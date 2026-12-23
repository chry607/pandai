import logging
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI

import contests
import publish
import submissions
import tasks
import ticker
import usage
from auth import current_user

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")


@asynccontextmanager
async def lifespan(_app):
    usage.start_hourly_sync()  # admin dashboard figures; each part needs its own credentials
    ticker.start()             # records gradings, runs contests
    yield

app = FastAPI(title="ICAIC API", lifespan=lifespan)
app.include_router(publish.router)
app.include_router(submissions.router)
app.include_router(tasks.router)
app.include_router(contests.router)


@app.get("/")
def root():
    """Render's health check, and how the website wakes a sleeping API: it must not touch the database."""
    return {"status": "ok"}


@app.get("/me")
def me(user=Depends(current_user)):
    return {"email": user["email"], "name": user["name"], "role": user["role"]}
