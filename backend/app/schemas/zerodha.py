"""Request schemas for user-confirmed Zerodha trading actions."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class ZerodhaPlaceOrderRequest(BaseModel):
    exchange: Literal["NSE", "BSE"]
    symbol: str = Field(..., min_length=1, max_length=30, pattern=r"^[A-Z0-9&_-]+$")
    transaction_type: Literal["BUY", "SELL"]
    quantity: int = Field(..., gt=0, le=100_000)
    limit_price: float = Field(..., gt=0, le=100_000_000)
    expected_ltp: float = Field(..., gt=0, le=100_000_000)
    confirmed: bool
