"""Server-side Kite Connect client with encrypted per-user access tokens."""

from __future__ import annotations

import hashlib
from typing import Any
from urllib.parse import urlencode

import httpx
from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException

from app.core.config import Settings, get_settings
from app.db.repository import MarketRepository

KITE_API_BASE = "https://api.kite.trade"
KITE_LOGIN_BASE = "https://kite.zerodha.com/connect/login"


class ZerodhaClient:
    def __init__(
        self,
        repo: MarketRepository,
        settings: Settings | None = None,
    ) -> None:
        self.repo = repo
        self.settings = settings or get_settings()

    @property
    def configured(self) -> bool:
        return all(
            (
                self.settings.zerodha_api_key,
                self.settings.zerodha_api_secret,
                self.settings.zerodha_redirect_uri,
                self.settings.zerodha_token_encryption_key,
            )
        )

    def _cipher(self) -> Fernet:
        if not self.settings.zerodha_token_encryption_key:
            raise HTTPException(status_code=503, detail="Zerodha token encryption is not configured.")
        try:
            return Fernet(self.settings.zerodha_token_encryption_key.encode("ascii"))
        except (ValueError, UnicodeEncodeError) as exc:
            raise HTTPException(status_code=503, detail="Zerodha token encryption key is invalid.") from exc

    def build_login_url(self, state: str) -> str:
        if not self.configured:
            raise HTTPException(status_code=503, detail="Zerodha Kite Connect is not configured.")
        self._cipher()
        redirect_params = urlencode({"state": state})
        return (
            f"{KITE_LOGIN_BASE}?v=3&api_key={self.settings.zerodha_api_key}"
            f"&redirect_params={redirect_params}"
        )

    async def exchange_request_token(self, request_token: str) -> dict[str, Any]:
        if not self.configured:
            raise HTTPException(status_code=503, detail="Zerodha Kite Connect is not configured.")
        checksum = hashlib.sha256(
            f"{self.settings.zerodha_api_key}{request_token}{self.settings.zerodha_api_secret}".encode()
        ).hexdigest()
        try:
            async with httpx.AsyncClient(base_url=KITE_API_BASE, timeout=12.0) as client:
                response = await client.post(
                    "/session/token",
                    headers={"X-Kite-Version": "3"},
                    data={
                        "api_key": self.settings.zerodha_api_key,
                        "request_token": request_token,
                        "checksum": checksum,
                    },
                )
        except httpx.RequestError as exc:
            raise HTTPException(status_code=503, detail="Could not reach Zerodha to complete login.") from exc
        result = self._parse_response(response)
        if not isinstance(result, dict) or not result.get("access_token"):
            raise HTTPException(status_code=502, detail="Zerodha did not return a valid session.")
        return result

    def save_session(self, user_id: int, profile: dict[str, Any]) -> None:
        access_token = profile.get("access_token")
        broker_user_id = profile.get("user_id")
        if not isinstance(access_token, str) or not isinstance(broker_user_id, str):
            raise HTTPException(status_code=502, detail="Zerodha session response is incomplete.")
        encrypted = self._cipher().encrypt(access_token.encode("utf-8")).decode("ascii")
        self.repo.save_zerodha_session(
            user_id,
            broker_user_id,
            str(profile.get("user_name") or profile.get("user_shortname") or "Zerodha user")[:120],
            encrypted,
        )

    def delete_session(self, user_id: int) -> None:
        self.repo.delete_zerodha_session(user_id)

    def connected_profile(self, user_id: int) -> dict[str, str] | None:
        session = self.repo.get_zerodha_session(user_id)
        if not session:
            return None
        return {
            "user_id": str(session["broker_user_id"]),
            "user_name": str(session["broker_user_name"]),
            "connected_at": str(session["connected_at"]),
        }

    async def request(
        self,
        user_id: int,
        method: str,
        path: str,
        *,
        params: dict[str, str] | None = None,
        data: dict[str, str] | None = None,
    ) -> Any:
        if not self.settings.zerodha_api_key:
            raise HTTPException(status_code=503, detail="Zerodha Kite Connect is not configured.")
        session = self.repo.get_zerodha_session(user_id)
        if not session:
            raise HTTPException(status_code=409, detail="Connect your Zerodha account first.")
        try:
            access_token = self._cipher().decrypt(
                str(session["encrypted_access_token"]).encode("ascii")
            ).decode("utf-8")
        except (InvalidToken, UnicodeDecodeError, ValueError) as exc:
            raise HTTPException(
                status_code=503,
                detail="Stored Zerodha session cannot be decrypted; reconnect your account.",
            ) from exc

        headers = {
            "X-Kite-Version": "3",
            "Authorization": f"token {self.settings.zerodha_api_key}:{access_token}",
        }
        try:
            async with httpx.AsyncClient(base_url=KITE_API_BASE, timeout=12.0) as client:
                response = await client.request(
                    method,
                    path,
                    headers=headers,
                    params=params,
                    data=data,
                )
        except httpx.RequestError as exc:
            raise HTTPException(status_code=503, detail="Could not reach Zerodha Kite Connect.") from exc
        return self._parse_response(response)

    @staticmethod
    def _parse_response(response: httpx.Response) -> Any:
        try:
            payload = response.json()
        except ValueError as exc:
            raise HTTPException(status_code=502, detail="Zerodha returned an invalid response.") from exc
        if response.status_code in (401, 403):
            raise HTTPException(
                status_code=401,
                detail="Zerodha session expired or was rejected. Reconnect your account.",
            )
        if response.is_error or not isinstance(payload, dict) or payload.get("status") != "success":
            message = payload.get("message") if isinstance(payload, dict) else None
            raise HTTPException(
                status_code=502,
                detail=str(message or "Zerodha rejected the request."),
            )
        return payload.get("data")
