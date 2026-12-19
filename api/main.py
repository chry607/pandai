from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI

import publish
import usage
from auth import current_user


@asynccontextmanager
async def lifespan(_app):
    usage.start_hourly_sync()  # admin dashboard figures; each part needs its own credentials
    yield

app = FastAPI(title="ICAIC API", lifespan=lifespan)
app.include_router(publish.router)


@app.get("/")
def root():
    return {"message": "Hello, World!"}


@app.get("/me")
def me(user=Depends(current_user)):
    return {"email": user["email"], "name": user["name"], "role": user["role"]}
