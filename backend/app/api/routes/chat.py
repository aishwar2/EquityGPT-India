"""AI Advisor conversational chat endpoint powered by Ollama (Llama 3.2 / Qwen 2.5) + DB RAG."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException

from app.api.deps import get_current_user, get_repo
from app.db.repository import MarketRepository
from app.schemas.market import ChatRequest, ChatResponse
from app.services.ai_advisor import AIAdvisorService

router = APIRouter(prefix="/chat", tags=["AI Advisor"])


@router.post("", response_model=ChatResponse, summary="Ask MarketMitra AI Financial Advisor")
async def chat_with_advisor(
    payload: ChatRequest,
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> ChatResponse:
    """Answer natural-language Indian market questions grounded in stock, IPO, portfolio, and news data."""
    advisor = AIAdvisorService(repo)
    user_id = int(user["id"])
    chosen_model = payload.model or user.get("preferred_model")
    try:
        result = await advisor.ask(
            payload.message,
            model=chosen_model,
            user_id=user_id,
            history=payload.history,
            include_portfolio_context=payload.portfolio_context,
            deep_quant=payload.deep_quant,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return ChatResponse(**result)
