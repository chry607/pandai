from fastapi import Depends, FastAPI

import publish
from auth import current_user

app = FastAPI(title="ICAIC API")
app.include_router(publish.router)


@app.get("/")
def root():
    return {"message": "Hello, World!"}


@app.get("/me")
def me(user=Depends(current_user)):
    return {"email": user["email"], "name": user["name"], "role": user["role"]}
