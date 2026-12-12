"""Authentication endpoints: restricted JWT login, refresh, CSRF, and user preferences."""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import re
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any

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
    LoginRequest,
    ProfileImageUpdate,
    RefreshTokenRequest,
    RegisterOtpVerifyRequest,
    RegisterRequest,
    RegisterSendOtpResponse,
    RegisterVerifyResponse,
    UserPreferencesUpdate,
    UserResponse,
)
from app.services.email_service import send_registration_otp_email

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _to_user_response(user: dict[str, Any]) -> UserResponse:
    is_primary_admin = bool(user.get("is_admin", False)) and str(user.get("email", "")).strip().lower() == "aishwar"
    return UserResponse(
        id=int(user["id"]),
        email=user["email"],
        full_name=user["full_name"],
        auth_provider=user["auth_provider"],
        preferred_model=user["preferred_model"],
        risk_profile=user["risk_profile"],
        profile_image=user.get("profile_image"),
        is_admin=is_primary_admin,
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


def _hash_otp(email: str, otp: str) -> str:
    secret = get_settings().jwt_secret_key.encode("utf-8")
    msg = f"{email.strip().lower()}:{otp.strip()}".encode("utf-8")
    return hmac.new(secret, msg, hashlib.sha256).hexdigest()


def _send_registration_otp(
    payload: RegisterRequest,
    repo: MarketRepository,
) -> RegisterSendOtpResponse:
    email = payload.email.strip().lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(status_code=422, detail="Please provide a valid email address.")

    existing = repo.get_user_by_email(email)
    if existing:
        if existing.get("is_active"):
            raise HTTPException(status_code=409, detail="An account with this email already exists. Please sign in.")
        raise HTTPException(
            status_code=409,
            detail="This email is already registered and pending approval from Aishwar.",
        )

    try:
        hashed_pw = hash_password(payload.password)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    clean_name = sanitize_text(payload.full_name, max_length=120)
    if len(clean_name) < 2:
        raise HTTPException(status_code=422, detail="Please provide your full name.")

    otp_code = f"{secrets.randbelow(1_000_000):06d}"
    otp_hash = _hash_otp(email, otp_code)
    expires_at = (datetime.now(UTC) + timedelta(minutes=10)).isoformat()

    repo.upsert_registration_otp(
        email=email,
        full_name=clean_name,
        hashed_password=hashed_pw,
        otp_hash=otp_hash,
        expires_at=expires_at,
    )

    try:
        delivery_info = send_registration_otp_email(email, clean_name, otp_code)
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail=f"Unable to deliver verification OTP email: {exc}",
        ) from exc

    return RegisterSendOtpResponse(
        status="otp_sent",
        message=f"A 6-digit verification OTP has been sent to {email}.",
        email=email,
        delivery=str(delivery_info["delivery"]),
        expires_in_minutes=10,
        dev_otp=delivery_info.get("dev_otp"),
    )


@router.post("/register", response_model=RegisterSendOtpResponse, summary="Request email OTP for new user registration")
def register(
    payload: RegisterRequest,
    repo: MarketRepository = Depends(get_repo),
) -> RegisterSendOtpResponse:
    """Validate registration details and send a 6-digit verification OTP to the user's email."""
    return _send_registration_otp(payload, repo)


@router.post("/register/request-otp", response_model=RegisterSendOtpResponse, summary="Request/resend email OTP for registration")
def request_registration_otp(
    payload: RegisterRequest,
    repo: MarketRepository = Depends(get_repo),
) -> RegisterSendOtpResponse:
    """Send or resend a 6-digit email verification OTP."""
    return _send_registration_otp(payload, repo)


@router.post(
    "/register/verify-otp",
    response_model=RegisterVerifyResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Verify email OTP and submit registration for admin approval",
)
def verify_registration_otp(
    payload: RegisterOtpVerifyRequest,
    repo: MarketRepository = Depends(get_repo),
) -> RegisterVerifyResponse:
    """Verify the 6-digit email OTP and create a pending user account awaiting Aishwar's approval."""
    email = payload.email.strip().lower()
    otp_digits = payload.otp.strip()
    if not otp_digits.isdigit() or len(otp_digits) != 6:
        raise HTTPException(status_code=422, detail="Please enter the 6-digit OTP sent to your email.")

    record = repo.get_registration_otp(email)
    if not record:
        raise HTTPException(status_code=404, detail="No pending OTP request found for this email. Please request a new OTP.")

    if int(record.get("attempts", 0)) >= 5:
        repo.delete_registration_otp(email)
        raise HTTPException(status_code=429, detail="Too many invalid OTP attempts. Please request a new OTP.")

    expires_at = datetime.fromisoformat(str(record["expires_at"]))
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=UTC)
    if datetime.now(UTC) > expires_at:
        repo.delete_registration_otp(email)
        raise HTTPException(status_code=400, detail="OTP has expired. Please request a new verification code.")

    expected_hash = _hash_otp(email, otp_digits)
    if not hmac.compare_digest(expected_hash, str(record["otp_hash"])):
        repo.increment_otp_attempts(email)
        raise HTTPException(status_code=400, detail="Invalid OTP code. Please check your email and try again.")

    if repo.get_user_by_email(email):
        repo.delete_registration_otp(email)
        raise HTTPException(status_code=409, detail="This email is already registered.")

    repo.create_user(
        email=email,
        full_name=str(record["full_name"]),
        hashed_password=str(record["hashed_password"]),
        auth_provider="local",
        is_active=False,
        is_admin=False,
        email_verified=True,
    )
    repo.delete_registration_otp(email)

    return RegisterVerifyResponse(
        status="pending_approval",
        message="Email verified! Kindly wait for validation and approval from Aishwar before access is granted.",
        email=email,
        pending_approval=True,
    )


@router.post("/login", response_model=AuthResponse, summary="Login with authorized username/email and password")
def login(
    payload: LoginRequest,
    response: Response,
    repo: MarketRepository = Depends(get_repo),
) -> AuthResponse:
    """Authenticate approved user credentials and return JWT access + refresh tokens."""
    identifier = (payload.username or payload.email or "").strip().lower()
    if not identifier:
        raise HTTPException(status_code=422, detail="Username or email is required.")

    user = repo.get_user_by_email(identifier)
    if not user or not verify_password(payload.password, user["hashed_password"]):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password.")

    if not user.get("is_active"):
        if user["email"].lower() != "demo@marketmitra.ai" and user.get("email_verified"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Your account is verified and waiting for approval from Aishwar.",
            )
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password.")

    return _issue_auth_response(user, response)


@router.post("/demo", status_code=status.HTTP_403_FORBIDDEN, summary="Demo access disabled")
def demo_login() -> None:
    """Reject demo access; authorized login is strictly required."""
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Demo access is disabled. Authorized credentials are required.",
    )


@router.get("/google/url", status_code=status.HTTP_403_FORBIDDEN, summary="Google OAuth disabled")
def google_oauth_url() -> None:
    """Reject Google OAuth URL requests; only authorized username/password login is enabled."""
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Google OAuth is disabled. Authorized username and password login is required.",
    )


@router.post("/google", status_code=status.HTTP_403_FORBIDDEN, summary="Google OAuth disabled")
def google_oauth_login() -> None:
    """Reject Google OAuth login; only authorized username/password login is enabled."""
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Google OAuth is disabled. Authorized username and password login is required.",
    )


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
    if not user or not user.get("is_active"):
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


@router.put("/profile-image", response_model=UserResponse, summary="Sync the authenticated user's profile image")
def update_profile_image(
    payload: ProfileImageUpdate,
    current_user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> UserResponse:
    """Persist an account avatar so it is available across signed-in devices."""
    data_uri = payload.profile_image
    if data_uri is not None:
        match = re.fullmatch(
            r"data:(image/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]*={0,2})",
            data_uri,
        )
        if not match:
            raise HTTPException(status_code=422, detail="Upload a valid PNG, JPEG, WebP, or GIF image.")
        try:
            image_bytes = base64.b64decode(match.group(2), validate=True)
        except (binascii.Error, ValueError) as exc:
            raise HTTPException(status_code=422, detail="Profile image data is invalid.") from exc
        if not image_bytes or len(image_bytes) > 1024 * 1024:
            raise HTTPException(status_code=413, detail="Profile images must be smaller than or equal to 1 MB.")

        mime_type = match.group(1)
        valid_signature = (
            (mime_type == "image/png" and image_bytes.startswith(b"\x89PNG\r\n\x1a\n"))
            or (mime_type == "image/jpeg" and image_bytes.startswith(b"\xff\xd8\xff"))
            or (mime_type == "image/gif" and image_bytes.startswith((b"GIF87a", b"GIF89a")))
            or (
                mime_type == "image/webp"
                and image_bytes.startswith(b"RIFF")
                and image_bytes[8:12] == b"WEBP"
            )
        )
        if not valid_signature:
            raise HTTPException(status_code=422, detail="Image content does not match its file type.")

    updated = repo.update_user_profile_image(int(current_user["id"]), data_uri)
    if not updated:
        raise HTTPException(status_code=404, detail="User not found.")
    return _to_user_response(updated)
