"""End-of-Day (EOD) Watchlist Performance Alert builder and dispatcher."""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any

from app.db.repository import MarketRepository
from app.services.email_service import send_watchlist_eod_alert_email
from app.services.live_market_sync import LiveMarketSyncService
from app.services.market_performance import portfolio_top_market_movers
from app.services.news_engine import IST_TZ
from app.services.scoring_engine import score_stock

logger = logging.getLogger(__name__)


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
    portfolio_mover_alerts: dict[str, list[dict[str, Any]]] | None = None,
) -> str:
    """Format an End-of-Day NSE/BSE/MCX watchlist performance digest."""
    if not items:
        lines = [
            f"MarketMitra AI End-of-Day Watchlist Report ({report_date_ist})",
            "Your watchlist currently has 0 tracked instruments.",
        ]
        if portfolio_mover_alerts is not None:
            lines.extend(["", "Portfolio holdings in today's market top 20:"])
            matched = False
            for direction, label in (("gainers", "Gainers"), ("losers", "Losers")):
                for holding in portfolio_mover_alerts.get(direction, []):
                    matched = True
                    lines.append(
                        f"- {label} #{holding['market_rank']}: {holding['ticker']} "
                        f"{float(holding['day_change_pct']):+.2f}%"
                    )
            if not matched:
                lines.append("- No portfolio holdings ranked in today's top 20 gainers or losers.")
        return (
            "\n".join(lines)
            + " Add NSE, BSE, or MCX symbols in Watchlist to receive daily performance summaries."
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
    ]

    if portfolio_mover_alerts is not None:
        lines.extend(["", "Portfolio holdings in today's market top 20:"])
        matched = False
        for direction, label in (("gainers", "Gainers"), ("losers", "Losers")):
            for holding in portfolio_mover_alerts.get(direction, []):
                matched = True
                lines.append(
                    f"- {label} #{holding['market_rank']}: {holding['ticker']} "
                    f"{float(holding['day_change_pct']):+.2f}%"
                )
        if not matched:
            lines.append("- No portfolio holdings ranked in today's top 20 gainers or losers.")

    lines.extend(["", "Watchlist Breakdown:"])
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
    portfolio = repo.get_or_create_default_portfolio(user_id)
    portfolio_holdings = repo.get_portfolio_holdings(int(portfolio["id"]))

    if sync_live and (raw_items or portfolio_holdings):
        service = LiveMarketSyncService(repo)
        tickers = {
            str(item.get("ticker") or "").strip().upper()
            for item in [*raw_items, *portfolio_holdings]
            if item.get("ticker")
        }
        async with service._new_client() as client:
            for ticker in sorted(tickers):
                try:
                    await service.sync_stock(ticker, client)
                except Exception:
                    continue
        raw_items = repo.list_watchlist(user_id)

    enriched = enrich_watchlist_items(raw_items, repo)
    portfolio_mover_alerts = portfolio_top_market_movers(
        portfolio_holdings,
        repo.list_stocks(limit=1000),
    )
    today_ist = datetime.now(UTC).astimezone(IST_TZ).date().isoformat()
    target_email = (recipient_email or user.get("alert_email") or "").strip().lower()
    if not target_email or "@" not in target_email:
        raise ValueError("Please configure a valid alert email address first.")

    report_body = build_watchlist_eod_report(
        user=user,
        items=enriched,
        report_date_ist=today_ist,
        portfolio_mover_alerts=portfolio_mover_alerts,
    )
    delivery = send_watchlist_eod_alert_email(
        to_email=target_email,
        recipient_name=str(user.get("full_name") or user.get("email") or "Investor"),
        report_date_ist=today_ist,
        report_body=report_body,
        items=enriched,
        portfolio_mover_alerts=portfolio_mover_alerts,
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


async def send_user_portfolio_news_alert(
    repo: MarketRepository,
    user: dict[str, Any],
    *,
    recipient_email: str | None = None,
) -> dict[str, Any]:
    """Build and email a combined Portfolio P&L, Watchlist, and Stock News Alert report."""
    from app.services.portfolio_engine import analyze_portfolio

    user_id = int(user["id"])
    target_email = (recipient_email or user.get("alert_email") or "").strip().lower()
    if not target_email and "@" in str(user.get("email") or ""):
        target_email = str(user["email"]).strip().lower()
    if not target_email or "@" not in target_email:
        raise ValueError("Please configure a valid email address for portfolio & news alerts.")

    portfolio = repo.get_or_create_default_portfolio(user_id)
    holdings = repo.get_portfolio_holdings(int(portfolio["id"]))
    stock_lookup = {str(s["ticker"]).upper(): s for s in repo.list_stocks(limit=1000)}
    p_analysis = analyze_portfolio(holdings, stock_lookup)
    portfolio_mover_alerts = portfolio_top_market_movers(
        holdings,
        list(stock_lookup.values()),
    )

    watch_items = enrich_watchlist_items(repo.list_watchlist(user_id), repo)
    tracked_tickers = {str(h["ticker"]).upper() for h in holdings} | {
        str(w["ticker"]).upper() for w in watch_items
    }

    all_news = repo.list_news(limit=50)
    matched_news: list[dict[str, Any]] = []
    for n in all_news:
        rel = {t.strip().upper() for t in str(n.get("related_tickers") or "").split(",") if t.strip()}
        if rel & tracked_tickers:
            matched_news.append(n)
    if not matched_news:
        matched_news = all_news[:5]

    today_ist = datetime.now(UTC).astimezone(IST_TZ).date().isoformat()
    lines = [
        f"MarketMitra AI — Portfolio, Watchlist & Stock News Alert ({today_ist})",
        f"Account: {user.get('full_name', '')} ({user.get('email', '')})",
        "",
        "Portfolio Summary:",
        f"- Invested: ₹{p_analysis['total_invested']:,.2f} | Current: ₹{p_analysis['current_value']:,.2f}",
        f"- Today's Gain/Loss: ₹{p_analysis['day_pnl']:+,.2f} ({p_analysis['day_pnl_pct']:+.2f}%)",
        f"- Total Gain/Loss: ₹{p_analysis['total_pnl']:+,.2f} ({p_analysis['total_pnl_pct']:+.2f}%)",
        f"- Risk Level: {p_analysis['risk_level']} ({p_analysis['risk_score']:.1f}/100) | Diversification: {p_analysis['diversification_score']:.1f}/100",
        "",
    ]

    if p_analysis["holdings"]:
        lines.append("Top Portfolio Holdings:")
        for h in p_analysis["holdings"][:10]:
            lines.append(
                f"- {h['ticker']}: ₹{h['cmp']:,.2f} | Day ₹{h.get('day_pnl', 0.0):+,.2f} ({h.get('day_pnl_pct', 0.0):+.2f}%) | "
                f"Total ₹{h['pnl']:+,.2f} ({h['pnl_pct']:+.2f}%) | AI {h['ai_rating']}"
            )
        lines.append("")

    lines.append("Portfolio holdings in today's market top 20:")
    matched_movers = False
    for direction, label in (("gainers", "Gainers"), ("losers", "Losers")):
        for holding in portfolio_mover_alerts[direction]:
            matched_movers = True
            lines.append(
                f"- {label} #{holding['market_rank']}: {holding['ticker']} "
                f"{float(holding['day_change_pct']):+.2f}%"
            )
    if not matched_movers:
        lines.append("- No portfolio holdings ranked in today's top 20 gainers or losers.")
    lines.append("")

    if watch_items:
        lines.append("Watchlist Breakdown:")
        for w in watch_items[:10]:
            lines.append(
                f"- {w['ticker']} [{w.get('exchange', 'NSE')}]: ₹{float(w.get('cmp', 0.0)):,.2f} "
                f"({float(w.get('day_change_pct', 0.0)):+.2f}%) | AI {w.get('ai_rating', 'Hold')}"
            )
        lines.append("")

    lines.append("News Alerts (Portfolio & Watchlist Stocks):")
    for n in matched_news[:8]:
        lines.append(
            f"- [{n.get('sentiment', 'Neutral')}] {n['title']} ({n.get('related_tickers') or n.get('source', 'Market')})"
        )

    report_body = "\n".join(lines)
    delivery = send_watchlist_eod_alert_email(
        to_email=target_email,
        recipient_name=str(user.get("full_name") or user.get("email") or "Investor"),
        report_date_ist=today_ist,
        report_body=report_body,
        items=watch_items,
        portfolio_mover_alerts=portfolio_mover_alerts,
    )
    return {
        "status": "sent",
        "recipient_email": target_email,
        "delivery": delivery["delivery"],
        "report_date_ist": today_ist,
        "items_count": len(p_analysis["holdings"]) + len(watch_items),
        "news_count": len(matched_news[:8]),
        "preview_text": delivery["preview_text"],
    }


async def run_due_eod_watchlist_alerts(repo: MarketRepository) -> int:
    """Dispatch scheduled EOD watchlist alerts for users whose IST send time has arrived."""
    now_ist = datetime.now(UTC).astimezone(IST_TZ)
    today_ist = now_ist.date().isoformat()
    hhmm_now = now_ist.strftime("%H:%M")

    due_users = []
    for user in repo.list_users_for_eod_alerts():
        if str(user.get("last_eod_alert_date") or "") == today_ist:
            continue
        send_after = str(user.get("alert_send_time_ist") or "15:45")
        if hhmm_now >= send_after:
            due_users.append(user)

    if not due_users:
        return 0

    market_refreshed = False
    try:
        sync_result = await LiveMarketSyncService(repo).sync_all(include_news=False)
        market_refreshed = sync_result["stocks_updated"] > 0
    except Exception:
        logger.exception("Market refresh failed before scheduled portfolio mover alerts.")

    sent_count = 0
    for user in due_users:
        try:
            await send_user_eod_watchlist_alert(
                repo,
                user,
                sync_live=not market_refreshed,
            )
            sent_count += 1
        except Exception:
            logger.exception(
                "Scheduled portfolio mover email failed for user %s.",
                user.get("id"),
            )
            continue
    return sent_count
