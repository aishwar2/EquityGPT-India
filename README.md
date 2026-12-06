# MarketMitra AI

**AI-Powered Indian Stock Market Analysis, Portfolio Diagnostics, IPO Intelligence & Quant Terminal**

MarketMitra AI is a production-grade full-stack FinTech platform built for Indian retail and institutional investors tracking NSE & BSE equities.

---

## Project Overview

MarketMitra AI unifies fundamental equity research, quantitative multi-factor scoring (`0–100`), CSV portfolio risk & diversification diagnostics, live IPO GMP/subscription tracking, multi-source news sentiment summarization, and an Ollama-powered conversational AI advisor (`Llama 3.2` & `Qwen 2.5`) into a sleek dark/light glassmorphic terminal.

---

## Architecture Diagram

```mermaid
flowchart LR
    U["Investor Browser (Next.js 15 + React 19 + Recharts + Zustand)"] -->|"HTTPS / REST + JWT + CSRF"| API["FastAPI Gateway & Security Middleware"]
    API -->|"Cache Hit/Miss"| R["Redis 7 Cache (In-Memory Fallback)"]
    API -->|"Parameterized SQL"| PG["PostgreSQL 16 (9 Tables + Alembic)"]
    API -->|"Grounded DB RAG Prompt"| OL["Ollama AI Runtime (Llama 3.2 / Qwen 2.5)"]
    API -->|"Domain Engines"| ENG["Scoring · Portfolio CSV · IPO Risk · Scanner · News Sentiment"]
```

---

## Key Features

### 1. Deep Stock Analysis (`/analysis`)
- Search NSE/BSE tickers (`RELIANCE`, `TCS`, `INFY`, `TATAMOTORS`, `HAL`, `BEL`, `RVNL`, etc.).
- Displays **CMP, PE Ratio, EPS, ROE, ROCE, Debt/Equity, Promoter/FII/DII Holding, Revenue Growth, Profit Growth, Market Cap, Sector**.
- Interactive **12-Month Price + 50/200-DMA Chart**, **4-Year Financials Bar Chart**, and **Multi-Factor Radar**.
- Generates **BUY / HOLD / SELL** (`Strong Buy`, `Buy`, `Hold`, `Reduce`, `Sell`), **0–100 AI Score**, and plain-English reasoning.

### 2. Portfolio Analyzer (`/portfolio`)
- Upload `.csv` files or paste `Ticker,Qty,BuyPrice` holdings directly.
- Calculates **Portfolio Value, Invested Value, P&L (₹ and %), Day Change, Risk Score, Diversification Score (HHI), Sector Allocation Donut Chart, Overexposure Alerts, and Rebalancing Suggestions**.

### 3. IPO Tracker (`/ipo`)
- Filter **Upcoming, Open, and Closed** Indian mainboard IPOs.
- Tracks **Company, Issue Price Band, Lot Size, Min Lot Investment, GMP (₹ & %), QIB/NII/Retail/Total Subscription, Listing Date**.
- Generates **IPO Rating** (`Low Risk`, `Medium Risk`, `High Risk`) with listing-gain estimates.

### 4. AI Financial Advisor (`/advisor`)
- Natural language chat powered by **Ollama (`Llama 3.2` / `Qwen 2.5`)** + **Database RAG** across stocks, financials, IPOs, portfolios, and news.
- Supports prompts like *"Should I buy Tata Motors?"*, *"Suggest stocks under ₹500"*, *"Best defence stocks"*, *"Best railway stocks"*, *"Compare TCS vs Infosys"*.
- Enforces educational disclaimer: *"This is educational analysis and not financial advice."*

### 5. Market Scanner (`/scanner`)
- Filter by **PE Ratio, ROE, Debt/Equity, Revenue Growth, Market Cap Category, and Sector**.
- One-click presets: **Top Growth Stocks, Value Stocks, Momentum Stocks, Dividend Stocks**.

### 6. Watchlist (`/watchlist`)
- Save stocks with target prices and thesis notes, tracking **daily price changes, 52-Week High, 52-Week Low, and 52W range gauge**.

### 7. AI News Engine (`/` Dashboard)
- Aggregates **NSE News, Moneycontrol, and Economic Times** headlines with AI summaries and **Bullish / Bearish / Neutral** sentiment tags.

### 8. Settings & Auth (`/settings`)
- Dark & Light theme switcher, JWT + Google OAuth 2.0 sign-in, Ollama model preference, and live backend health diagnostics.

---

## Installation Guide

### Option A: One-Command Docker Compose (Recommended)

```bash
git clone git@github.com:aishwar2/EquityGPT-India.git
cd EquityGPT-India
cp .env.example .env
docker compose up --build
```

Services started automatically:
- **Frontend UI**: `http://localhost:3000`
- **FastAPI Backend**: `http://localhost:8000`
- **Swagger / OpenAPI Docs**: `http://localhost:8000/docs`
- **PostgreSQL 16**: `localhost:5432`
- **Redis 7**: `localhost:6379`
- **Ollama (Llama 3.2 & Qwen 2.5)**: `localhost:11434`

### Option B: One-Command Local Development

```bash
make local
# or directly:
bash scripts/run-local.sh
```

### Manual Setup (Backend + Frontend)

```bash
# Backend
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000

# Frontend (in another terminal)
cd frontend
npm install
npm run dev
```

---

## Live Cloud Deployment (1-Click Render + Vercel)

### Option 1: Full-Stack 1-Click on Render (`render.yaml`)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/aishwar2/EquityGPT-India)

Deploys the full stack automatically from [`render.yaml`](render.yaml):
- **PostgreSQL** (`marketmitra-db`) + **Redis** (`marketmitra-redis`)
- **FastAPI Backend** (`marketmitra-api`, with live NSE + ET/Moneycontrol RSS sync enabled)
- **Next.js 15 Web UI** (`marketmitra-web`, runtime proxying `/api/v1/*` to `marketmitra-api`)

### Option 2: Next.js 15 Frontend on Vercel + Backend on Render

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/aishwar2/EquityGPT-India&root-directory=frontend&env=INTERNAL_API_URL&envDescription=URL%20of%20your%20deployed%20MarketMitra%20FastAPI%20backend)

1. Deploy [`render.yaml`](render.yaml) on Render to obtain your backend URL (e.g., `https://marketmitra-api.onrender.com`).
2. Import `aishwar2/EquityGPT-India` in **Vercel** with **Root Directory = `frontend`** (configured by [`frontend/vercel.json`](frontend/vercel.json)).
3. Set environment variable `INTERNAL_API_URL=https://marketmitra-api.onrender.com` and deploy.

---

## Screenshots Section

| View | Route | Highlights |
|---|---|---|
| **Dashboard** | `/` | NIFTY 50 / SENSEX / BANK NIFTY / INDIA VIX pulse, Top AI Picks, Sector Heatmap, Live IPOs, AI News Engine |
| **Stock Analysis** | `/analysis` | Fundamental grid, 0–100 AI Verdict card, Price & 50/200-DMA chart, Multi-Factor Radar, Annual Financials |
| **Portfolio Analyzer** | `/portfolio` | CSV uploader, P&L KPIs, Sector Donut Chart, Overexposure alerts, AI rebalancing tips |
| **IPO Tracker** | `/ipo` | Upcoming/Open/Closed tabs, GMP %, QIB/NII/Retail bars, Low/Medium/High Risk badges |
| **AI Assistant** | `/advisor` | Llama 3.2 / Qwen 2.5 switcher, DB-grounded comparison tables, quick prompts, disclaimer |
| **Market Scanner** | `/scanner` | PE/ROE/Debt/Growth/Market Cap filters + Growth, Value, Momentum, Dividend presets |
| **Watchlist** | `/watchlist` | Saved tickers, target price, 52-Week High/Low range bar, AI rating |
| **Settings** | `/settings` | Dark/Light theme, JWT/Google OAuth status, Ollama model & risk profile, system health |

---

## Testing & Coverage

```bash
# Run full backend unit, integration & API test suite with 80%+ coverage gate
make test
```

---

## Roadmap

- [ ] Real-time WebSocket tick streaming via NSE/broker data adapter
- [ ] Futures & Options (F&O) Option Chain PCR & Max Pain analyzer
- [ ] Mutual Fund overlap & SIP XIRR tracker
- [ ] Automated email/Telegram price-alert triggers
- [ ] Multi-portfolio comparison & tax-harvesting estimator (STCG / LTCG)

---

## License

Licensed under the [MIT License](LICENSE).
