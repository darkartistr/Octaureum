use crate::{
    api::{ApiError, AppState},
    db::Db,
};
use axum::{
    extract::State,
    http::{header, HeaderMap},
    Json,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use hmac::Hmac;
use pbkdf2::pbkdf2;
use rand::{rngs::OsRng, RngCore};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;
use uuid::Uuid;

const SESSION_COOKIE: &str = "rwa_session";
const PBKDF2_ROUNDS: u32 = 310_000;

#[derive(Deserialize)]
pub struct CredentialsRequest {
    pub email: String,
    pub password: String,
    #[serde(default)]
    pub display_name: String,
}

#[derive(Serialize)]
pub struct SessionResponse {
    pub account_id: String,
    pub email: String,
    pub expires_at: chrono::DateTime<chrono::Utc>,
}

pub async fn register(
    State(state): State<AppState>,
    Json(req): Json<CredentialsRequest>,
) -> Result<(axum::http::StatusCode, HeaderMap, Json<SessionResponse>), ApiError> {
    let email = normalize_email(&req.email)?;
    validate_password(&req.password)?;
    let display_name = if req.display_name.trim().is_empty() {
        email.split('@').next().unwrap_or("RWA User").to_string()
    } else {
        req.display_name.trim().to_string()
    };
    if display_name.len() > 120 {
        return Err(ApiError::bad_request("display_name is too long"));
    }
    let password = req.password.clone();
    let password_hash = tokio::task::spawn_blocking(move || hash_password(&password))
        .await
        .map_err(ApiError::internal)?;
    let mut tx = state.db.pool().begin().await.map_err(ApiError::db)?;
    let result = sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO app_users(email,password_hash) VALUES($1,$2) RETURNING id",
    )
    .bind(&email)
    .bind(password_hash)
    .fetch_one(&mut *tx)
    .await;
    let user_id: Uuid = match result {
        Ok(id) => id,
        Err(sqlx::Error::Database(error)) if error.code().as_deref() == Some("23505") => {
            return Err(ApiError::conflict("email is already registered"))
        }
        Err(error) => return Err(ApiError::db(error)),
    };
    let account_id = account_id(user_id);
    let handle = make_handle(&email, user_id);
    sqlx::query("INSERT INTO wallets(address,user_id,is_primary) VALUES($1,$2,true)")
        .bind(&account_id)
        .bind(user_id)
        .execute(&mut *tx)
        .await
        .map_err(ApiError::db)?;
    sqlx::query("INSERT INTO user_profiles(user_id,display_name,handle) VALUES($1,$2,$3)")
        .bind(user_id)
        .bind(&display_name)
        .bind(&handle)
        .execute(&mut *tx)
        .await
        .map_err(ApiError::db)?;
    sqlx::query("INSERT INTO user_profile_privacy(user_id) VALUES($1)")
        .bind(user_id)
        .execute(&mut *tx)
        .await
        .map_err(ApiError::db)?;
    let demo_credit = if state.config.app_env == "production" {
        "0"
    } else {
        "250000"
    };
    sqlx::query("INSERT INTO account_balances(user_id,available_cash) VALUES($1,$2::numeric)")
        .bind(user_id)
        .bind(demo_credit)
        .execute(&mut *tx)
        .await
        .map_err(ApiError::db)?;
    if state.config.app_env != "production" {
        sqlx::query("INSERT INTO cash_ledger_entries(user_id,entry_type,amount,balance_after) VALUES($1,'sandbox_credit',250000,250000)")
            .bind(user_id).execute(&mut *tx).await.map_err(ApiError::db)?;
    }
    tx.commit().await.map_err(ApiError::db)?;
    let (headers, response) = issue_session(&state, user_id, account_id, email).await?;
    Ok((axum::http::StatusCode::CREATED, headers, Json(response)))
}

pub async fn login(
    State(state): State<AppState>,
    Json(req): Json<CredentialsRequest>,
) -> Result<(HeaderMap, Json<SessionResponse>), ApiError> {
    let email = normalize_email(&req.email)?;
    if req.password.is_empty() || req.password.len() > 128 {
        return Err(ApiError::unauthorized("invalid email or password"));
    }
    let row: Option<(Uuid, Option<String>, String)> = sqlx::query_as(
        "SELECT id,email,password_hash FROM app_users WHERE lower(email)=$1 AND status='active'",
    )
    .bind(&email)
    .fetch_optional(state.db.pool())
    .await
    .map_err(ApiError::db)?;
    let Some((user_id, email, stored_hash)) = row else {
        return Err(ApiError::unauthorized("invalid email or password"));
    };
    let password = req.password;
    let matches = tokio::task::spawn_blocking(move || verify_password(&password, &stored_hash))
        .await
        .map_err(ApiError::internal)?;
    if !matches {
        return Err(ApiError::unauthorized("invalid email or password"));
    }
    let (headers, response) = issue_session(
        &state,
        user_id,
        account_id(user_id),
        email.unwrap_or_default(),
    )
    .await?;
    Ok((headers, Json(response)))
}

async fn issue_session(
    state: &AppState,
    user_id: Uuid,
    account_id: String,
    email: String,
) -> Result<(HeaderMap, SessionResponse), ApiError> {
    let raw_token = Uuid::new_v4().to_string() + &Uuid::new_v4().to_string();
    let expires_at = chrono::Utc::now() + chrono::Duration::hours(state.config.session_ttl_hours);
    sqlx::query("INSERT INTO user_sessions(token_hash,user_id,wallet_address,expires_at) VALUES($1,$2,$3,$4)")
        .bind(hash_token(&raw_token)).bind(user_id).bind(&account_id).bind(expires_at)
        .execute(state.db.pool()).await.map_err(ApiError::db)?;
    let secure = if state.config.session_cookie_secure {
        "; Secure"
    } else {
        ""
    };
    let csrf_token = Uuid::new_v4().simple().to_string();
    let max_age = state.config.session_ttl_hours * 3600;
    let mut headers = HeaderMap::new();
    headers.append(header::SET_COOKIE, format!("{SESSION_COOKIE}={raw_token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={max_age}{secure}").parse().map_err(ApiError::internal)?);
    headers.append(
        header::SET_COOKIE,
        format!("rwa_csrf={csrf_token}; Path=/; SameSite=Lax; Max-Age={max_age}{secure}")
            .parse()
            .map_err(ApiError::internal)?,
    );
    headers.insert(
        "x-csrf-token",
        csrf_token.parse().map_err(ApiError::internal)?,
    );
    Ok((
        headers,
        SessionResponse {
            account_id,
            email,
            expires_at,
        },
    ))
}

pub async fn logout(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<HeaderMap, ApiError> {
    if let Some(token) = cookie_value(&headers, SESSION_COOKIE) {
        sqlx::query(
            "UPDATE user_sessions SET revoked_at=now() WHERE token_hash=$1 AND revoked_at IS NULL",
        )
        .bind(hash_token(token))
        .execute(state.db.pool())
        .await
        .map_err(ApiError::db)?;
    }
    let secure = if state.config.session_cookie_secure {
        "; Secure"
    } else {
        ""
    };
    let mut response_headers = HeaderMap::new();
    response_headers.insert(
        header::SET_COOKIE,
        format!("{SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0{secure}")
            .parse()
            .map_err(ApiError::internal)?,
    );
    response_headers.append(
        header::SET_COOKIE,
        format!("rwa_csrf=; Path=/; SameSite=Lax; Max-Age=0{secure}")
            .parse()
            .map_err(ApiError::internal)?,
    );
    Ok(response_headers)
}

pub async fn session_user(db: &Db, headers: &HeaderMap) -> Result<(Uuid, String), ApiError> {
    let token = cookie_value(headers, SESSION_COOKIE)
        .ok_or_else(|| ApiError::unauthorized("session required"))?;
    sqlx::query_as::<_, (Uuid, String)>("SELECT s.user_id,s.wallet_address FROM user_sessions s JOIN app_users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at > now() AND u.status='active'")
        .bind(hash_token(token)).fetch_optional(db.pool()).await.map_err(ApiError::db)?
        .ok_or_else(|| ApiError::unauthorized("session expired or revoked"))
}

pub fn valid_service_key(provided: Option<&str>, expected: &str) -> bool {
    if expected.is_empty() {
        return false;
    }
    let Some(provided) = provided else {
        return false;
    };
    Sha256::digest(provided.as_bytes())
        .as_slice()
        .ct_eq(Sha256::digest(expected.as_bytes()).as_slice())
        .into()
}

fn normalize_email(email: &str) -> Result<String, ApiError> {
    let email = email.trim().to_lowercase();
    let Some((local, domain)) = email.split_once('@') else {
        return Err(ApiError::bad_request("valid email is required"));
    };
    if local.is_empty()
        || domain.len() < 3
        || !domain.contains('.')
        || email.len() > 320
        || email.chars().any(char::is_whitespace)
    {
        return Err(ApiError::bad_request("valid email is required"));
    }
    Ok(email)
}

fn validate_password(password: &str) -> Result<(), ApiError> {
    if !(10..=128).contains(&password.len()) {
        return Err(ApiError::bad_request(
            "password must contain 10 to 128 bytes",
        ));
    }
    Ok(())
}

fn hash_password(password: &str) -> String {
    let mut salt = [0_u8; 16];
    OsRng.fill_bytes(&mut salt);
    let mut output = [0_u8; 32];
    pbkdf2::<Hmac<Sha256>>(password.as_bytes(), &salt, PBKDF2_ROUNDS, &mut output);
    format!(
        "pbkdf2-sha256${}${}${}",
        PBKDF2_ROUNDS,
        URL_SAFE_NO_PAD.encode(salt),
        URL_SAFE_NO_PAD.encode(output)
    )
}

fn verify_password(password: &str, stored: &str) -> bool {
    let mut parts = stored.split('$');
    if parts.next() != Some("pbkdf2-sha256") {
        return false;
    }
    let rounds = match parts.next().and_then(|v| v.parse::<u32>().ok()) {
        Some(v) if (100_000..=1_000_000).contains(&v) => v,
        _ => return false,
    };
    let salt = match parts.next().and_then(|v| URL_SAFE_NO_PAD.decode(v).ok()) {
        Some(v) if v.len() == 16 => v,
        _ => return false,
    };
    let expected = match parts.next().and_then(|v| URL_SAFE_NO_PAD.decode(v).ok()) {
        Some(v) if v.len() == 32 => v,
        _ => return false,
    };
    if parts.next().is_some() {
        return false;
    }
    let mut actual = [0_u8; 32];
    pbkdf2::<Hmac<Sha256>>(password.as_bytes(), &salt, rounds, &mut actual);
    actual.as_slice().ct_eq(expected.as_slice()).into()
}

fn make_handle(email: &str, user_id: Uuid) -> String {
    let base = email
        .split('@')
        .next()
        .unwrap_or("user")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_')
        .take(28)
        .collect::<String>();
    format!(
        "{}_{}",
        if base.len() < 3 { "user" } else { &base },
        &user_id.simple().to_string()[..8]
    )
    .to_lowercase()
}

fn account_id(user_id: Uuid) -> String {
    format!("acct_{}", user_id.simple())
}

pub(crate) fn account_identifier(user_id: Uuid) -> String {
    account_id(user_id)
}

fn cookie_value<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers
        .get(header::COOKIE)?
        .to_str()
        .ok()?
        .split(';')
        .find_map(|part| {
            let (key, value) = part.trim().split_once('=')?;
            (key == name).then_some(value)
        })
}

fn hash_token(token: &str) -> String {
    format!("{:x}", Sha256::digest(token.as_bytes()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn email_is_trimmed_and_case_folded() {
        assert_eq!(
            normalize_email("  Alice.Example@Example.COM ").unwrap(),
            "alice.example@example.com"
        );
    }

    #[test]
    fn email_rejects_missing_or_malformed_parts() {
        for email in [
            "",
            "alice",
            "@example.com",
            "alice@localhost",
            "alice @example.com",
        ] {
            assert!(normalize_email(email).is_err(), "accepted {email:?}");
        }
        assert!(normalize_email(&format!("{}@example.com", "a".repeat(320))).is_err());
    }

    #[test]
    fn password_length_is_validated() {
        assert!(validate_password("123456789").is_err());
        assert!(validate_password("1234567890").is_ok());
        assert!(validate_password(&"x".repeat(128)).is_ok());
        assert!(validate_password(&"x".repeat(129)).is_err());
    }

    #[test]
    fn password_hash_uses_unique_salts_and_verifies_only_matching_password() {
        let first = hash_password("correct horse battery staple");
        let second = hash_password("correct horse battery staple");
        assert_ne!(first, second, "hashing must generate a fresh salt");
        assert!(verify_password("correct horse battery staple", &first));
        assert!(!verify_password("wrong password", &first));
    }

    #[test]
    fn malformed_password_hashes_fail_closed() {
        for stored in [
            "",
            "pbkdf2-sha256$0$bad$bad",
            "pbkdf2-sha256$310000$AA$AA",
            "scrypt$1$x$y",
        ] {
            assert!(!verify_password("any password", stored));
        }
    }

    #[test]
    fn service_key_comparison_rejects_missing_and_wrong_values() {
        assert!(!valid_service_key(None, "a sufficiently long key"));
        assert!(!valid_service_key(Some("wrong"), "a sufficiently long key"));
        assert!(!valid_service_key(Some("anything"), ""));
        assert!(valid_service_key(
            Some("a sufficiently long key"),
            "a sufficiently long key"
        ));
    }

    #[test]
    fn account_id_and_handle_are_stable_and_safe() {
        let id = Uuid::parse_str("123e4567-e89b-12d3-a456-426614174000").unwrap();
        assert_eq!(account_id(id), "acct_123e4567e89b12d3a456426614174000");
        let handle = make_handle("A!B@example.com", id);
        assert_eq!(handle, "user_123e4567");
        assert!(handle
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_'));
    }

    #[test]
    fn cookie_parser_selects_named_cookie_only() {
        let mut headers = HeaderMap::new();
        headers.insert(
            header::COOKIE,
            "other=1; rwa_session=secret-token; rwa_csrf=csrf"
                .parse()
                .unwrap(),
        );
        assert_eq!(cookie_value(&headers, SESSION_COOKIE), Some("secret-token"));
        assert_eq!(cookie_value(&headers, "missing"), None);
    }

    #[test]
    fn session_token_hash_is_deterministic_and_not_plaintext() {
        let hashed = hash_token("session-secret");
        assert_eq!(hashed, hash_token("session-secret"));
        assert_ne!(hashed, "session-secret");
        assert_eq!(hashed.len(), 64);
    }

    #[test]
    fn email_accepts_plus_addressing() {
        assert_eq!(
            normalize_email("a+tag@example.com").unwrap(),
            "a+tag@example.com"
        );
    }

    #[test]
    fn email_accepts_the_maximum_supported_length() {
        let email = format!("{}@example.com", "a".repeat(308));
        assert_eq!(email.len(), 320);
        assert!(normalize_email(&email).is_ok());
    }

    #[test]
    fn email_rejects_values_longer_than_the_limit() {
        let email = format!("{}@example.com", "a".repeat(309));
        assert!(normalize_email(&email).is_err());
    }

    #[test]
    fn email_rejects_an_empty_value() {
        assert!(normalize_email("").is_err());
    }

    #[test]
    fn email_rejects_an_empty_local_part() {
        assert!(normalize_email("@example.com").is_err());
    }

    #[test]
    fn email_rejects_a_domain_without_a_dot() {
        assert!(normalize_email("alice@localhost").is_err());
    }

    #[test]
    fn email_rejects_embedded_whitespace() {
        assert!(normalize_email("alice @example.com").is_err());
    }

    #[test]
    fn password_accepts_the_minimum_length() {
        assert!(validate_password(&"x".repeat(10)).is_ok());
    }

    #[test]
    fn password_accepts_the_maximum_length() {
        assert!(validate_password(&"x".repeat(128)).is_ok());
    }

    #[test]
    fn password_rejects_one_byte_below_minimum() {
        assert!(validate_password(&"x".repeat(9)).is_err());
    }

    #[test]
    fn password_rejects_one_byte_above_maximum() {
        assert!(validate_password(&"x".repeat(129)).is_err());
    }

    #[test]
    fn service_key_rejects_a_wrong_value_of_equal_length() {
        assert!(!valid_service_key(Some("abcd1234"), "wxyz5678"));
    }

    #[test]
    fn account_id_has_a_stable_prefixed_uuid_format() {
        let id = Uuid::parse_str("123e4567-e89b-12d3-a456-426614174000").unwrap();
        assert_eq!(account_id(id), "acct_123e4567e89b12d3a456426614174000");
    }

    #[test]
    fn handle_falls_back_when_sanitization_leaves_too_few_characters() {
        let id = Uuid::parse_str("123e4567-e89b-12d3-a456-426614174000").unwrap();
        assert_eq!(make_handle("A!B@example.com", id), "user_123e4567");
    }

    #[test]
    fn cookie_parser_preserves_equals_inside_cookie_values() {
        let mut headers = HeaderMap::new();
        headers.insert(header::COOKIE, "rwa_session=part1=part2".parse().unwrap());
        assert_eq!(cookie_value(&headers, SESSION_COOKIE), Some("part1=part2"));
    }
}
