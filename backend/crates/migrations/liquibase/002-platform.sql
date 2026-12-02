-- Core off-chain schema for the RWA marketplace.
CREATE TABLE app_users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    status varchar(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'frozen', 'closed'))
);
INSERT INTO app_users(id,status) VALUES('00000000-0000-0000-0000-000000000001','active') ON CONFLICT (id) DO NOTHING;

CREATE TABLE wallets (
    address varchar(44) PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
    is_primary boolean NOT NULL DEFAULT false,
    linked_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, address)
);
CREATE UNIQUE INDEX uq_wallet_primary_per_user ON wallets(user_id) WHERE is_primary;

CREATE TABLE auth_challenges (
    nonce uuid PRIMARY KEY,
    wallet_address varchar(44) NOT NULL,
    message text NOT NULL,
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_auth_challenges_expiry ON auth_challenges(expires_at) WHERE consumed_at IS NULL;

CREATE TABLE user_sessions (
    token_hash char(64) PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    wallet_address varchar(44) NOT NULL REFERENCES wallets(address) ON DELETE RESTRICT,
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_user_sessions_expiry ON user_sessions(expires_at) WHERE revoked_at IS NULL;

CREATE TABLE user_profiles (
    user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
    display_name varchar(120) NOT NULL DEFAULT 'RWA User',
    handle varchar(40) NOT NULL UNIQUE,
    role_title varchar(120) NOT NULL DEFAULT '',
    bio varchar(1200) NOT NULL DEFAULT '',
    country varchar(80) NOT NULL DEFAULT '',
    avatar_uri text,
    joined_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE user_profile_privacy (
    user_id uuid PRIMARY KEY REFERENCES user_profiles(user_id) ON DELETE CASCADE,
    show_jurisdiction boolean NOT NULL DEFAULT true,
    show_account_id boolean NOT NULL DEFAULT false,
    show_portfolio_volume boolean NOT NULL DEFAULT true,
    show_kyc_badge boolean NOT NULL DEFAULT true,
    show_listed_sales boolean NOT NULL DEFAULT true,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE asset_categories (
    code varchar(32) PRIMARY KEY,
    title varchar(100) NOT NULL UNIQUE
);
INSERT INTO asset_categories(code, title) VALUES
 ('bonds', 'Bonds'), ('equities', 'Equities'), ('private_equity', 'Private equity'),
 ('business_debt', 'Business debt'), ('real_estate', 'Real estate'),
 ('movable_assets', 'Movable assets'), ('precious_metals', 'Precious metals')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE assets (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    issuer_user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
    category_code varchar(32) NOT NULL REFERENCES asset_categories(code) ON DELETE RESTRICT,
    title varchar(240) NOT NULL,
    ticker varchar(16) NOT NULL,
    collateral_summary text NOT NULL,
    spv_structure varchar(240) NOT NULL,
    jurisdiction varchar(160) NOT NULL,
    custodian varchar(240) NOT NULL,
    token_price numeric(20, 6) NOT NULL CHECK (token_price > 0),
    total_supply numeric(30, 0) NOT NULL CHECK (total_supply > 0),
    target_amount numeric(24, 2) NOT NULL CHECK (target_amount > 0),
    term_label varchar(120) NOT NULL,
    liquidity_label varchar(240) NOT NULL,
    status varchar(24) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_review', 'active', 'paused', 'closed', 'rejected')),
    mint_address varchar(44) UNIQUE,
    metadata_uri text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    published_at timestamptz,
    UNIQUE (issuer_user_id, ticker)
);
CREATE INDEX idx_assets_catalog ON assets(category_code, status, created_at DESC);
CREATE INDEX idx_assets_issuer ON assets(issuer_user_id, created_at DESC);

-- Category-specific facts are kept in one-to-one subtype tables instead of
-- mixing unrelated attributes in a wide nullable asset row.
CREATE TABLE asset_bond_details (
    asset_id uuid PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE,
    coupon_rate numeric(9, 6) CHECK (coupon_rate >= 0),
    maturity_date date,
    seniority varchar(40)
);
CREATE TABLE asset_equity_details (
    asset_id uuid PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE,
    share_class varchar(80), exchange_ticker varchar(32), custody_reference varchar(160)
);
CREATE TABLE asset_private_equity_details (
    asset_id uuid PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE,
    company_name varchar(200), funding_round varchar(40), valuation numeric(24, 2) CHECK (valuation >= 0)
);
CREATE TABLE asset_business_debt_details (
    asset_id uuid PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE,
    borrower varchar(200), annual_rate numeric(9, 6) CHECK (annual_rate >= 0), maturity_date date
);
CREATE TABLE asset_real_estate_details (
    asset_id uuid PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE,
    registry_id varchar(160), property_type varchar(80), area_sqm numeric(18, 3) CHECK (area_sqm > 0)
);
CREATE TABLE asset_movable_details (
    asset_id uuid PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE,
    asset_type varchar(100), serial_registry varchar(200), insurance_reference varchar(200)
);
CREATE TABLE asset_precious_metal_details (
    asset_id uuid PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE,
    metal varchar(40), purity numeric(9, 6) CHECK (purity > 0), weight_grams numeric(20, 6) CHECK (weight_grams > 0), vault varchar(200)
);

CREATE TABLE asset_documents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    asset_id uuid NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    storage_key text NOT NULL,
    media_type varchar(120) NOT NULL,
    checksum_sha256 char(64) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (asset_id, checksum_sha256)
);

CREATE TABLE orders (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    asset_id uuid NOT NULL REFERENCES assets(id) ON DELETE RESTRICT,
    seller_user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
    quantity numeric(30, 0) NOT NULL CHECK (quantity > 0),
    remaining_quantity numeric(30, 0) NOT NULL CHECK (remaining_quantity >= 0 AND remaining_quantity <= quantity),
    unit_price numeric(20, 6) NOT NULL CHECK (unit_price > 0),
    status varchar(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'filled', 'cancelled', 'expired')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_orders_book ON orders(asset_id, status, unit_price, created_at);
CREATE INDEX idx_orders_seller ON orders(seller_user_id, status, created_at DESC);

CREATE TABLE positions (
    user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
    asset_id uuid NOT NULL REFERENCES assets(id) ON DELETE RESTRICT,
    quantity numeric(30, 0) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
    reserved_quantity numeric(30, 0) NOT NULL DEFAULT 0 CHECK (reserved_quantity >= 0 AND reserved_quantity <= quantity),
    average_cost numeric(20, 6) NOT NULL DEFAULT 0 CHECK (average_cost >= 0),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, asset_id)
);

CREATE TABLE trades (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid REFERENCES orders(id) ON DELETE SET NULL,
    asset_id uuid NOT NULL REFERENCES assets(id) ON DELETE RESTRICT,
    buyer_user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
    seller_user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
    quantity numeric(30, 0) NOT NULL CHECK (quantity > 0),
    unit_price numeric(20, 6) NOT NULL CHECK (unit_price > 0),
    status varchar(24) NOT NULL DEFAULT 'pending_chain' CHECK (status IN ('pending_chain', 'submitted', 'confirmed', 'finalized', 'failed', 'cancelled')),
    tx_signature varchar(100) UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    finalized_at timestamptz
);
CREATE INDEX idx_trades_buyer ON trades(buyer_user_id, created_at DESC);
CREATE INDEX idx_trades_seller ON trades(seller_user_id, created_at DESC);
CREATE INDEX idx_trades_asset ON trades(asset_id, created_at DESC);

CREATE TABLE kyc_cases (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
    account_type varchar(20) NOT NULL CHECK (account_type IN ('individual', 'entity')),
    status varchar(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_review', 'verified', 'rejected', 'expired')),
    provider_reference varchar(200),
    encrypted_profile bytea,
    country_code char(2),
    submitted_at timestamptz NOT NULL DEFAULT now(),
    reviewed_at timestamptz,
    UNIQUE (user_id, id)
);
CREATE INDEX idx_kyc_user_status ON kyc_cases(user_id, status, submitted_at DESC);

CREATE TABLE idempotency_records (
    user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    idempotency_key varchar(128) NOT NULL,
    request_hash char(64) NOT NULL,
    response_status smallint,
    response_body jsonb,
    state varchar(16) NOT NULL DEFAULT 'processing' CHECK (state IN ('processing', 'completed', 'failed')),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
    PRIMARY KEY (user_id, idempotency_key)
);
CREATE INDEX idx_idempotency_expiry ON idempotency_records(expires_at);

CREATE TABLE audit_log (
    id bigserial PRIMARY KEY,
    actor_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
    action varchar(80) NOT NULL,
    entity_type varchar(80) NOT NULL,
    entity_id varchar(100) NOT NULL,
    request_id varchar(100),
    details jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_entity_time ON audit_log(entity_type, entity_id, created_at DESC);

CREATE TABLE outbox_events (
    id bigserial PRIMARY KEY,
    aggregate_type varchar(80) NOT NULL,
    aggregate_id varchar(100) NOT NULL,
    event_type varchar(100) NOT NULL,
    event_key varchar(200) NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    published_at timestamptz,
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0)
);
CREATE INDEX idx_outbox_unpublished ON outbox_events(created_at) WHERE published_at IS NULL;

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS 'BEGIN NEW.updated_at = now(); RETURN NEW; END;' LANGUAGE plpgsql;
CREATE TRIGGER trg_users_updated BEFORE UPDATE ON app_users FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_assets_updated BEFORE UPDATE ON assets FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_orders_updated BEFORE UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_positions_updated BEFORE UPDATE ON positions FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_profiles_updated BEFORE UPDATE ON user_profiles FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE UNIQUE INDEX uq_token_operations_signature ON token_operations(signature) WHERE signature IS NOT NULL;
