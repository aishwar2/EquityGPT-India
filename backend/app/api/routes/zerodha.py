"""Authenticated Zerodha account, quote and user-confirmed order endpoints."""

from __future__ import annotations

import asyncio
import re
import secrets
import time
from typing import Any
from urllib.parse import urlencode

import jwt
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse

from app.api.deps import get_current_user, get_repo
from app.core.config import get_settings
from app.db.repository import MarketRepository
from app.schemas.zerodha import ZerodhaPlaceOrderRequest
from app.services.zerodha import ZerodhaClient

router = APIRouter(
    prefix="/broker/zerodha",
    tags=["Zerodha Kite Connect"],
    dependencies=[Depends(get_current_user)],
)


@router.get("/status", summary="Get Zerodha connection status")
def zerodha_status(
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    settings = get_settings()
    profile = ZerodhaClient(repo).connected_profile(int(user["id"]))
    configured = all(
        (
            settings.zerodha_api_key,
            settings.zerodha_api_secret,
            settings.zerodha_redirect_uri,
            settings.zerodha_token_encryption_key,
        )
    )
    return {
        "configured": bool(configured),
        "connected": profile is not None,
        "profile": profile,
    }


@router.post("/connect", summary="Start Zerodha OAuth login")
def start_zerodha_login(
    response: Response,
    request: Request,
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, str]:
    settings = get_settings()
    client = ZerodhaClient(repo, settings)
    state = jwt.encode(
        {
            "sub": str(user["id"]),
            "exp": int(time.time()) + 300,
            "nonce": secrets.token_urlsafe(24),
        },
        settings.csrf_secret_key,
        algorithm=settings.jwt_algorithm,
    )
    response.set_cookie(
        "zerodha_oauth_state",
        state,
        max_age=300,
        httponly=True,
        secure=request.url.scheme == "https",
        samesite="lax",
        path=f"{settings.api_prefix}/broker/zerodha/callback",
    )
    return {"login_url": client.build_login_url(state)}


@router.get("/callback", include_in_schema=False)
async def finish_zerodha_login(
    request: Request,
    repo: MarketRepository = Depends(get_repo),
) -> RedirectResponse:
    settings = get_settings()
    state = request.query_params.get("state", "")
    cookie_state = request.cookies.get("zerodha_oauth_state", "")
    result = "error"
    if state and secrets.compare_digest(state, cookie_state):
        try:
            claims = jwt.decode(
                state,
                settings.csrf_secret_key,
                algorithms=[settings.jwt_algorithm],
                options={"require": ["sub", "exp", "nonce"]},
            )
            user_id = int(claims["sub"])
            request_token = request.query_params.get("request_token", "")
            if request.query_params.get("status") == "success" and request_token:
                user = repo.get_user_by_id(user_id)
                if user and user.get("is_active"):
                    client = ZerodhaClient(repo, settings)
                    profile = await client.exchange_request_token(request_token)
                    client.save_session(user_id, profile)
                    result = "connected"
        except (jwt.PyJWTError, ValueError, KeyError, HTTPException):
            result = "error"

    target = f"{settings.zerodha_frontend_url.rstrip('/')}/?{urlencode({'zerodha': result})}"
    redirect = RedirectResponse(target, status_code=303)
    redirect.delete_cookie(
        "zerodha_oauth_state",
        path=f"{settings.api_prefix}/broker/zerodha/callback",
        httponly=True,
        secure=request.url.scheme == "https",
        samesite="lax",
    )
    return redirect


@router.get("/account", summary="Get live Zerodha account, holdings and orders")
async def get_zerodha_account(
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    client = ZerodhaClient(repo)
    user_id = int(user["id"])
    profile, margins, holdings, positions, orders = await asyncio.gather(
        client.request(user_id, "GET", "/user/profile"),
        client.request(user_id, "GET", "/user/margins/equity"),
        client.request(user_id, "GET", "/portfolio/holdings"),
        client.request(user_id, "GET", "/portfolio/positions"),
        client.request(user_id, "GET", "/orders"),
    )
    return {
        "profile": profile,
        "margins": margins,
        "holdings": holdings,
        "positions": positions,
        "orders": orders,
    }


@router.get("/quote", summary="Get live Zerodha quote")
async def get_zerodha_quote(
    exchange: str,
    symbol: str,
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    clean_exchange = exchange.upper()
    clean_symbol = symbol.strip().upper()
    if clean_exchange not in {"NSE", "BSE"} or not re.fullmatch(r"[A-Z0-9&_-]{1,30}", clean_symbol):
        raise HTTPException(status_code=422, detail="Choose a valid NSE or BSE equity symbol.")
    key = f"{clean_exchange}:{clean_symbol}"
    data = await ZerodhaClient(repo).request(
        int(user["id"]),
        "GET",
        "/quote",
        params={"i": key},
    )
    quote = data.get(key) if isinstance(data, dict) else None
    if not isinstance(quote, dict) or not quote.get("last_price"):
        raise HTTPException(status_code=404, detail=f"No live Zerodha quote is available for {key}.")
    return {
        "exchange": clean_exchange,
        "symbol": clean_symbol,
        "last_price": float(quote["last_price"]),
        "timestamp": quote.get("timestamp"),
        "depth": quote.get("depth") or {"buy": [], "sell": []},
    }


@router.post("/orders", summary="Submit an explicitly confirmed equity limit order")
async def place_zerodha_order(
    payload: ZerodhaPlaceOrderRequest,
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    if not payload.confirmed:
        raise HTTPException(status_code=422, detail="Explicit confirmation is required to place a live order.")

    client = ZerodhaClient(repo)
    user_id = int(user["id"])
    key = f"{payload.exchange}:{payload.symbol}"
    quote_data = await client.request(
        user_id,
        "GET",
        "/quote",
        params={"i": key},
    )
    quote = quote_data.get(key) if isinstance(quote_data, dict) else None
    if not isinstance(quote, dict) or not quote.get("last_price"):
        raise HTTPException(status_code=404, detail=f"No live Zerodha quote is available for {key}.")
    latest_price = float(quote["last_price"])
    if abs(latest_price - payload.expected_ltp) / payload.expected_ltp > 0.05:
        raise HTTPException(
            status_code=409,
            detail="The live quote moved more than 5% since review. Refresh the quote and confirm again.",
        )

    order = await client.request(
        user_id,
        "POST",
        "/orders/regular",
        data={
            "tradingsymbol": payload.symbol,
            "exchange": payload.exchange,
            "transaction_type": payload.transaction_type,
            "order_type": "LIMIT",
            "quantity": str(payload.quantity),
            "product": "CNC",
            "validity": "DAY",
            "price": f"{payload.limit_price:.2f}",
            "tag": "MMTRADE",
        },
    )
    if not isinstance(order, dict) or not order.get("order_id"):
        raise HTTPException(status_code=502, detail="Zerodha did not return an order reference.")
    return {
        "order_id": str(order["order_id"]),
        "status": "submitted",
        "message": "Order submitted to Zerodha; submission does not guarantee execution.",
        "reference_ltp": latest_price,
    }


@router.delete("/connection", summary="Disconnect the Zerodha account")
async def disconnect_zerodha(
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    user_id = int(user["id"])
    client = ZerodhaClient(repo)
    remote_logout = False
    if repo.get_zerodha_session(user_id):
        try:
            await client.request(user_id, "DELETE", "/session/token")
            remote_logout = True
        except HTTPException:
            remote_logout = False
        finally:
            client.delete_session(user_id)
    return {"connected": False, "broker_session_invalidated": remote_logout}
