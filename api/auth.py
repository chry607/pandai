"""Who is calling. Two kinds of `Authorization: Bearer ...`:

- a personal token `icaic_...` (the CLI), stored as sha256 in api_tokens;
- a Neon Auth JWT (the website's server, on behalf of the signed-in user), checked against the
  branch's public keys at NEON_AUTH_JWKS_URL. Its `sub` is the Neon Auth user id.
"""
import hashlib
import os
import secrets
from functools import cache

import jwt
from fastapi import Depends, Header, HTTPException

from db import get_conn

PREFIX = "icaic_"


def new_token() -> tuple[str, str]:
    """(token shown once, hash to store)."""
    token = PREFIX + secrets.token_urlsafe(32)
    return token, hash_token(token)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


@cache
def _jwks() -> jwt.PyJWKClient:
    url = os.environ.get("NEON_AUTH_JWKS_URL")
    if not url:
        raise HTTPException(503, "website sign-in is not set up on the API (NEON_AUTH_JWKS_URL)")
    return jwt.PyJWKClient(url, cache_keys=True, lifespan=3600)


def _jwt_user(token: str, conn) -> dict:
    try:
        key = _jwks().get_signing_key_from_jwt(token).key
        # The audience is the website, which this API does not know; the key already proves
        # the token came from this branch's Neon Auth.
        claims = jwt.decode(token, key, algorithms=["EdDSA"], options={"verify_aud": False,
                                                                      "require": ["exp", "sub"]})
    except jwt.PyJWTError as exc:
        raise HTTPException(401, f"invalid sign-in token: {exc}") from None
    user = conn.execute(
        """select u.id, u.email, u.name, u.role from neon_auth."user" a
           join users u on u.email = lower(a.email)
           where a.id::text = %s and u.allowlisted""", (claims["sub"],)).fetchone()
    if user is None:
        raise HTTPException(401, "this account has no access")
    return user


def current_user(authorization: str | None = Header(default=None), conn=Depends(get_conn)) -> dict:
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(401, "missing or malformed token: run `pandai login`")
    if not token.startswith(PREFIX):
        return _jwt_user(token, conn)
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
