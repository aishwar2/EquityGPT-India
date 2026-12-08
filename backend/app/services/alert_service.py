"""End-of-Day (EOD) Watchlist Performance Alert builder and dispatcher."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from app.db.repository import MarketRepository
from app.services.email_service import send_watchlist_eod_alert_email
from app.services.live_market_sync import LiveMarketSyncService
from app.services.news_engine import IST_TZ
from app.services.scoring_engine import score_stock


def enrich_watchlist_items(items: list[dict[str, Any]], repo: MarketRepository) -> list[dict[str, Any]]:
    """Attach daily change, 52W positioning, and AI score/rating to watchlist items."""
    enriched: list[dict[str, Any]] = []
    for row in items:
        stock = repo.get_stock_by_ticker(row["ticker"])
        if stock:
            sc = score_stock(stock)
            low = float(stock["low_52w"])
            high = float(stock["high_52w"])
            cmp = float(stock["cmp"])
            range_pct = round(((cmp - low) / max(high - low, 1.0)) * 100.0, 1)
            enriched.append(
                {
                    **row,
                    "exchange": stock.get("exchange", row.get("exchange", "NSE")),
                    "day_change": round(cmp - float(stock["prev_close"]), 2),
                    "range_52w_pct": max(0.0, min(100.0, range_pct)),
                    "ai_score": sc.final_score,
                    "ai_rating": sc.rating,
                }
            )
        else:
            enriched.append(row)
    return enriched


def build_watchlist_eod_report(
    *,
    user: dict[str, Any],
    items: list[dict[str, Any]],
    report_date_ist: str,
) -> str:
    """Format an End-of-Day NSE/BSE/MCX watchlist performance digest."""
    if not items:
        return (
            f"MarketMitra AI End-of-Day Watchlist Report ({report_date_ist})\n"
            "Your watchlist currently has 0 tracked instruments. Add NSE, BSE, or MCX symbols in Watchlist to receive daily performance summaries."
        )

    sorted_by_perf = sorted(items, key=lambda x: float(x.get("day_change_pct", 0.0)), reverse=True)
    gainers = sum(1 for i in items if float(i.get("day_change_pct", 0.0)) >= 0)
    decliners = len(items) - gainers
    avg_chg = sum(float(i.get("day_change_pct", 0.0)) for i in items) / len(items)

    top = sorted_by_perf[0]
    bottom = sorted_by_perf[-1]
    lines = [
        f"MarketMitra AI — End-of-Day Watchlist Performance ({report_date_ist})",
        f"Account: {user.get('full_name', '')} ({user.get('email', '')})",
        f"Summary: {len(items)} tracked | {gainers} Gainers | {decliners} Decliners | Avg 1D Move: {avg_chg:+.2f}%",
        f"Top Mover: {top['ticker']} [{top.get('exchange', 'NSE')}] {float(top.get('day_change_pct', 0.0)):+.2f}% | "
        f"Weakest: {bottom['ticker']} [{bottom.get('exchange', 'NSE')}] {float(bottom.get('day_change_pct', 0.0)):+.2f}%",
        "",
        "Watchlist Breakdown:",
    ]

    for row in items:
        exch = str(row.get("exchange") or "NSE")
        cmp_val = float(row.get("cmp", 0.0))
        chg_pct = float(row.get("day_change_pct", 0.0))
        chg_pts = float(row.get("day_change", 0.0))
        rating = row.get("ai_rating", "Hold")
        score = float(row.get("ai_score", 50.0))
        target = row.get("target_price")
        target_note = ""
        if target:
            t_val = float(target)
            if cmp_val >= t_val:
                target_note = f" | Target ₹{t_val:,.0f} HIT"
            else:
                upside = ((t_val - cmp_val) / max(cmp_val, 1.0)) * 100.0
                target_note = f" | Target ₹{t_val:,.0f} ({upside:+.1f}%)"
        lines.append(
            f"- {row['ticker']} [{exch}]: ₹{cmp_val:,.2f} ({chg_pts:+.2f} / {chg_pct:+.2f}%) | "
            f"AI {rating} ({score:.0f}/100){target_note}"
        )

    return "\n".join(lines)


async def send_user_eod_watchlist_alert(
    repo: MarketRepository,
    user: dict[str, Any],
    *,
    recipient_email: str | None = None,
    sync_live: bool = True,
) -> dict[str, Any]:
    """Sync watchlist quotes (best-effort) and dispatch the user's EOD watchlist report."""
    user_id = int(user["id"])
    raw_items = repo.list_watchlist(user_id)

    if sync_live and raw_items:
        service = LiveMarketSyncService(repo)
        async with service._new_client() as client:
            for item in raw_items:
                try:
                    await service.sync_stock(item["ticker"], client)
                except Exception:
                    continue
        raw_items = repo.list_watchlist(user_id)

    enriched = enrich_watchlist_items(raw_items, repo)
    today_ist = datetime.now(UTC).astimezone(IST_TZ).date().isoformat()
    target_email = (recipient_email or user.get("alert_email") or "").strip().lower()
    if not target_email or "@" not in target_email:
        raise ValueError("Please configure a valid alert email address first.")

    report_body = build_watchlist_eod_report(
        user=user,
        items=enriched,
        report_date_ist=today_ist,
    )
    delivery = send_watchlist_eod_alert_email(
        to_email=target_email,
        recipient_name=str(user.get("full_name") or user.get("email") or "Investor"),
        report_date_ist=today_ist,
        report_body=report_body,
        items=enriched,
    )
    repo.mark_eod_alert_sent(user_id, today_ist)
    return {
        "status": "sent",
        "recipient_email": target_email,
        "delivery": delivery["delivery"],
        "report_date_ist": today_ist,
        "items_count": len(enriched),
        "preview_text": delivery["preview_text"],
    }


async def run_due_eod_watchlist_alerts(repo: MarketRepository) -> int:
    """Dispatch scheduled EOD watchlist alerts for users whose IST send time has arrived."""
    now_ist = datetime.now(UTC).astimezone(IST_TZ)
    today_ist = now_ist.date().isoformat()
    hhmm_now = now_ist.strftime("%H:%M")

    sent_count = 0
    for user in repo.list_users_for_eod_alerts():
        if str(user.get("last_eod_alert_date") or "") == today_ist:
            continue
        send_after = str(user.get("alert_send_time_ist") or "15:45")
        if hhmm_now < send_after:
            continue
        try:
            await send_user_eod_watchlist_alert(repo, user, sync_live=True)
            sent_count += 1
        except Exception:
            continue
    return sent_count
