"""Admin endpoints for managing authorized MarketMitra AI user accounts."""

from __future__ import annotations

import re
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status

from app.api.deps import get_current_admin, get_repo
from app.core.cache import get_cache
from app.core.security import hash_password, normalize_ticker, sanitize_text
from app.db.repository import MarketRepository
from app.schemas.market import (
    AdminStockCreateRequest,
    AdminUserCreateRequest,
    AdminUserListResponse,
    AdminUserResponse,
    AdminUserUpdateRequest,
    SmtpConfigResponse,
    SmtpConfigUpdateRequest,
    SmtpTestRequest,
)
from app.services.email_service import resolve_smtp_config, send_smtp_test_email

router = APIRouter(
    prefix="/admin",
    tags=["Admin User Management"],
    dependencies=[Depends(get_current_admin)],
)

_USERNAME_RE = re.compile(r"^[a-zA-Z0-9._@+\-]{2,255}$")


def _to_admin_user(user: dict[str, Any]) -> AdminUserResponse:
    return AdminUserResponse(
        id=int(user["id"]),
        email=user["email"],
        full_name=user["full_name"],
        auth_provider=user["auth_provider"],
        preferred_model=user["preferred_model"],
        risk_profile=user["risk_profile"],
        is_active=bool(user.get("is_active", True)),
        is_admin=bool(user.get("is_admin", False)),
        email_verified=bool(user.get("email_verified", True)),
        created_at=str(user.get("created_at", "")),
    )


@router.get("/users", response_model=AdminUserListResponse, summary="List all registered users")
def list_admin_users(repo: MarketRepository = Depends(get_repo)) -> AdminUserListResponse:
    """Return all user accounts with active and administrator counts."""
    users = [_to_admin_user(row) for row in repo.list_users()]
    return AdminUserListResponse(
        total=len(users),
        active_count=sum(1 for u in users if u.is_active),
        admin_count=sum(1 for u in users if u.is_admin),
        items=users,
    )


@router.post(
    "/users",
    response_model=AdminUserResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create or approve an authorized user",
)
def create_admin_user(
    payload: AdminUserCreateRequest,
    repo: MarketRepository = Depends(get_repo),
) -> AdminUserResponse:
    """Provision a new authorized user account with bcrypt password hashing."""
    username = payload.username.strip().lower()
    if not _USERNAME_RE.match(username):
        raise HTTPException(
            status_code=422,
            detail="Username must be 2-255 characters using letters, numbers, or . _ @ + -.",
        )
    if repo.get_user_by_email(username):
        raise HTTPException(status_code=409, detail=f"User '{username}' already exists.")

    try:
        hashed = hash_password(payload.password)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    clean_name = sanitize_text(payload.full_name, max_length=120)
    if len(clean_name) < 2:
        raise HTTPException(status_code=422, detail="Full name must be at least 2 characters.")

    if payload.is_admin:
        raise HTTPException(
            status_code=400,
            detail="Administrator role is exclusive to the primary admin account (aishwar).",
        )

    created = repo.create_user(
        email=username,
        full_name=clean_name,
        hashed_password=hashed,
        auth_provider="local",
        preferred_model=payload.preferred_model,
        risk_profile=payload.risk_profile,
        is_active=payload.is_active,
        is_admin=False,
    )
    return _to_admin_user(created)


@router.patch("/users/{user_id}", response_model=AdminUserResponse, summary="Update a user account")
def update_admin_user(
    user_id: int,
    payload: AdminUserUpdateRequest,
    admin_user: dict[str, Any] = Depends(get_current_admin),
    repo: MarketRepository = Depends(get_repo),
) -> AdminUserResponse:
    """Update user status, role, preferences, or reset password."""
    target = repo.get_user_by_id(user_id)
    if not target:
        raise HTTPException(status_code=404, detail="User not found.")

    if int(admin_user["id"]) == user_id:
        if payload.is_active is False:
            raise HTTPException(status_code=400, detail="You cannot deactivate your own active admin session.")
        if payload.is_admin is False:
            raise HTTPException(status_code=400, detail="You cannot revoke your own administrator privileges.")
    elif payload.is_admin is True:
        raise HTTPException(
            status_code=400,
            detail="Administrator role is exclusive to the primary admin account (aishwar).",
        )

    hashed_pw: str | None = None
    if payload.password is not None:
        try:
            hashed_pw = hash_password(payload.password)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    clean_name: str | None = None
    if payload.full_name is not None:
        clean_name = sanitize_text(payload.full_name, max_length=120)
        if len(clean_name) < 2:
            raise HTTPException(status_code=422, detail="Full name must be at least 2 characters.")

    updated = repo.admin_update_user(
        user_id,
        full_name=clean_name,
        preferred_model=payload.preferred_model,
        risk_profile=payload.risk_profile,
        is_active=payload.is_active,
        is_admin=payload.is_admin,
        hashed_password=hashed_pw,
    )
    assert updated is not None
    return _to_admin_user(updated)


@router.delete("/users/{user_id}", summary="Delete a user account")
def delete_admin_user(
    user_id: int,
    admin_user: dict[str, Any] = Depends(get_current_admin),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Delete a non-primary user account and its associated portfolios/watchlist."""
    target = repo.get_user_by_id(user_id)
    if not target:
        raise HTTPException(status_code=404, detail="User not found.")
    if int(admin_user["id"]) == user_id or target["email"].lower() == "aishwar":
        raise HTTPException(status_code=400, detail="Cannot delete the primary administrator account.")

    repo.delete_user(user_id)
    return {"deleted": True, "user_id": user_id, "username": target["email"]}


@router.get("/stocks", summary="List stocks managed by the admin")
def list_admin_stocks(repo: MarketRepository = Depends(get_repo)) -> dict[str, Any]:
    """Return the complete local tracked-stock universe for administration."""
    stocks = repo.list_stocks(limit=200)
    return {"count": len(stocks), "items": stocks}


@router.post("/stocks", summary="Add a stock to the tracked universe")
def create_admin_stock(
    payload: AdminStockCreateRequest,
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Create or update a stock profile in the local tracked universe."""
    try:
        ticker = normalize_ticker(payload.ticker)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if repo.get_stock_by_ticker(ticker):
        raise HTTPException(status_code=409, detail=f"Stock '{ticker}' already exists.")

    stock_data = payload.model_dump()
    stock_data["ticker"] = ticker
    stock_data["name"] = sanitize_text(payload.name, max_length=180)
    stock_data["sector"] = sanitize_text(payload.sector, max_length=80)
    stock_data["industry"] = sanitize_text(payload.industry, max_length=120)
    stock_data["themes"] = sanitize_text(payload.themes, max_length=255)
    stock_data["description"] = sanitize_text(payload.description, max_length=5000)
    stock = repo.upsert_stock_profile(stock_data)
    cache = get_cache()
    cache.clear_prefix("stocks:")
    cache.delete("dashboard:overview")
    cache.clear_prefix("dashboard:overview:")
    cache.clear_prefix("scanner:")
    return stock


@router.delete("/stocks/{ticker}", summary="Delete a tracked stock")
def delete_admin_stock(
    ticker: str,
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Remove a stock and its locally stored financial/recommendation records."""
    try:
        symbol = normalize_ticker(ticker)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    deleted = repo.delete_stock_by_ticker(symbol)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Stock '{symbol}' not found.")

    cache = get_cache()
    cache.clear_prefix("stocks:")
    cache.delete("dashboard:overview")
    cache.clear_prefix("dashboard:overview:")
    cache.clear_prefix("scanner:")
    cache.delete(f"stock:{symbol}")
    return {"deleted": True, "ticker": symbol}


@router.get("/smtp", response_model=SmtpConfigResponse, summary="Get SMTP email service configuration")
def get_smtp_config(repo: MarketRepository = Depends(get_repo)) -> SmtpConfigResponse:
    """Return active SMTP settings without exposing the raw SMTP password."""
    cfg = resolve_smtp_config(repo)
    return SmtpConfigResponse(
        configured=bool(cfg["smtp_host"]),
        smtp_host=cfg["smtp_host"],
        smtp_port=int(cfg["smtp_port"]),
        smtp_user=cfg["smtp_user"],
        has_password=bool(cfg["smtp_password"]),
        smtp_from=cfg["smtp_from"],
        smtp_use_tls=bool(cfg["smtp_use_tls"]),
        source=str(cfg["source"]),
    )


@router.put("/smtp", response_model=SmtpConfigResponse, summary="Configure SMTP email service")
def update_smtp_config(
    payload: SmtpConfigUpdateRequest,
    repo: MarketRepository = Depends(get_repo),
) -> SmtpConfigResponse:
    """Save SMTP mail server configuration for OTP & End-of-Day Watchlist Alert emails."""
    existing = repo.get_smtp_settings() or {}
    effective_password = (
        payload.smtp_password
        if payload.smtp_password is not None and payload.smtp_password != ""
        else str(existing.get("smtp_password") or "")
    )
    saved = repo.upsert_smtp_settings(
        {
            "smtp_host": payload.smtp_host.strip(),
            "smtp_port": int(payload.smtp_port),
            "smtp_user": payload.smtp_user.strip(),
            "smtp_password": effective_password,
            "smtp_from": (payload.smtp_from or payload.smtp_user or "noreply@marketmitra.ai").strip(),
            "smtp_use_tls": bool(payload.smtp_use_tls),
        }
    )
    return SmtpConfigResponse(
        configured=bool(saved["smtp_host"]),
        smtp_host=saved["smtp_host"],
        smtp_port=int(saved["smtp_port"]),
        smtp_user=saved["smtp_user"],
        has_password=bool(saved["smtp_password"]),
        smtp_from=saved["smtp_from"],
        smtp_use_tls=bool(saved["smtp_use_tls"]),
        source="admin-db",
    )


@router.post("/smtp/test", summary="Send a live SMTP test email")
def test_smtp_config(payload: SmtpTestRequest) -> dict[str, Any]:
    """Verify configured SMTP credentials by sending a test email."""
    email = payload.recipient_email.strip().lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(status_code=422, detail="Please enter a valid recipient email address.")
    try:
        return send_smtp_test_email(email)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"SMTP delivery failed: {exc}") from exc
