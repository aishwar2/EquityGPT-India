"""FastAPI dependencies for repository access and JWT authentication."""

from __future__ import annotations

from typing import Any

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.security import decode_token
from app.db.repository import MarketRepository
from app.db.session import get_db

bearer_scheme = HTTPBearer(auto_error=False)


def get_repo() -> MarketRepository:
    """Provide a MarketRepository bound to the active DatabaseManager."""
    return MarketRepository(get_db())


def get_optional_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any] | None:
    """Resolve authenticated user from Bearer token or cookie if provided; returns None otherwise."""
    token = credentials.credentials if credentials else request.cookies.get("access_token")
    if not token:
        return None
    try:
        payload = decode_token(token, expected_type="access")
        user_id = int(payload["sub"])
    except (jwt.PyJWTError, ValueError, KeyError):
        return None
    user = repo.get_user_by_id(user_id)
    if not user or not user.get("is_active"):
        return None
    return user


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Require a valid JWT access token and return the authenticated user."""
    token = credentials.credentials if credentials else request.cookies.get("access_token")
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    try:
        payload = decode_token(token, expected_type="access")
        user_id = int(payload["sub"])
    except (jwt.PyJWTError, ValueError, KeyError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    user = repo.get_user_by_id(user_id)
    if not user or not user.get("is_active"):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User account not found.")
    return user


def get_current_admin(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Require the authenticated primary administrator account (aishwar)."""
    identifier = str(current_user.get("email", "")).strip().lower()
    if not current_user.get("is_admin") or identifier != "aishwar":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator access is restricted exclusively to aishwar.",
        )
    return current_user
