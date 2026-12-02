-- Wallet-free account auth and internal ledger schema.
ALTER TABLE app_users ADD COLUMN email varchar(320);
ALTER TABLE app_users ADD COLUMN password_hash varchar(160);
CREATE UNIQUE INDEX uq_app_users_email ON app_users(lower(email)) WHERE email IS NOT NULL;

CREATE TABLE account_balances (
    user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE RESTRICT,
    available_cash numeric(24,2) NOT NULL DEFAULT 0 CHECK (available_cash >= 0),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_account_balances_updated BEFORE UPDATE ON account_balances FOR EACH ROW EXECUTE FUNCTION set_updated_at();
INSERT INTO account_balances(user_id,available_cash) VALUES('00000000-0000-0000-0000-000000000001',0) ON CONFLICT(user_id) DO NOTHING;

CREATE TABLE cash_ledger_entries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
    trade_id uuid REFERENCES trades(id) ON DELETE RESTRICT,
    entry_type varchar(24) NOT NULL CHECK (entry_type IN ('sandbox_credit','primary_purchase','secondary_buy','secondary_sale')),
    amount numeric(24,2) NOT NULL CHECK (amount <> 0),
    balance_after numeric(24,2) NOT NULL CHECK (balance_after >= 0),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_cash_ledger_user_time ON cash_ledger_entries(user_id, created_at DESC);
CREATE INDEX idx_trades_status_time ON trades(status, created_at DESC);
