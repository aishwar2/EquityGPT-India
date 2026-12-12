-- MarketMitra AI — PostgreSQL Initial Schema Migration (001_init.sql)
-- Covers all 9 core tables: users, stocks, financials, portfolios, holdings, ipo, watchlists, recommendations, market_news

CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) NOT NULL UNIQUE,
    full_name VARCHAR(120) NOT NULL,
    hashed_password VARCHAR(255) NOT NULL DEFAULT '',
    auth_provider VARCHAR(32) NOT NULL DEFAULT 'local',
    google_sub VARCHAR(128) UNIQUE,
    preferred_model VARCHAR(64) NOT NULL DEFAULT 'llama3.2',
    risk_profile VARCHAR(32) NOT NULL DEFAULT 'moderate',
    profile_image TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    is_admin BOOLEAN NOT NULL DEFAULT FALSE,
    email_verified BOOLEAN NOT NULL DEFAULT TRUE,
    eod_alerts_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    alert_email VARCHAR(255) NOT NULL DEFAULT '',
    alert_send_time_ist VARCHAR(10) NOT NULL DEFAULT '15:45',
    last_eod_alert_date VARCHAR(16) NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stocks (
    id SERIAL PRIMARY KEY,
    ticker VARCHAR(24) NOT NULL UNIQUE,
    name VARCHAR(180) NOT NULL,
    exchange VARCHAR(16) NOT NULL DEFAULT 'NSE',
    sector VARCHAR(80) NOT NULL,
    industry VARCHAR(120) NOT NULL DEFAULT '',
    market_cap_category VARCHAR(24) NOT NULL DEFAULT 'Large Cap',
    cmp DOUBLE PRECISION NOT NULL,
    prev_close DOUBLE PRECISION NOT NULL,
    day_change_pct DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    high_52w DOUBLE PRECISION NOT NULL,
    low_52w DOUBLE PRECISION NOT NULL,
    market_cap_cr DOUBLE PRECISION NOT NULL,
    pe_ratio DOUBLE PRECISION NOT NULL,
    sector_pe DOUBLE PRECISION NOT NULL DEFAULT 24.0,
    eps DOUBLE PRECISION NOT NULL,
    roe DOUBLE PRECISION NOT NULL,
    roce DOUBLE PRECISION NOT NULL,
    debt_to_equity DOUBLE PRECISION NOT NULL,
    promoter_holding DOUBLE PRECISION NOT NULL,
    fii_holding DOUBLE PRECISION NOT NULL,
    dii_holding DOUBLE PRECISION NOT NULL,
    revenue_growth_yoy DOUBLE PRECISION NOT NULL,
    profit_growth_yoy DOUBLE PRECISION NOT NULL,
    dividend_yield DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    rsi_14 DOUBLE PRECISION NOT NULL DEFAULT 55.0,
    dma_50 DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    dma_200 DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    beta DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    volume_ratio DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    themes VARCHAR(255) NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stocks_sector ON stocks(sector);
CREATE INDEX IF NOT EXISTS idx_stocks_mcap_cat ON stocks(market_cap_category);

CREATE TABLE IF NOT EXISTS financials (
    id SERIAL PRIMARY KEY,
    stock_id INTEGER NOT NULL REFERENCES stocks(id) ON DELETE CASCADE,
    fiscal_year VARCHAR(16) NOT NULL,
    revenue_cr DOUBLE PRECISION NOT NULL,
    ebitda_cr DOUBLE PRECISION NOT NULL,
    net_profit_cr DOUBLE PRECISION NOT NULL,
    operating_margin_pct DOUBLE PRECISION NOT NULL,
    eps DOUBLE PRECISION NOT NULL,
    free_cash_flow_cr DOUBLE PRECISION NOT NULL DEFAULT 0.0
);

CREATE INDEX IF NOT EXISTS idx_financials_stock_id ON financials(stock_id);

CREATE TABLE IF NOT EXISTS portfolios (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(120) NOT NULL DEFAULT 'Primary Portfolio',
    description VARCHAR(255) NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_portfolios_user_id ON portfolios(user_id);

CREATE TABLE IF NOT EXISTS holdings (
    id SERIAL PRIMARY KEY,
    portfolio_id INTEGER NOT NULL REFERENCES portfolios(id) ON DELETE CASCADE,
    ticker VARCHAR(24) NOT NULL,
    quantity DOUBLE PRECISION NOT NULL,
    buy_price DOUBLE PRECISION NOT NULL,
    added_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_holdings_portfolio_id ON holdings(portfolio_id);
CREATE INDEX IF NOT EXISTS idx_holdings_ticker ON holdings(ticker);

CREATE TABLE IF NOT EXISTS portfolio_history_snapshots (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    snapshot_date VARCHAR(10) NOT NULL,
    current_value DOUBLE PRECISION NOT NULL,
    invested_amount DOUBLE PRECISION NOT NULL,
    holdings_json TEXT NOT NULL DEFAULT '[]',
    CONSTRAINT uq_portfolio_history_user_date UNIQUE (user_id, snapshot_date)
);

CREATE INDEX IF NOT EXISTS idx_portfolio_history_user_date
    ON portfolio_history_snapshots(user_id, snapshot_date);

CREATE TABLE IF NOT EXISTS tracked_mutual_funds (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    scheme_code INTEGER NOT NULL,
    fund_json TEXT NOT NULL,
    CONSTRAINT uq_tracked_fund_user_scheme UNIQUE (user_id, scheme_code)
);

CREATE INDEX IF NOT EXISTS idx_tracked_funds_user ON tracked_mutual_funds(user_id);

CREATE TABLE IF NOT EXISTS ipo (
    id SERIAL PRIMARY KEY,
    company VARCHAR(180) NOT NULL UNIQUE,
    symbol VARCHAR(24) NOT NULL,
    sector VARCHAR(80) NOT NULL,
    status VARCHAR(24) NOT NULL,
    issue_price_min DOUBLE PRECISION NOT NULL,
    issue_price_max DOUBLE PRECISION NOT NULL,
    lot_size INTEGER NOT NULL,
    issue_size_cr DOUBLE PRECISION NOT NULL,
    gmp DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    qib_subscription DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    nii_subscription DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    retail_subscription DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    total_subscription DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    open_date VARCHAR(32) NOT NULL,
    close_date VARCHAR(32) NOT NULL,
    listing_date VARCHAR(32) NOT NULL,
    fundamentals_note TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_ipo_status ON ipo(status);

CREATE TABLE IF NOT EXISTS watchlists (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ticker VARCHAR(24) NOT NULL,
    target_price DOUBLE PRECISION,
    notes VARCHAR(255) NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_watchlist_user_ticker UNIQUE (user_id, ticker)
);

CREATE INDEX IF NOT EXISTS idx_watchlists_user_id ON watchlists(user_id);

CREATE TABLE IF NOT EXISTS recommendations (
    id SERIAL PRIMARY KEY,
    stock_id INTEGER NOT NULL REFERENCES stocks(id) ON DELETE CASCADE,
    ticker VARCHAR(24) NOT NULL,
    fundamental_score DOUBLE PRECISION NOT NULL,
    technical_score DOUBLE PRECISION NOT NULL,
    growth_score DOUBLE PRECISION NOT NULL,
    risk_score DOUBLE PRECISION NOT NULL,
    final_score DOUBLE PRECISION NOT NULL,
    rating VARCHAR(24) NOT NULL,
    signal VARCHAR(12) NOT NULL,
    reasons_json TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_recommendations_ticker ON recommendations(ticker);

CREATE TABLE IF NOT EXISTS market_news (
    id SERIAL PRIMARY KEY,
    title VARCHAR(300) NOT NULL,
    source VARCHAR(64) NOT NULL,
    url VARCHAR(500) NOT NULL,
    raw_summary TEXT NOT NULL,
    ai_summary TEXT NOT NULL,
    sentiment VARCHAR(16) NOT NULL,
    sentiment_score DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    related_tickers VARCHAR(255) NOT NULL DEFAULT '',
    published_at VARCHAR(64) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_market_news_source ON market_news(source);
CREATE INDEX IF NOT EXISTS idx_market_news_sentiment ON market_news(sentiment);

CREATE TABLE IF NOT EXISTS registration_otps (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) NOT NULL UNIQUE,
    full_name VARCHAR(120) NOT NULL,
    hashed_password VARCHAR(255) NOT NULL,
    otp_hash VARCHAR(128) NOT NULL,
    expires_at VARCHAR(64) NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS system_settings (
    setting_key VARCHAR(100) PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS broker_sessions (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    broker_user_id VARCHAR(64) NOT NULL,
    broker_user_name VARCHAR(120) NOT NULL,
    encrypted_access_token TEXT NOT NULL,
    connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
