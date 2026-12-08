"""IPO evaluation, risk rating, and live NSE/GMP synchronization engine."""

from __future__ import annotations

import asyncio
import html
import os
import re
from contextlib import suppress
from datetime import UTC, date, datetime, timedelta
from typing import Any

import httpx

from app.core.cache import get_cache
from app.core.security import sanitize_text
from app.db.repository import MarketRepository
from app.services.ipo_alert_service import run_ipo_gmp_alerts
from app.services.news_engine import IST_TZ, ist_today_bounds

NSE_HOME_URL = "https://www.nseindia.com"
NSE_CURRENT_IPO_URL = "https://www.nseindia.com/api/ipo-current-issue"
NSE_UPCOMING_IPO_URL = "https://www.nseindia.com/api/all-upcoming-issues?category=ipo"
NSE_PAST_IPO_URL = "https://www.nseindia.com/api/public-past-issues"
NSE_IPO_DETAIL_URL = "https://www.nseindia.com/api/ipo-detail?symbol={symbol}"
IPOWATCH_GMP_URL = "https://ipowatch.in/ipo-grey-market-premium-latest-ipo-gmp/"

NSE_HEADERS = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
    "Accept": "application/json,text/html,*/*",
    "Referer": "https://www.nseindia.com/market-data/all-upcoming-issues-ipo",
}

_DATE_FORMATS = (
    "%Y-%m-%d",
    "%d-%b-%Y",
    "%d-%B-%Y",
    "%d %b %Y",
    "%d %B %Y",
    "%d/%m/%Y",
)


def parse_nse_date(raw: str | None) -> str:
    """Parse NSE date formats (e.g. '07-Dec-2026', '2026-12-07 00:00:00') to YYYY-MM-DD."""
    text = (raw or "").strip()
    if not text or text == "-" or text.upper() in {"TBD", "NA", "N/A", "NULL"}:
        return ""
    if " " in text and len(text) >= 19 and text[4] == "-":
        text = text.split(" ", 1)[0]
    title_text = text.title()
    for candidate in (text, title_text):
        for fmt in _DATE_FORMATS:
            with suppress(ValueError):
                return datetime.strptime(candidate, fmt).date().isoformat()
    return ""


def estimate_listing_date(close_iso: str, explicit_listing: str | None = None) -> str:
    """Return explicit ISO listing date, or estimate T+4 calendar days after close date."""
    parsed = parse_nse_date(explicit_listing)
    if parsed:
        return parsed
    if close_iso:
        with suppress(ValueError):
            close_dt = date.fromisoformat(close_iso)
            return (close_dt + timedelta(days=4)).isoformat()
    return "TBD"


def compute_ipo_status(
    open_date: str,
    close_date: str,
    fallback: str = "closed",
    today_ist: str | None = None,
) -> str:
    """Compute IPO status ('upcoming' | 'open' | 'closed') from IST date vs open/close dates."""
    today = today_ist or ist_today_bounds()[0]
    open_iso = parse_nse_date(open_date) or open_date
    close_iso = parse_nse_date(close_date) or close_date
    if open_iso and re.match(r"^\d{4}-\d{2}-\d{2}$", open_iso) and today < open_iso:
        return "upcoming"
    if (
        open_iso
        and close_iso
        and re.match(r"^\d{4}-\d{2}-\d{2}$", open_iso)
        and re.match(r"^\d{4}-\d{2}-\d{2}$", close_iso)
        and open_iso <= today <= close_iso
    ):
        return "open"
    if close_iso and re.match(r"^\d{4}-\d{2}-\d{2}$", close_iso) and today > close_iso:
        return "closed"
    return fallback if fallback in {"upcoming", "open", "closed"} else "closed"


def parse_price_range(raw: str | None) -> tuple[float, float]:
    """Extract (min_price, max_price) from NSE price band strings like 'Rs 625 to Rs.657'."""
    text = (raw or "").replace(",", "")
    nums = [float(x) for x in re.findall(r"\d+(?:\.\d+)?", text)]
    if not nums:
        return 0.0, 0.0
    if len(nums) == 1:
        return round(nums[0], 2), round(nums[0], 2)
    return round(min(nums[0], nums[1]), 2), round(max(nums[0], nums[1]), 2)


def parse_bid_lot(text: str | None, max_price: float) -> int:
    """Extract bid lot integer from NSE issueInfo or estimate standard retail lot."""
    if text:
        match = re.search(r"(\d[\d,]*)", text)
        if match:
            val = int(match.group(1).replace(",", ""))
            if val > 0:
                return val
    if max_price > 0:
        return max(1, round(14500.0 / max_price))
    return 1


def _to_float(val: Any, default: float = 0.0) -> float:
    if val is None:
        return default
    text = str(val).replace(",", "").strip()
    if not text or text in {"-", "NA", "N/A"}:
        return default
    with suppress(ValueError):
        return float(text)
    return default


def parse_issue_size_cr(
    issue_info_map: dict[str, str],
    raw_shares: Any,
    max_price: float,
) -> float:
    """Extract issue size in INR Crores from NSE issueInfo text or shares * upper price."""
    size_text = issue_info_map.get("issue size", "")
    if size_text:
        m_million = re.search(r"Rs\.?\s*([\d,]+(?:\.\d+)?)\s*million", size_text, re.I)
        if m_million:
            return round(float(m_million.group(1).replace(",", "")) / 10.0, 2)
        m_cr = re.search(r"Rs\.?\s*([\d,]+(?:\.\d+)?)\s*(?:cr|crore)", size_text, re.I)
        if m_cr:
            return round(float(m_cr.group(1).replace(",", "")), 2)
    shares = _to_float(raw_shares, 0.0)
    if shares > 0 and max_price > 0:
        return round((shares * max_price) / 1e7, 2)
    return 0.0


def parse_subscription_breakdown(
    bid_details: list[dict[str, Any]],
    fallback_total: float = 0.0,
) -> tuple[float, float, float, float]:
    """Return `(qib, nii, retail, total)` subscription multipliers from NSE bidDetails."""
    qib = nii = retail = 0.0
    total = fallback_total
    for row in bid_details:
        sr = str(row.get("srNo") or "").strip()
        cat = str(row.get("category") or "").lower()
        times = _to_float(row.get("noOfTime"), 0.0)
        if sr == "1" or ("qualified institutional" in cat and "(" in cat and "a" not in sr):
            qib = round(times, 2)
        elif sr == "2" or (cat.startswith("non institutional investors") and "." not in sr):
            nii = round(times, 2)
        elif sr == "3" or ("retail individual" in cat and "(" in cat and "a" not in sr and "b" not in sr):
            retail = round(times, 2)
        elif cat == "total" and times > 0:
            total = round(times, 2)
    return qib, nii, retail, round(total, 2)


def _norm_company_key(name: str) -> str:
    text = html.unescape(name or "").lower()
    text = re.sub(r"\([^)]*\)", " ", text)
    text = re.sub(r"\b(limited|ltd|india|private|pvt)\b", " ", text)
    text = re.sub(r"[^a-z0-9]+", " ", text)
    return " ".join(text.split())


def parse_ipowatch_gmp(html_text: str) -> dict[str, dict[str, Any]]:
    """Parse IPOWatch latest IPO GMP table into normalized company key -> GMP metadata."""
    results: dict[str, dict[str, Any]] = {}
    tables = re.findall(r"<table.*?</table>", html_text or "", re.S | re.I)
    if not tables:
        return results
    rows = re.findall(r"<tr.*?</tr>", tables[0], re.S | re.I)
    for row in rows[1:]:
        cells = [
            re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", cell))).strip()
            for cell in re.findall(r"<t[hd][^>]*>.*?</t[hd]>", row, re.S | re.I)
        ]
        if len(cells) < 5 or not cells[0]:
            continue
        key = _norm_company_key(cells[0])
        if not key:
            continue
        cleaned_gmp = re.sub(r"[₹,\s+]", "", cells[1])
        gmp_match = re.search(r"(-?\d+(?:\.\d+)?)", cleaned_gmp)
        gmp_val = float(gmp_match.group(1)) if gmp_match else 0.0
        results[key] = {
            "gmp": gmp_val,
            "trend": cells[2] if len(cells) > 2 else "",
            "board": cells[6] if len(cells) > 6 else "",
            "updated": cells[8] if len(cells) > 8 else "",
        }
    return results


def match_gmp(company: str, gmp_map: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """Match an NSE IPO company name against parsed IPOWatch GMP records."""
    key = _norm_company_key(company)
    if key in gmp_map:
        return gmp_map[key]
    for g_key, payload in gmp_map.items():
        if key.startswith(g_key) or g_key.startswith(key):
            return payload
    key_tokens = set(key.split())
    best_match: dict[str, Any] = {}
    best_overlap = 0
    for g_key, payload in gmp_map.items():
        overlap = len(key_tokens & set(g_key.split()))
        if overlap >= 2 and overlap > best_overlap:
            best_overlap = overlap
            best_match = payload
    return best_match


class LiveIPOSyncEngine:
    """Fetches real-time Indian IPOs from NSE India and GMP data from IPOWatch."""

    def __init__(self, repo: MarketRepository) -> None:
        self.repo = repo

    async def _fetch_ipo_detail(
        self,
        client: httpx.AsyncClient,
        symbol: str,
        semaphore: asyncio.Semaphore,
    ) -> tuple[str, dict[str, Any]]:
        async with semaphore:
            try:
                resp = await client.get(NSE_IPO_DETAIL_URL.format(symbol=symbol))
                if resp.status_code == 200:
                    data = resp.json()
                    if isinstance(data, dict):
                        return symbol, data
            except Exception:
                pass
        return symbol, {}

    def _build_record(
        self,
        raw: dict[str, Any],
        default_status: str,
        detail: dict[str, Any],
        gmp_map: dict[str, dict[str, Any]],
        today_ist: str,
    ) -> dict[str, Any] | None:
        symbol = str(raw.get("symbol") or "").strip().upper()
        company = sanitize_text(
            str(raw.get("companyName") or raw.get("company") or symbol),
            max_length=140,
        )
        if not symbol or not company:
            return None

        info_map: dict[str, str] = {}
        for entry in (detail.get("issueInfo") or {}).get("dataList") or []:
            title = str(entry.get("title") or "").strip().lower()
            value = str(entry.get("value") or "").strip()
            if title and value:
                info_map[title] = value.strip('"')

        open_date = (
            parse_nse_date(raw.get("issueStartDate") or raw.get("ipoStartDate") or raw.get("orderStartDate"))
            or today_ist
        )
        close_date = (
            parse_nse_date(raw.get("issueEndDate") or raw.get("ipoEndDate") or raw.get("orderEndDate"))
            or open_date
        )
        status = compute_ipo_status(open_date, close_date, fallback=default_status, today_ist=today_ist)
        listing_date = estimate_listing_date(close_date, raw.get("listingDate"))

        price_str = info_map.get("price range") or raw.get("issuePrice") or raw.get("priceRange") or ""
        price_min, price_max = parse_price_range(str(price_str))
        if price_max <= 0:
            price_min, price_max = 100.0, 100.0

        lot_size = parse_bid_lot(info_map.get("bid lot") or info_map.get("minimum order quantity"), price_max)
        issue_size_cr = parse_issue_size_cr(info_map, raw.get("issueSize") or raw.get("noOfSharesOffered"), price_max)

        fallback_total = _to_float(raw.get("noOfTime"), 0.0)
        qib, nii, retail, total_sub = parse_subscription_breakdown(
            detail.get("bidDetails") or [],
            fallback_total=fallback_total,
        )

        gmp_meta = match_gmp(company, gmp_map)
        gmp = float(gmp_meta.get("gmp", 0.0))

        series = str(raw.get("series") or raw.get("securityType") or "Equity").strip()
        board = "NSE SME" if series.upper() == "SME" else "NSE Mainboard"
        issue_type = str(raw.get("issueType") or "Book Building IPO").strip()
        lead_mgr = sanitize_text(info_map.get("book running lead managers", ""), max_length=120)
        note_parts = [f"{board} ({issue_type})"]
        if lead_mgr:
            note_parts.append(f"BRLM: {lead_mgr}")
        if gmp_meta.get("updated"):
            note_parts.append(f"GMP updated {gmp_meta['updated']}")

        return {
            "company": company,
            "symbol": symbol,
            "sector": board,
            "status": status,
            "issue_price_min": price_min,
            "issue_price_max": price_max,
            "lot_size": lot_size,
            "issue_size_cr": issue_size_cr,
            "gmp": gmp,
            "qib_subscription": qib,
            "nii_subscription": nii,
            "retail_subscription": retail,
            "total_subscription": total_sub,
            "open_date": open_date,
            "close_date": close_date,
            "listing_date": listing_date,
            "fundamentals_note": " · ".join(note_parts),
        }

    async def sync_live_ipos(
        self,
        *,
        client: httpx.AsyncClient | None = None,
    ) -> list[dict[str, Any]]:
        """Fetch live Open, Upcoming, and Closed Indian IPOs from NSE + IPOWatch GMP."""
        today_ist = ist_today_bounds()[0]
        owns_client = client is None
        http_client = client or httpx.AsyncClient(
            timeout=10.0,
            headers=NSE_HEADERS,
            follow_redirects=True,
        )
        records: list[dict[str, Any]] = []
        try:
            with suppress(Exception):
                await http_client.get(NSE_HOME_URL)

            cur_res, up_res, past_res, gmp_res = await asyncio.gather(
                http_client.get(NSE_CURRENT_IPO_URL),
                http_client.get(NSE_UPCOMING_IPO_URL),
                http_client.get(NSE_PAST_IPO_URL),
                http_client.get(IPOWATCH_GMP_URL),
                return_exceptions=True,
            )

            current_list = cur_res.json() if isinstance(cur_res, httpx.Response) and cur_res.status_code == 200 else []
            upcoming_list = up_res.json() if isinstance(up_res, httpx.Response) and up_res.status_code == 200 else []
            past_list = past_res.json() if isinstance(past_res, httpx.Response) and past_res.status_code == 200 else []
            gmp_html = gmp_res.text if isinstance(gmp_res, httpx.Response) and gmp_res.status_code == 200 else ""
            gmp_map = parse_ipowatch_gmp(gmp_html)

            candidates: list[tuple[dict[str, Any], str]] = []
            seen_symbols: set[str] = set()
            for bucket, default_status in (
                (current_list[:10] if isinstance(current_list, list) else [], "open"),
                (upcoming_list[:8] if isinstance(upcoming_list, list) else [], "upcoming"),
                (past_list[:8] if isinstance(past_list, list) else [], "closed"),
            ):
                for item in bucket:
                    sym = str(item.get("symbol") or "").strip().upper()
                    if not sym or sym in seen_symbols:
                        continue
                    seen_symbols.add(sym)
                    candidates.append((item, default_status))

            semaphore = asyncio.Semaphore(6)
            detail_pairs = await asyncio.gather(
                *[
                    self._fetch_ipo_detail(http_client, str(item["symbol"]).strip().upper(), semaphore)
                    for item, _ in candidates
                ]
            )
            detail_map = dict(detail_pairs)

            for item, default_status in candidates:
                sym = str(item["symbol"]).strip().upper()
                rec = self._build_record(
                    item,
                    default_status=default_status,
                    detail=detail_map.get(sym, {}),
                    gmp_map=gmp_map,
                    today_ist=today_ist,
                )
                if rec is not None:
                    records.append(rec)

            if records:
                _rows, events = self.repo.replace_live_ipos_with_events(records)
                cache = get_cache()
                cache.set_json(
                    f"ipo:daily_refreshed:{today_ist}",
                    {
                        "date": today_ist,
                        "count": len(records),
                        "synced_at": datetime.now(UTC).astimezone(IST_TZ).strftime("%d %b %Y, %I:%M %p IST"),
                        "source": "NSE India Live + IPOWatch GMP",
                    },
                    ttl_seconds=1800,
                )
                cache.clear_prefix("dashboard:overview")
                if events and not os.getenv("PYTEST_CURRENT_TEST"):
                    with suppress(Exception):
                        await asyncio.to_thread(run_ipo_gmp_alerts, self.repo, events=events)
        finally:
            if owns_client:
                await http_client.aclose()
        return records

    async def ensure_todays_ipos(self, *, force: bool = False) -> list[dict[str, Any]]:
        """Ensure IPO listings are synchronized with live NSE data and today's IST date."""
        if os.getenv("PYTEST_CURRENT_TEST") and not force:
            return []

        today_str = ist_today_bounds()[0]
        cache = get_cache()
        cache_key = f"ipo:daily_refreshed:{today_str}"
        if not force and cache.get_json(cache_key) is not None:
            return []

        synced = await self.sync_live_ipos()
        if not synced:
            # Even offline, keep stored IPO open/upcoming/closed statuses accurate vs today's date
            for existing in self.repo.list_ipos():
                recomputed = compute_ipo_status(
                    existing.get("open_date", ""),
                    existing.get("close_date", ""),
                    fallback=existing.get("status", "closed"),
                    today_ist=today_str,
                )
                if recomputed != existing.get("status"):
                    self.repo.upsert_ipo({**existing, "status": recomputed})
        return synced


def compute_allotment_chance(
    *,
    status: str,
    retail_sub: float,
    total_sub: float,
    gmp_pct: float,
    issue_size_cr: float,
) -> tuple[str, float | None, str]:
    """Estimate retail IPO allotment odds ('High' | 'Medium' | 'Low') and rationale."""
    eff_sub = retail_sub if retail_sub > 0 else total_sub
    if status == "upcoming" and eff_sub <= 0:
        if (issue_size_cr >= 5000.0 and gmp_pct < 25.0) or gmp_pct < 10.0:
            return (
                "High",
                None,
                "Upcoming large/moderate-demand issue; retail allotment odds are expected to be favorable.",
            )
        if gmp_pct >= 25.0 and (issue_size_cr <= 0 or issue_size_cr < 2000.0):
            return (
                "Low",
                None,
                f"High pre-open GMP ({gmp_pct:+.1f}%) on a smaller issue size usually attracts heavy retail oversubscription.",
            )
        return (
            "Medium",
            None,
            f"Moderate expected retail competition ahead of bidding (GMP {gmp_pct:+.1f}%).",
        )

    if eff_sub <= 0:
        return (
            "High",
            100.0,
            "Retail category is not yet oversubscribed (~100% chance for 1-lot valid bids).",
        )

    lot_odds = round(min(100.0, 100.0 / max(eff_sub, 1.0)), 1)
    basis = "Retail" if retail_sub > 0 else "Total"
    if eff_sub <= 2.0:
        return (
            "High",
            lot_odds,
            f"{basis} subscribed {eff_sub:.2f}x (~{lot_odds:.1f}% est. 1-lot allotment chance).",
        )
    if eff_sub <= 6.0:
        return (
            "Medium",
            lot_odds,
            f"{basis} subscribed {eff_sub:.2f}x (~{lot_odds:.1f}% est. 1-lot allotment chance) — moderate competition.",
        )
    return (
        "Low",
        lot_odds,
        f"{basis} subscribed {eff_sub:.2f}x (~{lot_odds:.1f}% est. 1-lot allotment chance) — heavily oversubscribed.",
    )


def evaluate_ipo(ipo: dict[str, Any]) -> dict[str, Any]:
    """Enrich an IPO record with GMP %, allotment odds, lot investment, and AI Risk Rating."""
    upper_price = max(float(ipo["issue_price_max"]), 1.0)
    lot_size = int(ipo["lot_size"])
    gmp = float(ipo.get("gmp", 0.0))
    prev_gmp = float(ipo.get("prev_gmp") if ipo.get("prev_gmp") is not None else gmp)
    gmp_change = round(gmp - prev_gmp, 2)
    qib = float(ipo.get("qib_subscription", 0.0))
    retail = float(ipo.get("retail_subscription", 0.0))
    total_sub = float(ipo.get("total_subscription", 0.0))
    issue_size_cr = float(ipo.get("issue_size_cr", 0.0))
    note = str(ipo.get("fundamentals_note", "")).lower()

    gmp_pct = round((gmp / upper_price) * 100.0, 2)
    min_investment = round(upper_price * lot_size, 2)
    est_listing_price = round(upper_price + gmp, 2)
    est_listing_gain_per_lot = round(gmp * lot_size, 2)

    risk_points = 50.0
    if gmp_pct >= 18.0:
        risk_points -= 18.0
    elif gmp_pct >= 8.0:
        risk_points -= 8.0
    elif gmp_pct < 4.0:
        risk_points += 14.0

    if qib >= 15.0 or total_sub >= 15.0:
        risk_points -= 15.0
    elif total_sub >= 3.0:
        risk_points -= 5.0
    elif ipo["status"] != "upcoming" and total_sub < 2.0:
        risk_points += 15.0

    if any(k in note for k in ("debt-free", "profitable", "duopoly", "margins", "sovereign", "roe")):
        risk_points -= 12.0
    if any(k in note for k in ("negative", "cash burn", "competition")):
        risk_points += 20.0

    if risk_points <= 34.0:
        ipo_rating = "Low Risk"
        ai_verdict = "Subscribe for Listing & Long-Term"
    elif risk_points <= 58.0:
        ipo_rating = "Medium Risk"
        ai_verdict = "Selective / Watch QIB Demand"
    else:
        ipo_rating = "High Risk"
        ai_verdict = "Avoid / High Valuation Volatility"

    allotment_chance, allotment_probability_pct, allotment_note = compute_allotment_chance(
        status=str(ipo.get("status") or "upcoming").lower(),
        retail_sub=retail,
        total_sub=total_sub,
        gmp_pct=gmp_pct,
        issue_size_cr=issue_size_cr,
    )

    enriched = dict(ipo)
    enriched.update(
        {
            "gmp_pct": gmp_pct,
            "prev_gmp": prev_gmp,
            "gmp_change": gmp_change,
            "gmp_updated_at": str(ipo.get("gmp_updated_at") or ""),
            "min_investment": min_investment,
            "estimated_listing_price": est_listing_price,
            "estimated_listing_gain_per_lot": est_listing_gain_per_lot,
            "ipo_rating": ipo_rating,
            "ai_verdict": ai_verdict,
            "allotment_chance": allotment_chance,
            "allotment_probability_pct": allotment_probability_pct,
            "allotment_note": allotment_note,
        }
    )
    return enriched
