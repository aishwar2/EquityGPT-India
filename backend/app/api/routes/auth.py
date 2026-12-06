"""Authentication endpoints: JWT login/register, Google OAuth 2.0, CSRF, and user preferences."""

from __future__ import annotations

from typing import Any
from urllib.parse import urlencode

import httpx
import jwt
from fastapi import APIRouter, Depends, HTTPException, Response, status

from app.api.deps import get_current_user, get_repo
from app.core.config import get_settings
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    generate_csrf_token,
    hash_password,
    sanitize_text,
    verify_password,
)
from app.db.repository import MarketRepository
from app.schemas.market import (
    AuthResponse,
    GoogleAuthRequest,
    LoginRequest,
    RefreshTokenRequest,
    RegisterRequest,
    UserPreferencesUpdate,
    UserResponse,
)

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _to_user_response(user: dict[str, Any]) -> UserResponse:
    return UserResponse(
        id=int(user["id"]),
        email=user["email"],
        full_name=user["full_name"],
        auth_provider=user["auth_provider"],
        preferred_model=user["preferred_model"],
        risk_profile=user["risk_profile"],
    )


def _issue_auth_response(user: dict[str, Any], response: Response) -> AuthResponse:
    access_token = create_access_token(user["id"], {"email": user["email"]})
    refresh_token = create_refresh_token(user["id"])
    csrf_token = generate_csrf_token()
    response.set_cookie(
        key="csrf_token",
        value=csrf_token,
        httponly=False,
        samesite="lax",
        max_age=3600,
    )
    return AuthResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        user=_to_user_response(user),
    )


@router.get("/csrf-token", summary="Issue signed CSRF token")
def get_csrf_token(response: Response) -> dict[str, str]:
    """Generate and set an HMAC-signed CSRF token cookie and return it for header binding."""
    token = generate_csrf_token()
    response.set_cookie(key="csrf_token", value=token, httponly=False, samesite="lax", max_age=3600)
    return {"csrf_token": token}


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED, summary="Register new user")
def register(
    payload: RegisterRequest,
    response: Response,
    repo: MarketRepository = Depends(get_repo),
) -> AuthResponse:
    """Create a new investor account with bcrypt password hashing and issue JWT tokens."""
    email = payload.email.strip().lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(status_code=422, detail="Please provide a valid email address.")
    if repo.get_user_by_email(email):
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    try:
        hashed = hash_password(payload.password)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    clean_name = sanitize_text(payload.full_name, max_length=120)
    user = repo.create_user(email=email, full_name=clean_name, hashed_password=hashed, auth_provider="local")
    return _issue_auth_response(user, response)


@router.post("/login", response_model=AuthResponse, summary="Login with email and password")
def login(
    payload: LoginRequest,
    response: Response,
    repo: MarketRepository = Depends(get_repo),
) -> AuthResponse:
    """Authenticate user credentials and return JWT access + refresh tokens."""
    user = repo.get_user_by_email(payload.email)
    if not user or not verify_password(payload.password, user["hashed_password"]):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    return _issue_auth_response(user, response)


@router.post("/demo", response_model=AuthResponse, summary="Instant Demo Investor login")
def demo_login(
    response: Response,
    repo: MarketRepository = Depends(get_repo),
) -> AuthResponse:
    """Sign in as the seeded demo investor account."""
    user = repo.get_user_by_email("demo@marketmitra.ai")
    if not user:
        raise HTTPException(status_code=404, detail="Demo user not seeded.")
    return _issue_auth_response(user, response)


@router.get("/google/url", summary="Get Google OAuth 2.0 authorization URL")
def google_oauth_url() -> dict[str, Any]:
    """Return configured Google OAuth 2.0 consent URL."""
    settings = get_settings()
    if not settings.google_client_id:
        return {
            "configured": False,
            "auth_url": None,
            "message": "Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to enable live Google OAuth.",
        }
    params = urlencode(
        {
            "client_id": settings.google_client_id,
            "redirect_uri": settings.google_redirect_uri,
            "response_type": "code",
            "scope": "openid email profile",
            "access_type": "offline",
            "prompt": "consent",
        }
    )
    return {
        "configured": True,
        "auth_url": f"https://accounts.google.com/o/oauth2/v2/auth?{params}",
    }


@router.post("/google", response_model=AuthResponse, summary="Authenticate via Google OAuth")
async def google_oauth_login(
    payload: GoogleAuthRequest,
    response: Response,
    repo: MarketRepository = Depends(get_repo),
) -> AuthResponse:
    """Verify Google OAuth ID token (or exchange authorization code) and issue MarketMitra JWT tokens."""
    settings = get_settings()
    email: str | None = None
    full_name: str | None = None
    google_sub: str | None = None

    if payload.id_token:
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                res = await client.get(
                    "https://oauth2.googleapis.com/tokeninfo",
                    params={"id_token": payload.id_token},
                )
            if res.status_code == 200:
                info = res.json()
                if settings.google_client_id and info.get("aud") != settings.google_client_id:
                    raise HTTPException(status_code=401, detail="Google token audience mismatch.")
                email = info.get("email")
                full_name = info.get("name") or "Google Investor"
                google_sub = info.get("sub")
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=401, detail="Unable to verify Google ID token.") from exc
    elif payload.code and settings.google_client_id and settings.google_client_secret:
        try:
            async with httpx.AsyncClient(timeout=6.0) as client:
                token_res = await client.post(
                    "https://oauth2.googleapis.com/token",
                    data={
                        "code": payload.code,
                        "client_id": settings.google_client_id,
                        "client_secret": settings.google_client_secret,
                        "redirect_uri": settings.google_redirect_uri,
                        "grant_type": "authorization_code",
                    },
                )
                if token_res.status_code != 200:
                    raise HTTPException(status_code=401, detail="Google authorization code exchange failed.")
                tokens = token_res.json()
                userinfo_res = await client.get(
                    "https://www.googleapis.com/oauth2/v3/userinfo",
                    headers={"Authorization": f"Bearer {tokens.get('access_token')}"},
                )
                info = userinfo_res.json()
                email = info.get("email")
                full_name = info.get("name") or "Google Investor"
                google_sub = info.get("sub")
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=401, detail="Google OAuth handshake failed.") from exc
    elif settings.environment != "production" and payload.email:
        # Development-mode Google sandbox sign-in when Google client credentials are not configured
        email = payload.email.strip().lower()
        full_name = sanitize_text(payload.full_name or email.split("@")[0], max_length=120)
        google_sub = f"dev-google-{email}"

    if not email:
        raise HTTPException(status_code=400, detail="Google OAuth token or authorization code is required.")

    user = repo.get_user_by_email(email)
    if not user:
        user = repo.create_user(
            email=email,
            full_name=full_name or "Google Investor",
            hashed_password="",
            auth_provider="google",
            google_sub=google_sub,
        )
    return _issue_auth_response(user, response)


@router.post("/refresh", response_model=AuthResponse, summary="Refresh JWT access token")
def refresh_token(
    payload: RefreshTokenRequest,
    response: Response,
    repo: MarketRepository = Depends(get_repo),
) -> AuthResponse:
    """Validate a refresh token and rotate JWT tokens."""
    try:
        decoded = decode_token(payload.refresh_token, expected_type="refresh")
        user_id = int(decoded["sub"])
    except (jwt.PyJWTError, ValueError, KeyError) as exc:
        raise HTTPException(status_code=401, detail="Invalid or expired refresh token.") from exc

    user = repo.get_user_by_id(user_id)
    if not user:
        raise HTTPException(status_code=401, detail="User not found.")
    return _issue_auth_response(user, response)


@router.get("/me", response_model=UserResponse, summary="Get authenticated user profile")
def get_me(current_user: dict[str, Any] = Depends(get_current_user)) -> UserResponse:
    """Return the currently authenticated user's profile and AI preferences."""
    return _to_user_response(current_user)


@router.patch("/preferences", response_model=UserResponse, summary="Update user preferences")
def update_preferences(
    payload: UserPreferencesUpdate,
    current_user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> UserResponse:
    """Update user's preferred Ollama model (llama3.2/qwen2.5), risk profile, or name."""
    clean_name = sanitize_text(payload.full_name, max_length=120) if payload.full_name else None
    updated = repo.update_user_preferences(
        user_id=int(current_user["id"]),
        preferred_model=payload.preferred_model,
        risk_profile=payload.risk_profile,
        full_name=clean_name,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="User not found.")
    return _to_user_response(updated)
