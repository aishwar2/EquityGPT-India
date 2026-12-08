"""Upcoming IPO & Grey Market Premium (GMP) Change Alert builder and dispatcher."""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime
from typing import Any

from app.db.repository import MarketRepository
from app.services.email_service import send_ipo_gmp_alert_email
from app.services.news_engine import IST_TZ


def compute_ipo_snapshot_digest(ipos: list[dict[str, Any]]) -> str:
    """Compute a stable SHA-256 digest of upcoming/open IPO statuses and GMP values."""
    relevant = sorted(
        (
            {
                "symbol": str(i.get("symbol") or "").upper(),
                "status": str(i.get("status") or "").lower(),
                "gmp": round(float(i.get("gmp") or 0.0), 2),
                "open_date": str(i.get("open_date") or ""),
            }
            for i in ipos
            if str(i.get("status") or "").lower() in {"upcoming", "open"}
        ),
        key=lambda row: row["symbol"],
    )
    return hashlib.sha256(json.dumps(relevant, sort_keys=True).encode("utf-8")).hexdigest()[:24]


def build_ipo_gmp_alert_report(
    *,
    ipos: list[dict[str, Any]],
    events: list[dict[str, Any]] | None = None,
    report_date_ist: str,
) -> str:
    """Format an email report highlighting Upcoming IPOs, Open IPOs, and GMP changes."""
    from app.services.ipo_engine import evaluate_ipo

    evaluated = [evaluate_ipo(i) for i in ipos]
    upcoming = [i for i in evaluated if i["status"] == "upcoming"]
    opened = [i for i in evaluated if i["status"] == "open"]

    gmp_shifts = [i for i in evaluated if abs(float(i.get("gmp_change", 0.0))) >= 0.01]
    lines: list[str] = [
        f"MarketMitra AI — Upcoming IPO & GMP Change Alert ({report_date_ist})",
        f"Snapshot: {len(upcoming)} Upcoming | {len(opened)} Currently Open | {len(gmp_shifts)} Recent GMP Moves",
        "",
    ]

    if events:
        lines.append("Live Triggers Detected:")
        for ev in events[:10]:
            ev_type = ev.get("type", "")
            comp = ev.get("company", ev.get("symbol", ""))
            sym = ev.get("symbol", "")
            new_gmp = float(ev.get("new_gmp", 0.0))
            old_gmp = float(ev.get("old_gmp", 0.0))
            if ev_type == "gmp_change":
                delta = round(new_gmp - old_gmp, 2)
                direction = "UP" if delta > 0 else "DOWN"
                lines.append(
                    f"- GMP {direction}: {comp} ({sym}) shifted from ₹{old_gmp:.0f} to ₹{new_gmp:.0f} ({delta:+.0f})"
                )
            elif ev_type == "new_upcoming":
                lines.append(f"- NEW UPCOMING IPO: {comp} ({sym}) | Initial GMP: ₹{new_gmp:+.0f}")
            elif ev_type in {"new_open", "status_open"}:
                lines.append(f"- NOW OPEN FOR BIDDING: {comp} ({sym}) | Current GMP: ₹{new_gmp:+.0f}")
        lines.append("")
    elif gmp_shifts:
        lines.append("Latest GMP Movements:")
        for item in gmp_shifts[:10]:
            delta = float(item.get("gmp_change", 0.0))
            lines.append(
                f"- {item['company']} ({item['symbol']}): ₹{item['prev_gmp']:.0f} -> ₹{item['gmp']:.0f} ({delta:+.0f}, {item['gmp_pct']:+.1f}%)"
            )
        lines.append("")

    if upcoming:
        lines.append("Upcoming IPOs:")
        for item in upcoming[:8]:
            lines.append(
                f"- {item['company']} ({item['symbol']}) [{item['sector']}] | "
                f"Price: ₹{item['issue_price_min']:.0f}-₹{item['issue_price_max']:.0f} | "
                f"Lot: {item['lot_size']} (Min ₹{item['min_investment']:,.0f}) | "
                f"GMP: ₹{item['gmp']:+.0f} ({item['gmp_pct']:+.1f}%) | "
                f"Window: {item['open_date']} to {item['close_date']} | "
                f"Allotment: {item['allotment_chance']} | Rating: {item['ipo_rating']}"
            )
        lines.append("")
    else:
        lines.append("Upcoming IPOs: None scheduled on NSE today.\n")

    if opened:
        lines.append("Currently Open IPOs:")
        for item in opened[:8]:
            delta = float(item.get("gmp_change", 0.0))
            delta_str = f" (Δ {delta:+.0f})" if abs(delta) >= 0.01 else ""
            lines.append(
                f"- {item['company']} ({item['symbol']}) | "
                f"GMP: ₹{item['gmp']:+.0f}{delta_str} ({item['gmp_pct']:+.1f}%) | "
                f"Sub: {item['total_subscription']:.2f}x | "
                f"Closes: {item['close_date']} | Allotment: {item['allotment_chance']} | "
                f"Verdict: {item['ai_verdict']}"
            )

    return "\n".join(lines).strip()


def send_user_ipo_gmp_alert(
    repo: MarketRepository,
    user: dict[str, Any],
    *,
    recipient_email: str | None = None,
    events: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Build and dispatch an Upcoming IPO & GMP change alert for a single user."""
    user_id = int(user["id"])
    settings_row = repo.get_user_ipo_alert_settings(user_id) or user
    target_email = (
        recipient_email
        or settings_row.get("ipo_alert_email")
        or settings_row.get("alert_email")
        or ""
    ).strip().lower()
    if not target_email and "@" in str(user.get("email") or ""):
        target_email = str(user["email"]).strip().lower()
    if not target_email or "@" not in target_email:
        raise ValueError("Please configure a valid email address for IPO & GMP alerts.")

    from app.services.ipo_engine import evaluate_ipo

    ipos = repo.list_ipos()
    evaluated_ipos = [evaluate_ipo(i) for i in ipos]
    now_ist = datetime.now(UTC).astimezone(IST_TZ)
    report_date_ist = now_ist.date().isoformat()
    sent_label = now_ist.strftime("%d %b %Y, %I:%M %p IST")
    digest = compute_ipo_snapshot_digest(ipos)
    report_body = build_ipo_gmp_alert_report(
        ipos=ipos,
        events=events,
        report_date_ist=report_date_ist,
    )
    delivery = send_ipo_gmp_alert_email(
        to_email=target_email,
        recipient_name=str(user.get("full_name") or user.get("email") or "Investor"),
        report_date_ist=report_date_ist,
        report_body=report_body,
        ipos=evaluated_ipos,
        events=events,
        repo=repo,
    )
    repo.mark_ipo_alert_sent(user_id, digest, sent_label)
    return {
        "status": "sent",
        "recipient_email": target_email,
        "delivery": delivery["delivery"],
        "report_date_ist": report_date_ist,
        "upcoming_count": sum(1 for i in ipos if i.get("status") == "upcoming"),
        "gmp_changes_count": sum(
            1 for i in ipos if abs(float(i.get("gmp", 0.0)) - float(i.get("prev_gmp", i.get("gmp", 0.0)))) >= 0.01
        ),
        "preview_text": delivery["preview_text"],
    }


def run_ipo_gmp_alerts(
    repo: MarketRepository,
    *,
    events: list[dict[str, Any]] | None = None,
) -> int:
    """Notify subscribed users when new upcoming/open IPOs appear or GMP values change."""
    ipos = repo.list_ipos()
    digest = compute_ipo_snapshot_digest(ipos)
    has_material_event = bool(events)
    sent_count = 0

    for user in repo.list_users_for_ipo_alerts():
        last_digest = str(user.get("last_ipo_alert_digest") or "")
        if last_digest == digest:
            continue
        # Only notify on a fresh subscription digest or a material upcoming/GMP change event
        if last_digest and not has_material_event:
            continue
        try:
            send_user_ipo_gmp_alert(repo, user, events=events)
            sent_count += 1
        except Exception:
            continue
    return sent_count
