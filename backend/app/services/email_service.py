"""Email delivery service for MarketMitra AI OTP verification, IPO alerts, and EOD watchlist digests."""

from __future__ import annotations

import html
import logging
import smtplib
import struct
import zlib
from email.message import EmailMessage
from functools import lru_cache
from typing import Any

from app.core.config import get_settings
from app.db.repository import MarketRepository

logger = logging.getLogger(__name__)

LOGO_CID = "marketmitra-logo"


def _png_chunk(tag: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(tag + data) & 0xFFFFFFFF
    return struct.pack("!I", len(data)) + tag + data + struct.pack("!I", crc)


@lru_cache(maxsize=1)
def build_marketmitra_logo_png(size: int = 88) -> bytes:
    """Generate a crisp RGBA PNG MarketMitra AI logo matching favicon.svg for email CID embedding."""
    width = height = size
    radius = size * 0.25
    pixels = bytearray(width * height * 4)

    def blend_pixel(x: int, y: int, r: int, g: int, b: int, alpha: float) -> None:
        if x < 0 or y < 0 or x >= width or y >= height or alpha <= 0.0:
            return
        idx = (y * width + x) * 4
        a = max(0.0, min(1.0, alpha))
        inv = 1.0 - a
        pixels[idx] = int(pixels[idx] * inv + r * a)
        pixels[idx + 1] = int(pixels[idx + 1] * inv + g * a)
        pixels[idx + 2] = int(pixels[idx + 2] * inv + b * a)
        pixels[idx + 3] = min(255, int(pixels[idx + 3] + (255 - pixels[idx + 3]) * a))

    # Rounded square dark-navy to deep-emerald-slate gradient background
    for y in range(height):
        for x in range(width):
            cx = min(max(x + 0.5, radius), width - radius)
            cy = min(max(y + 0.5, radius), height - radius)
            dist = ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2) ** 0.5
            if dist > radius + 0.8:
                continue
            edge_alpha = max(0.0, min(1.0, radius + 0.8 - dist))
            t = (x + y) / float(width + height)
            r = int(15 + t * 10)
            g = int(23 + t * 28)
            b = int(42 + t * 24)
            blend_pixel(x, y, r, g, b, edge_alpha)

    # Chart polyline coordinates scaled from favicon.svg (viewBox 64x64)
    scale = size / 64.0
    segments = [
        ((12.0 * scale, 42.0 * scale), (24.0 * scale, 30.0 * scale)),
        ((24.0 * scale, 30.0 * scale), (33.0 * scale, 37.0 * scale)),
        ((33.0 * scale, 37.0 * scale), (50.0 * scale, 18.0 * scale)),
    ]
    stroke_r = 2.6 * scale
    for (x1, y1), (x2, y2) in segments:
        dx, dy = x2 - x1, y2 - y1
        seg_len2 = dx * dx + dy * dy
        min_x = max(0, int(min(x1, x2) - stroke_r - 2))
        max_x = min(width - 1, int(max(x1, x2) + stroke_r + 2))
        min_y = max(0, int(min(y1, y2) - stroke_r - 2))
        max_y = min(height - 1, int(max(y1, y2) + stroke_r + 2))
        for y in range(min_y, max_y + 1):
            for x in range(min_x, max_x + 1):
                u = max(0.0, min(1.0, ((x + 0.5 - x1) * dx + (y + 0.5 - y1) * dy) / seg_len2))
                px, py = x1 + u * dx, y1 + u * dy
                d = ((x + 0.5 - px) ** 2 + (y + 0.5 - py) ** 2) ** 0.5
                if d <= stroke_r + 1.0:
                    alpha = max(0.0, min(1.0, stroke_r + 1.0 - d))
                    blend_pixel(x, y, 16, 185, 129, alpha)

    # Peak glowing dot (50, 18) radius 4.2 in 64x64 viewBox
    dot_x, dot_y, dot_r = 50.0 * scale, 18.0 * scale, 4.3 * scale
    for y in range(max(0, int(dot_y - dot_r - 2)), min(height, int(dot_y + dot_r + 3))):
        for x in range(max(0, int(dot_x - dot_r - 2)), min(width, int(dot_x + dot_r + 3))):
            d = ((x + 0.5 - dot_x) ** 2 + (y + 0.5 - dot_y) ** 2) ** 0.5
            if d <= dot_r + 1.0:
                alpha = max(0.0, min(1.0, dot_r + 1.0 - d))
                blend_pixel(x, y, 52, 211, 153, alpha)

    raw_rows = bytearray()
    stride = width * 4
    for y in range(height):
        raw_rows.append(0)
        raw_rows.extend(pixels[y * stride : (y + 1) * stride])

    ihdr = struct.pack("!IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw_rows), level=9)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", idat)
        + _png_chunk(b"IEND", b"")
    )


def _wrap_email_html(
    *,
    title: str,
    badge_text: str,
    badge_bg: str = "#ecfdf5",
    badge_color: str = "#065f46",
    accent_gradient: str = "linear-gradient(135deg, #047857 0%, #059669 45%, #0284c7 100%)",
    body_html: str,
) -> str:
    """Wrap email content in a responsive, colorful, light-themed branded MarketMitra AI shell."""
    safe_title = html.escape(title)
    safe_badge = html.escape(badge_text)
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{safe_title}</title>
</head>
<body style="margin:0;padding:0;background-color:#eef2f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#eef2f6;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;background-color:#ffffff;border-radius:22px;overflow:hidden;border:1px solid #dbe3ec;box-shadow:0 16px 40px rgba(15,23,42,0.08);">
          <tr>
            <td style="background-color:#059669;background-image:{accent_gradient};padding:26px 28px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td valign="middle">
                    <table role="presentation" cellspacing="0" cellpadding="0">
                      <tr>
                        <td valign="middle" style="padding-right:14px;">
                          <img src="cid:{LOGO_CID}" width="48" height="48" alt="MarketMitra AI Logo" style="display:block;border-radius:12px;border:2px solid rgba(255,255,255,0.35);background-color:#0f172a;" />
                        </td>
                        <td valign="middle">
                          <div style="font-size:21px;font-weight:800;letter-spacing:0.4px;color:#ffffff;line-height:1.2;">MarketMitra AI</div>
                          <div style="font-size:13px;font-weight:600;color:#d1fae5;margin-top:3px;">NSE · BSE · MCX Quant Intelligence</div>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td align="right" valign="middle">
                    <span style="display:inline-block;background-color:{badge_bg};color:{badge_color};font-size:12px;font-weight:800;letter-spacing:0.6px;padding:7px 13px;border-radius:999px;text-transform:uppercase;">{safe_badge}</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 28px 22px 28px;">
              {body_html}
            </td>
          </tr>
          <tr>
            <td style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:18px 28px;">
              <div style="font-size:13px;font-weight:700;color:#0f172a;">MarketMitra AI · Developed by Aishwar</div>
              <div style="font-size:12px;line-height:1.55;color:#64748b;margin-top:4px;">
                Educational market intelligence &amp; alerts. Market investments are subject to risk; always verify before investing.
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""


def resolve_smtp_config(repo: MarketRepository | None = None) -> dict[str, Any]:
    """Resolve active SMTP configuration from database overrides or environment variables."""
    settings = get_settings()
    db_cfg = (repo or MarketRepository()).get_smtp_settings()
    if db_cfg and str(db_cfg.get("smtp_host") or "").strip():
        return {
            "smtp_host": str(db_cfg.get("smtp_host") or "").strip(),
            "smtp_port": int(db_cfg.get("smtp_port") or 587),
            "smtp_user": str(db_cfg.get("smtp_user") or "").strip(),
            "smtp_password": str(db_cfg.get("smtp_password") or ""),
            "smtp_from": str(db_cfg.get("smtp_from") or db_cfg.get("smtp_user") or "noreply@marketmitra.ai").strip(),
            "smtp_use_tls": bool(db_cfg.get("smtp_use_tls", True)),
            "source": "admin-db",
        }
    return {
        "smtp_host": settings.smtp_host.strip(),
        "smtp_port": int(settings.smtp_port),
        "smtp_user": settings.smtp_user.strip(),
        "smtp_password": settings.smtp_password,
        "smtp_from": settings.smtp_from.strip(),
        "smtp_use_tls": settings.smtp_use_tls,
        "source": "env" if settings.smtp_host.strip() else "unconfigured",
    }


def _deliver_smtp_message(cfg: dict[str, Any], msg: EmailMessage) -> None:
    """Deliver an EmailMessage over SMTP (supporting SSL on port 465 and STARTTLS on 587)."""
    host = cfg["smtp_host"]
    port = int(cfg["smtp_port"])
    use_tls = bool(cfg["smtp_use_tls"])
    user = cfg["smtp_user"]
    password = cfg["smtp_password"]

    if port == 465:
        with smtplib.SMTP_SSL(host, port, timeout=12) as server:
            if user and password:
                server.login(user, password)
            server.send_message(msg)
    else:
        with smtplib.SMTP(host, port, timeout=12) as server:
            if use_tls:
                server.starttls()
            if user and password:
                server.login(user, password)
            server.send_message(msg)


def _send_email_or_preview(
    *,
    to_email: str,
    subject: str,
    body: str,
    html_body: str | None = None,
    preview_label: str,
    preview_value: str,
    require_smtp: bool = False,
    repo: MarketRepository | None = None,
) -> dict[str, Any]:
    """Send a multipart HTML + plain-text email via SMTP or return a local dev preview payload."""
    settings = get_settings()
    cfg = resolve_smtp_config(repo)
    if not cfg["smtp_host"] or (not require_smtp and (not cfg["smtp_user"] or not cfg["smtp_password"])):
        if require_smtp or settings.environment == "production":
            raise RuntimeError("SMTP host, username, and password/key must be configured for email delivery.")
        logger.info("DEV %s PREVIEW for %s: %s", preview_label, to_email, preview_value)
        return {
            "delivery": "dev-preview",
            "preview": preview_value,
            "html_preview": html_body,
        }

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = cfg["smtp_from"] or cfg["smtp_user"] or "noreply@marketmitra.ai"
    msg["To"] = to_email
    msg.set_content(body)
    if html_body:
        msg.add_alternative(html_body, subtype="html")
        payload = msg.get_payload()
        if isinstance(payload, list) and len(payload) > 1:
            payload[1].add_related(
                build_marketmitra_logo_png(),
                maintype="image",
                subtype="png",
                cid=f"<{LOGO_CID}>",
                filename="marketmitra-logo.png",
            )

    _deliver_smtp_message(cfg, msg)
    return {
        "delivery": "smtp",
        "preview": None,
        "html_preview": html_body,
    }


def send_registration_otp_email(to_email: str, full_name: str, otp_code: str) -> dict[str, Any]:
    """Send a polished HTML + plain-text 6-digit verification OTP with big copyable digits."""
    safe_name = html.escape(full_name or "Investor")
    safe_otp = html.escape(otp_code.strip())
    body = (
        f"Hello {full_name},\n\n"
        f"Your MarketMitra AI email verification OTP is: {otp_code}\n\n"
        "This code expires in 10 minutes.\n"
        "After verifying your email, kindly wait for validation and approval from Aishwar "
        "before signing in.\n\n"
        "— MarketMitra AI"
    )
    html_body = _wrap_email_html(
        title="Verify Your MarketMitra AI Email",
        badge_text="Email OTP",
        badge_bg="#fef3c7",
        badge_color="#92400e",
        accent_gradient="linear-gradient(135deg, #059669 0%, #0d9488 50%, #2563eb 100%)",
        body_html=f"""
          <h1 style="margin:0 0 10px 0;font-size:25px;font-weight:800;color:#0f172a;letter-spacing:-0.3px;">
            Verify Your Email Address
          </h1>
          <p style="margin:0 0 18px 0;font-size:17px;line-height:1.65;color:#334155;">
            Hello <strong style="color:#0f172a;">{safe_name}</strong>, welcome to <strong style="color:#047857;">MarketMitra AI</strong>!
            Use the 6-digit verification code below to confirm your registration.
          </p>

          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:20px 0;">
            <tr>
              <td align="center" style="background:linear-gradient(135deg,#ecfdf5 0%,#eff6ff 100%);background-color:#ecfdf5;border:2px dashed #10b981;border-radius:18px;padding:24px 18px;">
                <div style="font-size:13px;font-weight:800;letter-spacing:1.6px;text-transform:uppercase;color:#047857;margin-bottom:10px;">
                  One-Time Verification Code
                </div>
                <div style="display:inline-block;background-color:#ffffff;border:2px solid #a7f3d0;border-radius:14px;padding:14px 26px;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:42px;font-weight:900;letter-spacing:12px;color:#064e3b;line-height:1.1;user-select:all;-webkit-user-select:all;">{safe_otp}</div>
                <div style="margin-top:12px;font-size:14px;font-weight:600;color:#1e40af;">
                  Double-click or tap &amp; hold the code above to copy it cleanly
                </div>
              </td>
            </tr>
          </table>

          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:16px;">
            <tr>
              <td style="background-color:#fffbeb;border:1px solid #fde68a;border-radius:14px;padding:16px 18px;">
                <div style="font-size:15px;font-weight:700;color:#92400e;">What happens next?</div>
                <p style="margin:6px 0 0 0;font-size:15px;line-height:1.6;color:#78350f;">
                  This OTP expires in <strong>10 minutes</strong>. Once verified, kindly wait for validation and approval from <strong>Aishwar</strong> before signing in.
                </p>
              </td>
            </tr>
          </table>
        """,
    )
    res = _send_email_or_preview(
        to_email=to_email,
        subject="MarketMitra AI — Verify Your Email Registration (OTP)",
        body=body,
        html_body=html_body,
        preview_label="OTP",
        preview_value=otp_code,
    )
    return {
        "delivery": res["delivery"],
        "dev_otp": res["preview"],
    }


def _rating_badge_colors(rating: str) -> tuple[str, str]:
    key = rating.lower()
    if "strong buy" in key or key == "buy" or "low risk" in key or key == "high":
        return "#dcfce7", "#166534"
    if key == "hold" or "medium" in key:
        return "#fef3c7", "#92400e"
    return "#ffe4e6", "#9f1239"


def _build_watchlist_eod_html(
    *,
    recipient_name: str,
    report_date_ist: str,
    items: list[dict[str, Any]],
    portfolio_mover_alerts: dict[str, list[dict[str, Any]]] | None = None,
) -> str:
    safe_name = html.escape(recipient_name or "Investor")
    safe_date = html.escape(report_date_ist)
    portfolio_alert_rows = []
    if portfolio_mover_alerts is not None:
        for direction, label, bg, fg in (
            ("gainers", "Top 20 Gainers", "#ecfdf5", "#047857"),
            ("losers", "Top 20 Losers", "#fff1f2", "#be123c"),
        ):
            for item in portfolio_mover_alerts.get(direction, []):
                ticker = html.escape(str(item.get("ticker") or ""))
                rank = int(item.get("market_rank") or 0)
                change = float(item.get("day_change_pct") or 0.0)
                portfolio_alert_rows.append(
                    f"""<tr style="background-color:{bg};">
                      <td style="padding:9px 10px;font-size:14px;font-weight:800;color:#0f172a;">{ticker}</td>
                      <td style="padding:9px 10px;color:{fg};font-size:13px;font-weight:700;">{html.escape(label)} · #{rank}</td>
                      <td align="right" style="padding:9px 10px;color:{fg};font-family:monospace;font-size:14px;font-weight:800;">{change:+.2f}%</td>
                    </tr>"""
                )
        if not portfolio_alert_rows:
            portfolio_alert_rows.append(
                '<tr><td colspan="3" style="padding:11px;color:#64748b;font-size:13px;">No portfolio holdings ranked in today\'s top 20 gainers or losers.</td></tr>'
            )
    portfolio_alert_section = (
        """<h2 style="margin:22px 0 8px;font-size:17px;font-weight:800;color:#0f172a;">Portfolio mover alerts · Today</h2>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;margin-bottom:18px;">
          <thead><tr style="background:#f1f5f9;color:#475569;font-size:11px;text-transform:uppercase;">
            <th align="left" style="padding:9px 10px;">Holding</th><th align="left" style="padding:9px 10px;">Market rank</th><th align="right" style="padding:9px 10px;">1D move</th>
          </tr></thead><tbody>"""
        + "".join(portfolio_alert_rows)
        + "</tbody></table>"
        if portfolio_mover_alerts is not None
        else ""
    )
    if not items:
        return _wrap_email_html(
            title=f"End-of-Day Watchlist Report ({report_date_ist})",
            badge_text="EOD Watchlist",
            badge_bg="#dbeafe",
            badge_color="#1e40af",
            body_html=f"""
              <h1 style="margin:0 0 10px 0;font-size:24px;font-weight:800;color:#0f172a;">End-of-Day Watchlist Digest</h1>
              <p style="font-size:16px;line-height:1.65;color:#334155;">
                Hello <strong>{safe_name}</strong>, your watchlist currently has <strong>0 tracked instruments</strong> for {safe_date}.
                Add NSE, BSE, or MCX symbols in Watchlist to receive daily colorful performance summaries.
              </p>
              {portfolio_alert_section}
            """,
        )

    sorted_by_perf = sorted(items, key=lambda x: float(x.get("day_change_pct", 0.0)), reverse=True)
    gainers = sum(1 for i in items if float(i.get("day_change_pct", 0.0)) >= 0)
    decliners = len(items) - gainers
    avg_chg = sum(float(i.get("day_change_pct", 0.0)) for i in items) / len(items)
    top = sorted_by_perf[0]
    bottom = sorted_by_perf[-1]
    avg_color = "#047857" if avg_chg >= 0 else "#be123c"

    rows_html = []
    for idx, row in enumerate(items):
        bg = "#ffffff" if idx % 2 == 0 else "#f8fafc"
        exch = html.escape(str(row.get("exchange") or "NSE"))
        ticker = html.escape(str(row.get("ticker") or ""))
        cmp_val = float(row.get("cmp", 0.0))
        chg_pct = float(row.get("day_change_pct", 0.0))
        chg_pts = float(row.get("day_change", 0.0))
        rating = str(row.get("ai_rating", "Hold"))
        score = float(row.get("ai_score", 50.0))
        chg_bg, chg_fg = ("#dcfce7", "#166534") if chg_pct >= 0 else ("#ffe4e6", "#9f1239")
        r_bg, r_fg = _rating_badge_colors(rating)

        target_html = "<span style='color:#64748b;'>—</span>"
        target = row.get("target_price")
        if target:
            t_val = float(target)
            if cmp_val >= t_val:
                target_html = f"<span style='color:#166534;font-weight:700;'>₹{t_val:,.0f} HIT</span>"
            else:
                upside = ((t_val - cmp_val) / max(cmp_val, 1.0)) * 100.0
                target_html = f"<span style='color:#1d4ed8;font-weight:600;'>₹{t_val:,.0f} ({upside:+.1f}%)</span>"

        rows_html.append(
            f"""
            <tr style="background-color:{bg};border-bottom:1px solid #e2e8f0;">
              <td style="padding:12px 10px;font-size:15px;font-weight:800;color:#0f172a;">
                {ticker}
                <span style="display:inline-block;margin-left:4px;background-color:#e0f2fe;color:#0369a1;font-size:11px;font-weight:700;padding:2px 7px;border-radius:999px;">{exch}</span>
              </td>
              <td align="right" style="padding:12px 10px;font-family:monospace;font-size:15px;font-weight:700;color:#0f172a;">₹{cmp_val:,.2f}</td>
              <td align="right" style="padding:12px 10px;">
                <span style="display:inline-block;background-color:{chg_bg};color:{chg_fg};font-family:monospace;font-size:13px;font-weight:800;padding:4px 9px;border-radius:8px;">
                  {chg_pts:+.2f} ({chg_pct:+.2f}%)
                </span>
              </td>
              <td align="center" style="padding:12px 10px;">
                <span style="display:inline-block;background-color:{r_bg};color:{r_fg};font-size:12px;font-weight:800;padding:4px 9px;border-radius:999px;">
                  {html.escape(rating)} · {score:.0f}
                </span>
              </td>
              <td align="right" style="padding:12px 10px;font-size:13px;">{target_html}</td>
            </tr>
            """
        )

    return _wrap_email_html(
        title=f"End-of-Day Watchlist Performance ({report_date_ist})",
        badge_text=f"EOD · {safe_date}",
        badge_bg="#dbeafe",
        badge_color="#1e3a8a",
        accent_gradient="linear-gradient(135deg, #047857 0%, #0284c7 55%, #4f46e5 100%)",
        body_html=f"""
          <h1 style="margin:0 0 8px 0;font-size:24px;font-weight:800;color:#0f172a;">End-of-Day Watchlist Performance</h1>
          <p style="margin:0 0 18px 0;font-size:16px;line-height:1.6;color:#334155;">
            Hello <strong>{safe_name}</strong>, here is your daily closing summary for <strong>{safe_date}</strong>.
          </p>

          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-bottom:18px;">
            <tr>
              <td width="25%" style="padding:4px;">
                <div style="background-color:#f1f5f9;border:1px solid #cbd5e1;border-radius:14px;padding:12px;text-align:center;">
                  <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#475569;">Tracked</div>
                  <div style="font-size:22px;font-weight:900;color:#0f172a;margin-top:4px;">{len(items)}</div>
                </div>
              </td>
              <td width="25%" style="padding:4px;">
                <div style="background-color:#ecfdf5;border:1px solid #a7f3d0;border-radius:14px;padding:12px;text-align:center;">
                  <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#047857;">Gainers</div>
                  <div style="font-size:22px;font-weight:900;color:#065f46;margin-top:4px;">{gainers}</div>
                </div>
              </td>
              <td width="25%" style="padding:4px;">
                <div style="background-color:#fff1f2;border:1px solid #fecdd3;border-radius:14px;padding:12px;text-align:center;">
                  <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#be123c;">Decliners</div>
                  <div style="font-size:22px;font-weight:900;color:#9f1239;margin-top:4px;">{decliners}</div>
                </div>
              </td>
              <td width="25%" style="padding:4px;">
                <div style="background-color:#eff6ff;border:1px solid #bfdbfe;border-radius:14px;padding:12px;text-align:center;">
                  <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#1d4ed8;">Avg 1D</div>
                  <div style="font-size:20px;font-weight:900;color:{avg_color};margin-top:4px;">{avg_chg:+.2f}%</div>
                </div>
              </td>
            </tr>
          </table>

          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-bottom:20px;">
            <tr>
              <td width="50%" style="padding-right:6px;">
                <div style="background-color:#ecfdf5;border:1px solid #6ee7b7;border-radius:14px;padding:14px;">
                  <div style="font-size:12px;font-weight:800;color:#047857;text-transform:uppercase;">Top Mover</div>
                  <div style="font-size:17px;font-weight:800;color:#064e3b;margin-top:4px;">
                    {html.escape(str(top['ticker']))} ({float(top.get('day_change_pct', 0.0)):+.2f}%)
                  </div>
                </div>
              </td>
              <td width="50%" style="padding-left:6px;">
                <div style="background-color:#fff1f2;border:1px solid #fda4af;border-radius:14px;padding:14px;">
                  <div style="font-size:12px;font-weight:800;color:#be123c;text-transform:uppercase;">Weakest</div>
                  <div style="font-size:17px;font-weight:800;color:#881337;margin-top:4px;">
                    {html.escape(str(bottom['ticker']))} ({float(bottom.get('day_change_pct', 0.0)):+.2f}%)
                  </div>
                </div>
              </td>
            </tr>
          </table>

          {portfolio_alert_section}

          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
            <thead>
              <tr style="background-color:#0f172a;color:#ffffff;font-size:12px;text-transform:uppercase;letter-spacing:0.5px;">
                <th align="left" style="padding:11px 10px;">Symbol</th>
                <th align="right" style="padding:11px 10px;">CMP</th>
                <th align="right" style="padding:11px 10px;">1D Move</th>
                <th align="center" style="padding:11px 10px;">AI Rating</th>
                <th align="right" style="padding:11px 10px;">Target</th>
              </tr>
            </thead>
            <tbody>
              {"".join(rows_html)}
            </tbody>
          </table>
        """,
    )


def send_watchlist_eod_alert_email(
    *,
    to_email: str,
    recipient_name: str,
    report_date_ist: str,
    report_body: str,
    items: list[dict[str, Any]] | None = None,
    portfolio_mover_alerts: dict[str, list[dict[str, Any]]] | None = None,
) -> dict[str, Any]:
    """Send the End-of-Day Watchlist Performance digest via SMTP or local dev preview."""
    if items is not None:
        html_body = _build_watchlist_eod_html(
            recipient_name=recipient_name,
            report_date_ist=report_date_ist,
            items=items,
            portfolio_mover_alerts=portfolio_mover_alerts,
        )
    else:
        safe_body = html.escape(report_body).replace("\n", "<br/>")
        html_body = _wrap_email_html(
            title=f"End-of-Day Watchlist Performance ({report_date_ist})",
            badge_text="EOD Watchlist",
            body_html=f"""
              <h1 style="margin:0 0 12px 0;font-size:23px;font-weight:800;color:#0f172a;">End-of-Day Watchlist Performance</h1>
              <div style="font-size:16px;line-height:1.7;color:#334155;">{safe_body}</div>
            """,
        )

    res = _send_email_or_preview(
        to_email=to_email,
        subject=f"MarketMitra AI — End-of-Day Watchlist Performance ({report_date_ist})",
        body=f"Hello {recipient_name},\n\n{report_body}\n\n— MarketMitra AI",
        html_body=html_body,
        preview_label="EOD WATCHLIST ALERT",
        preview_value=report_body,
    )
    return {
        "delivery": res["delivery"],
        "preview_text": res["preview"] or report_body,
    }


def send_smtp_test_email(to_email: str) -> dict[str, Any]:
    """Send a live SMTP connectivity test email (requires configured SMTP host)."""
    html_body = _wrap_email_html(
        title="SMTP Email Service Verified",
        badge_text="SMTP Verified",
        badge_bg="#dcfce7",
        badge_color="#166534",
        accent_gradient="linear-gradient(135deg, #059669 0%, #10b981 50%, #0ea5e9 100%)",
        body_html=f"""
          <h1 style="margin:0 0 10px 0;font-size:25px;font-weight:800;color:#065f46;">
            SMTP Email Delivery Active
          </h1>
          <p style="margin:0 0 18px 0;font-size:17px;line-height:1.65;color:#334155;">
            Your <strong>MarketMitra AI</strong> SMTP email service is verified and delivering colorful HTML alerts cleanly to
            <strong>{html.escape(to_email)}</strong>.
          </p>
          <div style="background-color:#ecfdf5;border:1px solid #6ee7b7;border-radius:14px;padding:16px 18px;font-size:15px;color:#064e3b;">
            Enabled for: <strong>Registration OTPs</strong> · <strong>IPO &amp; GMP Alerts</strong> · <strong>EOD Watchlist Reports</strong>
          </div>
        """,
    )
    res = _send_email_or_preview(
        to_email=to_email,
        subject="MarketMitra AI — SMTP Email Service Verified",
        body=(
            "Hello,\n\n"
            "Your MarketMitra AI SMTP email service is configured and working properly "
            "for Registration OTPs, IPO & GMP Alerts, and End-of-Day Watchlist Performance Alerts.\n\n"
            "— MarketMitra AI"
        ),
        html_body=html_body,
        preview_label="SMTP TEST",
        preview_value="OK",
        require_smtp=True,
    )
    return {"status": "sent", "delivery": res["delivery"], "recipient_email": to_email}


def _build_ipo_gmp_html(
    *,
    recipient_name: str,
    report_date_ist: str,
    ipos: list[dict[str, Any]],
    events: list[dict[str, Any]] | None = None,
) -> str:
    safe_name = html.escape(recipient_name or "Investor")
    safe_date = html.escape(report_date_ist)
    upcoming = [i for i in ipos if i.get("status") == "upcoming"]
    opened = [i for i in ipos if i.get("status") == "open"]
    gmp_shifts = [i for i in ipos if abs(float(i.get("gmp_change", 0.0))) >= 0.01]

    triggers_html = ""
    if events:
        pills = []
        for ev in events[:8]:
            ev_type = str(ev.get("type") or "")
            comp = html.escape(str(ev.get("company") or ev.get("symbol") or ""))
            sym = html.escape(str(ev.get("symbol") or ""))
            new_gmp = float(ev.get("new_gmp", 0.0))
            old_gmp = float(ev.get("old_gmp", 0.0))
            if ev_type == "gmp_change":
                delta = round(new_gmp - old_gmp, 2)
                bg, fg, arrow = ("#dcfce7", "#166534", "▲") if delta > 0 else ("#ffe4e6", "#9f1239", "▼")
                pills.append(
                    f"<div style='background-color:{bg};color:{fg};border-radius:10px;padding:10px 14px;margin-bottom:8px;font-size:14px;font-weight:700;'>"
                    f"{arrow} GMP Shift: {comp} ({sym}) · ₹{old_gmp:.0f} → ₹{new_gmp:.0f} ({delta:+.0f})</div>"
                )
            elif ev_type == "new_upcoming":
                pills.append(
                    f"<div style='background-color:#fef3c7;color:#92400e;border-radius:10px;padding:10px 14px;margin-bottom:8px;font-size:14px;font-weight:700;'>"
                    f"NEW UPCOMING: {comp} ({sym}) · Initial GMP ₹{new_gmp:+.0f}</div>"
                )
            else:
                pills.append(
                    f"<div style='background-color:#dbeafe;color:#1e40af;border-radius:10px;padding:10px 14px;margin-bottom:8px;font-size:14px;font-weight:700;'>"
                    f"OPEN FOR BIDDING: {comp} ({sym}) · GMP ₹{new_gmp:+.0f}</div>"
                )
        triggers_html = f"""
          <div style="margin-bottom:18px;">
            <div style="font-size:14px;font-weight:800;color:#0f172a;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:8px;">Live Triggers</div>
            {"".join(pills)}
          </div>
        """

    def render_ipo_cards(title_text: str, list_items: list[dict[str, Any]], empty_text: str) -> str:
        if not list_items:
            return f"""
              <div style="margin-top:16px;padding:14px;background-color:#f8fafc;border:1px dashed #cbd5e1;border-radius:12px;font-size:14px;color:#64748b;">
                <strong>{html.escape(title_text)}:</strong> {html.escape(empty_text)}
              </div>
            """
        cards = []
        for item in list_items[:8]:
            allot = str(item.get("allotment_chance") or "Medium")
            allot_bg, allot_fg = _rating_badge_colors(allot)
            r_bg, r_fg = _rating_badge_colors(str(item.get("ipo_rating") or "Medium Risk"))
            gmp = float(item.get("gmp", 0.0))
            gmp_pct = float(item.get("gmp_pct", 0.0))
            gmp_color = "#047857" if gmp >= 0 else "#be123c"
            cards.append(
                f"""
                <div style="border:1px solid #e2e8f0;border-radius:14px;padding:15px;margin-bottom:12px;background-color:#ffffff;">
                  <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                    <tr>
                      <td>
                        <div style="font-size:17px;font-weight:800;color:#0f172a;">{html.escape(str(item['company']))}</div>
                        <div style="font-size:13px;color:#475569;margin-top:2px;">
                          {html.escape(str(item['symbol']))} · {html.escape(str(item['sector']))} · {html.escape(str(item['open_date']))} to {html.escape(str(item['close_date']))}
                        </div>
                      </td>
                      <td align="right" valign="top">
                        <span style="display:inline-block;background-color:{r_bg};color:{r_fg};font-size:11px;font-weight:800;padding:4px 9px;border-radius:999px;">
                          {html.escape(str(item['ipo_rating']))}
                        </span>
                      </td>
                    </tr>
                  </table>
                  <div style="margin-top:10px;font-size:14px;color:#1e293b;">
                    <strong>Price:</strong> ₹{float(item['issue_price_min']):.0f}–₹{float(item['issue_price_max']):.0f} &nbsp;|&nbsp;
                    <strong>Min Inv:</strong> ₹{float(item['min_investment']):,.0f} &nbsp;|&nbsp;
                    <strong>GMP:</strong> <span style="color:{gmp_color};font-weight:800;">₹{gmp:+.0f} ({gmp_pct:+.1f}%)</span> &nbsp;|&nbsp;
                    <strong>Sub:</strong> {float(item['total_subscription']):.2f}x
                  </div>
                  <div style="margin-top:10px;">
                    <span style="display:inline-block;background-color:{allot_bg};color:{allot_fg};font-size:12px;font-weight:800;padding:4px 10px;border-radius:999px;">
                      Allotment Chances: {html.escape(allot)}
                    </span>
                    <span style="display:inline-block;margin-left:8px;font-size:13px;font-weight:700;color:#0369a1;">
                      Verdict: {html.escape(str(item['ai_verdict']))}
                    </span>
                  </div>
                </div>
                """
            )
        return f"""
          <div style="margin-top:18px;">
            <div style="font-size:15px;font-weight:800;color:#0f172a;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:10px;">
              {html.escape(title_text)}
            </div>
            {"".join(cards)}
          </div>
        """

    return _wrap_email_html(
        title=f"Upcoming IPO & GMP Alerts ({report_date_ist})",
        badge_text="IPO & GMP Pulse",
        badge_bg="#fae8ff",
        badge_color="#86198f",
        accent_gradient="linear-gradient(135deg, #059669 0%, #0ea5e9 52%, #7c3aed 100%)",
        body_html=f"""
          <h1 style="margin:0 0 8px 0;font-size:24px;font-weight:800;color:#0f172a;">Upcoming IPO &amp; GMP Intelligence</h1>
          <p style="margin:0 0 18px 0;font-size:16px;line-height:1.6;color:#334155;">
            Hello <strong>{safe_name}</strong>, here is your NSE IPO &amp; Grey Market Premium snapshot for <strong>{safe_date}</strong>.
          </p>

          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-bottom:18px;">
            <tr>
              <td width="33%" style="padding:4px;">
                <div style="background-color:#fffbeb;border:1px solid #fde68a;border-radius:14px;padding:12px;text-align:center;">
                  <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#b45309;">Upcoming</div>
                  <div style="font-size:22px;font-weight:900;color:#92400e;margin-top:4px;">{len(upcoming)}</div>
                </div>
              </td>
              <td width="33%" style="padding:4px;">
                <div style="background-color:#ecfdf5;border:1px solid #a7f3d0;border-radius:14px;padding:12px;text-align:center;">
                  <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#047857;">Open Now</div>
                  <div style="font-size:22px;font-weight:900;color:#065f46;margin-top:4px;">{len(opened)}</div>
                </div>
              </td>
              <td width="33%" style="padding:4px;">
                <div style="background-color:#eff6ff;border:1px solid #bfdbfe;border-radius:14px;padding:12px;text-align:center;">
                  <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#1d4ed8;">GMP Moves</div>
                  <div style="font-size:22px;font-weight:900;color:#1e3a8a;margin-top:4px;">{len(gmp_shifts)}</div>
                </div>
              </td>
            </tr>
          </table>

          {triggers_html}
          {render_ipo_cards("Currently Open IPOs", opened, "No IPOs open for bidding today.")}
          {render_ipo_cards("Upcoming IPOs", upcoming, "None scheduled on NSE today.")}
        """,
    )


def send_ipo_gmp_alert_email(
    *,
    to_email: str,
    recipient_name: str,
    report_date_ist: str,
    report_body: str,
    ipos: list[dict[str, Any]] | None = None,
    events: list[dict[str, Any]] | None = None,
    repo: MarketRepository | None = None,
) -> dict[str, Any]:
    """Send Upcoming IPO & GMP change alerts via configured SMTP or dev preview."""
    if ipos is not None:
        html_body = _build_ipo_gmp_html(
            recipient_name=recipient_name,
            report_date_ist=report_date_ist,
            ipos=ipos,
            events=events,
        )
    else:
        safe_body = html.escape(report_body).replace("\n", "<br/>")
        html_body = _wrap_email_html(
            title=f"Upcoming IPO & GMP Alerts ({report_date_ist})",
            badge_text="IPO & GMP Pulse",
            body_html=f"""
              <h1 style="margin:0 0 12px 0;font-size:23px;font-weight:800;color:#0f172a;">Upcoming IPO &amp; GMP Alerts</h1>
              <div style="font-size:16px;line-height:1.7;color:#334155;">{safe_body}</div>
            """,
        )

    res = _send_email_or_preview(
        to_email=to_email,
        subject=f"MarketMitra AI — Upcoming IPO & GMP Alerts ({report_date_ist})",
        body=f"Hello {recipient_name},\n\n{report_body}\n\n— MarketMitra AI",
        html_body=html_body,
        preview_label="IPO GMP ALERT",
        preview_value=report_body,
        repo=repo,
    )
    return {
        "delivery": res["delivery"],
        "preview_text": res["preview"] or report_body,
    }
