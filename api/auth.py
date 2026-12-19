"""Personal tokens: `Authorization: Bearer icaic_...`, stored as sha256 in api_tokens."""
import hashlib
import secrets

from fastapi import Depends, Header, HTTPException

from db import get_conn

PREFIX = "icaic_"


def new_token() -> tuple[str, str]:
    """(token shown once, hash to store)."""
    token = PREFIX + secrets.token_urlsafe(32)
    return token, hash_token(token)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def current_user(authorization: str | None = Header(default=None), conn=Depends(get_conn)) -> dict:
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not token.startswith(PREFIX):
        raise HTTPException(401, "missing or malformed token: run `icaic login`")
    user = conn.execute(
        """update api_tokens t set last_used_at = now() from users u
           where t.token_hash = %s and t.revoked_at is null and u.id = t.user_id and u.allowlisted
           returning u.id, u.email, u.name, u.role""", (hash_token(token),)).fetchone()
    if user is None:
        raise HTTPException(401, "invalid or revoked token")
    return user


def require_role(*roles: str):
    def check(user: dict = Depends(current_user)) -> dict:
        if user["role"] not in roles:
            raise HTTPException(403, f"needs role {' or '.join(roles)}")
        return user
    return check
