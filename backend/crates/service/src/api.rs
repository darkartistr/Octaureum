use crate::config::Config;
use crate::{db::Db, kafka::KafkaProducer, metrics::Metrics, solana::SolanaTokenClient};
use axum::{
    body::{to_bytes, Body},
    extract::State,
    http::{header, HeaderValue, Method, Request, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use sha2::Digest;
use solana_sdk::pubkey::Pubkey;
use std::{str::FromStr, time::Instant};
use tower_http::cors::CorsLayer;
use uuid::Uuid;

#[derive(Clone)]
pub struct AppState {
    pub db: Db,
    pub kafka: KafkaProducer,
    pub sol: SolanaTokenClient,
    pub metrics: Metrics,
    pub config: Config,
}

pub fn router(state: AppState, _metrics: Metrics) -> Router {
    let http_metrics = state.metrics.clone();
    let app_origin = state.config.app_origin.clone();
    let cors_origin = HeaderValue::from_str(&state.config.app_origin)
        .unwrap_or_else(|_| HeaderValue::from_static("http://localhost:3000"));
    Router::new()
        .route("/healthz", get(healthz))
        .route("/readyz", get(readyz))
        .route("/metrics", get(metrics_handler))
        .route("/v1/auth/register", post(crate::auth::register))
        .route("/v1/auth/login", post(crate::auth::login))
        .route("/v1/auth/logout", post(crate::auth::logout))
        .route("/v1/me", get(crate::platform::me))
        .route("/v1/me/profile", get(crate::platform::get_profile).put(crate::platform::update_profile))
        .route("/v1/profiles", get(crate::platform::list_profiles))
        .route("/v1/stats", get(crate::platform::market_stats))
        .route("/v1/me/portfolio", get(crate::platform::portfolio))
        .route("/v1/me/cash", get(crate::platform::cash_balance))
        .route("/v1/me/deposit", post(crate::platform::sandbox_deposit))
        .route("/v1/purchases", post(crate::platform::primary_purchase))
        .route("/v1/me/history", get(crate::platform::history))
        .route("/v1/events", get(crate::platform::events))
        .route("/v1/me/kyc", post(crate::platform::submit_kyc))
        .route("/v1/assets", get(crate::platform::list_assets).post(crate::platform::create_asset))
        .route("/v1/assets/:id", get(crate::platform::get_asset))
        .route("/v1/orders", get(crate::platform::list_orders).post(crate::platform::create_order))
        .route("/v1/orders/:id", axum::routing::delete(crate::platform::cancel_order))
        .route("/v1/orders/:id/buy", post(crate::platform::buy_order))
        .route("/v1/me/orders", get(crate::platform::my_orders))
        .merge(Router::new()
            .route("/v1/admin/kyc/:id/review", post(crate::platform::review_kyc))
            .route("/v1/admin/assets/:id/review", post(crate::platform::review_asset))
            .route_layer(middleware::from_fn_with_state(state.config.admin_api_key.clone(), require_admin_key)))
        .merge(Router::new()
            .route("/v1/mints", post(create_mint))
            .route("/v1/mint_to", post(mint_to))
            .route("/v1/transfer", post(transfer))
            .route("/v1/burn", post(burn))
            .route("/v1/freeze", post(freeze_token))
            .route("/v1/thaw", post(thaw_token))
            .route_layer(middleware::from_fn_with_state(state.config.service_api_key.clone(), require_service_key)))
        .layer(CorsLayer::new()
            .allow_origin(cors_origin)
            .allow_headers([header::CONTENT_TYPE, header::AUTHORIZATION, "x-request-id".parse().unwrap(), "idempotency-key".parse().unwrap(), "x-csrf-token".parse().unwrap()])
            .allow_methods([Method::GET, Method::POST, Method::PUT, Method::PATCH, Method::DELETE, Method::OPTIONS])
            .allow_credentials(true)
            .expose_headers(["x-request-id".parse().unwrap(), "x-csrf-token".parse().unwrap()]))
        .layer(middleware::from_fn_with_state(state.clone(), require_idempotency))
        .layer(middleware::from_fn(move |mut req: Request<Body>, next: Next| {
            let metrics = http_metrics.clone();
            let allowed_origin = app_origin.clone();
            async move {
                let request_id = req.headers().get("x-request-id").and_then(|v| v.to_str().ok())
                    .filter(|v| !v.is_empty() && v.len() <= 128 && v.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c)))
                    .map(str::to_owned).unwrap_or_else(|| Uuid::new_v4().to_string());
                if let Ok(value) = HeaderValue::from_str(&request_id) {
                    req.headers_mut().insert("x-request-id", value);
                }
                if !matches!(*req.method(), Method::GET | Method::HEAD | Method::OPTIONS)
                    && req.headers().get(header::ORIGIN).and_then(|v| v.to_str().ok()).is_some_and(|origin| origin != allowed_origin)
                {
                    let mut response = (StatusCode::FORBIDDEN, Json(serde_json::json!({"code":"origin_forbidden","message":"Origin is not allowed","details":null,"request_id":request_id}))).into_response();
                    if let Ok(value) = HeaderValue::from_str(&request_id) { response.headers_mut().insert("x-request-id", value); }
                    return response;
                }
                let unsafe_method = !matches!(*req.method(), Method::GET | Method::HEAD | Method::OPTIONS);
                let auth_bootstrap = matches!(req.uri().path(), "/v1/auth/register" | "/v1/auth/login");
                if unsafe_method && !auth_bootstrap {
                    let cookie_token = req.headers().get(header::COOKIE).and_then(|v| v.to_str().ok())
                        .and_then(|cookies| cookies.split(';').find_map(|part| {
                            let (name, value) = part.trim().split_once('=')?;
                            (name == "rwa_csrf").then_some(value)
                        }));
                    let header_token = req.headers().get("x-csrf-token").and_then(|v| v.to_str().ok());
                    if cookie_token.is_none() || cookie_token != header_token {
                        let mut response = (StatusCode::FORBIDDEN, Json(serde_json::json!({"code":"csrf_failed","message":"CSRF token is missing or invalid","details":null,"request_id":request_id}))).into_response();
                        if let Ok(value) = HeaderValue::from_str(&request_id) { response.headers_mut().insert("x-request-id", value); }
                        return response;
                    }
                }
                let start = Instant::now();
                let method = req.method().to_string();
                let path = match req.uri().path() {
                    "/healthz" | "/readyz" | "/metrics" | "/v1/mints" | "/v1/mint_to" | "/v1/transfer" | "/v1/burn" | "/v1/freeze" | "/v1/thaw"
                    | "/v1/auth/register" | "/v1/auth/login" | "/v1/auth/logout" | "/v1/me" | "/v1/me/portfolio"
                    | "/v1/me/kyc" | "/v1/me/profile" | "/v1/me/history" | "/v1/me/cash" | "/v1/me/deposit" | "/v1/purchases" | "/v1/assets" | "/v1/events" | "/v1/orders" | "/v1/me/orders" => req.uri().path().to_owned(),
                    path if path.starts_with("/v1/orders/") && path.ends_with("/buy") => "/v1/orders/:id/buy".to_owned(),
                    path if path.starts_with("/v1/orders/") => "/v1/orders/:id".to_owned(),
                    path if path.starts_with("/v1/admin/") => "/v1/admin/:resource".to_owned(),
                    path if path.starts_with("/v1/assets/") => "/v1/assets/:id".to_owned(),
                    _ => "/unmatched".to_owned(),
                };
                let res = next.run(req).await;
                let status = res.status().as_u16().to_string();
                metrics
                    .http_requests
                    .with_label_values(&[&method, &path, &status])
                    .inc();
                metrics.http_request_seconds.with_label_values(&[&method, &path]).observe(start.elapsed().as_secs_f64());
                tracing::debug!(
                    %method,
                    %path,
                    %status,
                    elapsed_ms = start.elapsed().as_millis(),
                    "http request"
                );
                let mut res = res;
                let response_request_id = if !res.status().is_success() {
                    let (parts, body) = res.into_parts();
                    let bytes = to_bytes(body, 1024 * 1024).await.unwrap_or_default();
                    let mut value: serde_json::Value = serde_json::from_slice(&bytes).unwrap_or_else(|_| serde_json::json!({
                        "code": "http_error", "message": "request failed", "details": null
                    }));
                    value["request_id"] = serde_json::Value::String(request_id.clone());
                    let mut normalized_parts = parts;
                    normalized_parts.headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("application/json"));
                    res = Response::from_parts(normalized_parts, Body::from(serde_json::to_vec(&value).unwrap_or_default()));
                    request_id.clone()
                } else { request_id.clone() };
                if let Ok(value) = HeaderValue::from_str(&response_request_id) { res.headers_mut().insert("x-request-id", value); }
                res
            }
        }))
        .with_state(state)
}

async fn require_idempotency(
    State(state): State<AppState>,
    req: Request<Body>,
    next: Next,
) -> Response {
    let method = req.method().clone();
    let path = req.uri().path().to_owned();
    let token_mutation = method == Method::POST
        && matches!(
            path.as_str(),
            "/v1/mints" | "/v1/mint_to" | "/v1/transfer" | "/v1/burn" | "/v1/freeze" | "/v1/thaw"
        );
    let is_critical = token_mutation
        || (method == Method::POST
            && matches!(path.as_str(), "/v1/me/kyc" | "/v1/assets" | "/v1/orders"))
        || (method == Method::POST && path.starts_with("/v1/orders/") && path.ends_with("/buy"))
        || (method == Method::POST && matches!(path.as_str(), "/v1/purchases" | "/v1/me/deposit"))
        || (method == Method::DELETE && path.starts_with("/v1/orders/"));
    if !is_critical {
        return next.run(req).await;
    }

    let Some(key) = req
        .headers()
        .get("idempotency-key")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|v| Uuid::parse_str(v).is_ok())
        .map(str::to_owned)
    else {
        return (StatusCode::BAD_REQUEST, Json(serde_json::json!({"code":"idempotency_key_required","message":"a UUID Idempotency-Key header is required","details":null}))).into_response();
    };
    let user_id = if token_mutation {
        let provided = req
            .headers()
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix("Bearer "));
        if !crate::auth::valid_service_key(provided, &state.config.service_api_key) {
            return ApiError::unauthorized("service API credential required").into_response();
        }
        Uuid::from_u128(1)
    } else {
        match crate::auth::session_user(&state.db, req.headers()).await {
            Ok((user_id, _)) => user_id,
            Err(error) => return error.into_response(),
        }
    };
    let (parts, body) = req.into_parts();
    let bytes = match to_bytes(body, 1024 * 1024).await {
        Ok(bytes) => bytes,
        Err(_) => return (StatusCode::PAYLOAD_TOO_LARGE, Json(serde_json::json!({"code":"payload_too_large","message":"request body exceeds 1 MiB","details":null}))).into_response(),
    };
    let request_hash = format!("{:x}", sha2::Sha256::digest(&bytes));
    let created = sqlx::query("INSERT INTO idempotency_records(user_id,idempotency_key,request_hash,state,expires_at) VALUES($1,$2,$3,'processing',now()+interval '10 minutes') ON CONFLICT(user_id,idempotency_key) DO UPDATE SET request_hash=EXCLUDED.request_hash,state='processing',response_status=NULL,response_body=NULL,created_at=now(),expires_at=EXCLUDED.expires_at WHERE idempotency_records.expires_at<=now()")
        .bind(user_id).bind(&key).bind(&request_hash).execute(state.db.pool()).await;
    let created = match created {
        Ok(result) => result.rows_affected() == 1,
        Err(_) => return ApiError::db("idempotency store unavailable").into_response(),
    };
    if !created {
        let existing = sqlx::query_as::<_, (String, String, Option<i16>, Option<serde_json::Value>)>("SELECT request_hash,state,response_status,response_body FROM idempotency_records WHERE user_id=$1 AND idempotency_key=$2 AND expires_at>now()")
            .bind(user_id).bind(&key).fetch_optional(state.db.pool()).await;
        let Ok(Some((existing_hash, state_value, response_status, response_body))) = existing
        else {
            return ApiError::conflict("idempotency key expired; generate a new key")
                .into_response();
        };
        if existing_hash != request_hash {
            return ApiError::conflict("Idempotency-Key was already used with a different request")
                .into_response();
        }
        if state_value != "completed" || response_status.is_none() {
            return ApiError::conflict("a request with this Idempotency-Key is still processing")
                .into_response();
        }
        let status =
            StatusCode::from_u16(response_status.unwrap_or(200) as u16).unwrap_or(StatusCode::OK);
        let body = response_body.unwrap_or(serde_json::Value::Null);
        let mut response = (status, Json(body)).into_response();
        if status == StatusCode::NO_CONTENT {
            *response.body_mut() = Body::empty();
            response.headers_mut().remove(header::CONTENT_LENGTH);
        }
        return response;
    }

    let request = Request::from_parts(parts, Body::from(bytes));
    let response = next.run(request).await;
    let status = response.status();
    let (mut response_parts, response_body) = response.into_parts();
    let bytes = to_bytes(response_body, 1024 * 1024)
        .await
        .unwrap_or_default();
    let body_value =
        serde_json::from_slice::<serde_json::Value>(&bytes).unwrap_or(serde_json::Value::Null);
    let result_state = "completed";
    let _ = sqlx::query("UPDATE idempotency_records SET state=$3,response_status=$4,response_body=$5,expires_at=now()+interval '24 hours' WHERE user_id=$1 AND idempotency_key=$2")
        .bind(user_id).bind(&key).bind(result_state).bind(i16::try_from(status.as_u16()).unwrap_or(500)).bind(&body_value).execute(state.db.pool()).await;
    response_parts.headers.remove(header::CONTENT_LENGTH);
    Response::from_parts(response_parts, Body::from(bytes))
}

async fn require_service_key(
    axum::extract::State(expected): axum::extract::State<String>,
    req: Request<Body>,
    next: Next,
) -> Response {
    let provided = req
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "));
    if crate::auth::valid_service_key(provided, &expected) {
        next.run(req).await
    } else {
        (StatusCode::UNAUTHORIZED, Json(serde_json::json!({"code":"unauthorized","message":"service API credential required","details":null,"request_id":Uuid::new_v4()}))).into_response()
    }
}

async fn require_admin_key(
    axum::extract::State(expected): axum::extract::State<String>,
    req: Request<Body>,
    next: Next,
) -> Response {
    let provided = req
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "));
    if crate::auth::valid_service_key(provided, &expected) {
        next.run(req).await
    } else {
        (StatusCode::UNAUTHORIZED, Json(serde_json::json!({"code":"unauthorized","message":"administrator credential required","details":null,"request_id":Uuid::new_v4()}))).into_response()
    }
}

async fn healthz() -> &'static str {
    "ok"
}

async fn readyz(State(state): State<AppState>) -> Result<&'static str, ApiError> {
    sqlx::query("SELECT 1")
        .execute(state.db.pool())
        .await
        .map_err(ApiError::db)?;
    Ok("ready")
}

async fn metrics_handler(State(state): State<AppState>) -> impl IntoResponse {
    (StatusCode::OK, state.metrics.gather())
}

#[derive(Deserialize)]
pub struct CreateMintRequest {
    pub decimals: u8,
}

#[derive(Serialize)]
pub struct CreateMintResponse {
    pub mint: String,
    pub signature: String,
}

pub async fn create_mint(
    State(state): State<AppState>,
    Json(req): Json<CreateMintRequest>,
) -> Result<Json<CreateMintResponse>, ApiError> {
    if req.decimals > 9 {
        return Err(ApiError::bad_request(
            "decimals must be between 0 and 9 for SPL Token",
        ));
    }
    let started = Instant::now();
    let (mint, sig) = state
        .sol
        .create_mint(req.decimals)
        .await
        .map_err(ApiError::solana)?;

    sqlx::query("insert into token_mints (mint, decimals) values ($1, $2) on conflict do nothing")
        .bind(mint.to_string())
        .bind(i32::from(req.decimals))
        .execute(state.db.pool())
        .await
        .map_err(ApiError::db)?;

    let event = serde_json::json!({"type":"CREATE_MINT","mint":mint.to_string(),"signature":sig.to_string(),"decimals":req.decimals,"ts":chrono::Utc::now().to_rfc3339()});
    record_op(
        &state,
        "CREATE_MINT",
        mint.to_string(),
        "0".to_string(),
        None,
        None,
        Some(sig.to_string()),
        "SUCCESS",
        None,
        event,
    )
    .await
    .map_err(ApiError::db)?;

    state
        .metrics
        .token_ops
        .with_label_values(&["create_mint", "success"])
        .inc();
    state
        .metrics
        .solana_rpc_seconds
        .with_label_values(&["create_mint"])
        .observe(started.elapsed().as_secs_f64());

    Ok(Json(CreateMintResponse {
        mint: mint.to_string(),
        signature: sig.to_string(),
    }))
}

#[derive(Deserialize)]
pub struct MintToRequest {
    pub mint: String,
    pub recipient_owner: String,
    pub amount: u64,
}

#[derive(Serialize)]
pub struct MintToResponse {
    pub signature: String,
    pub recipient_ata: String,
}

pub async fn mint_to(
    State(state): State<AppState>,
    Json(req): Json<MintToRequest>,
) -> Result<Json<MintToResponse>, ApiError> {
    if req.amount == 0 {
        return Err(ApiError::bad_request("amount must be greater than zero"));
    }
    let started = Instant::now();
    let mint = Pubkey::from_str(&req.mint).map_err(ApiError::bad_request)?;
    let recipient = Pubkey::from_str(&req.recipient_owner).map_err(ApiError::bad_request)?;
    ensure_registered_mint(&state, mint).await?;

    let (ata, sig) = state
        .sol
        .mint_to(mint, recipient, req.amount)
        .await
        .map_err(ApiError::solana)?;

    let event = serde_json::json!({
        "type": "MINT_TO", "mint": req.mint, "recipient_owner": req.recipient_owner,
        "recipient_ata": ata.to_string(), "amount": req.amount.to_string(),
        "signature": sig.to_string(), "ts": chrono::Utc::now().to_rfc3339(),
    });
    record_op(
        &state,
        "MINT_TO",
        req.mint.clone(),
        req.amount.to_string(),
        None,
        Some(req.recipient_owner.clone()),
        Some(sig.to_string()),
        "SUCCESS",
        None,
        event,
    )
    .await
    .map_err(ApiError::db)?;

    state
        .metrics
        .token_ops
        .with_label_values(&["mint_to", "success"])
        .inc();
    state
        .metrics
        .solana_rpc_seconds
        .with_label_values(&["mint_to"])
        .observe(started.elapsed().as_secs_f64());

    Ok(Json(MintToResponse {
        signature: sig.to_string(),
        recipient_ata: ata.to_string(),
    }))
}

#[derive(Deserialize)]
pub struct TransferRequest {
    pub mint: String,
    pub sender_owner: String,
    pub recipient_owner: String,
    pub amount: u64,
}

#[derive(Serialize)]
pub struct TransferResponse {
    pub signature: String,
    pub sender_ata: String,
    pub recipient_ata: String,
}

pub async fn transfer(
    State(state): State<AppState>,
    Json(req): Json<TransferRequest>,
) -> Result<Json<TransferResponse>, ApiError> {
    if req.amount == 0 {
        return Err(ApiError::bad_request("amount must be greater than zero"));
    }
    let started = Instant::now();
    let mint = Pubkey::from_str(&req.mint).map_err(ApiError::bad_request)?;
    let sender = Pubkey::from_str(&req.sender_owner).map_err(ApiError::bad_request)?;
    let recipient = Pubkey::from_str(&req.recipient_owner).map_err(ApiError::bad_request)?;
    ensure_registered_mint(&state, mint).await?;
    if sender != state.sol.authority_pubkey() {
        return Err(ApiError::forbidden("this custodial transfer endpoint can only transfer from the configured authority wallet"));
    }

    let ((sender_ata, recipient_ata), sig) = state
        .sol
        .transfer(mint, sender, recipient, req.amount)
        .await
        .map_err(ApiError::solana)?;

    let event = serde_json::json!({
        "type": "TRANSFER", "mint": req.mint, "sender_owner": req.sender_owner,
        "recipient_owner": req.recipient_owner, "sender_ata": sender_ata.to_string(),
        "recipient_ata": recipient_ata.to_string(), "amount": req.amount.to_string(),
        "signature": sig.to_string(), "ts": chrono::Utc::now().to_rfc3339(),
    });
    record_op(
        &state,
        "TRANSFER",
        req.mint.clone(),
        req.amount.to_string(),
        Some(req.sender_owner.clone()),
        Some(req.recipient_owner.clone()),
        Some(sig.to_string()),
        "SUCCESS",
        None,
        event,
    )
    .await
    .map_err(ApiError::db)?;

    state
        .metrics
        .token_ops
        .with_label_values(&["transfer", "success"])
        .inc();
    state
        .metrics
        .solana_rpc_seconds
        .with_label_values(&["transfer"])
        .observe(started.elapsed().as_secs_f64());

    Ok(Json(TransferResponse {
        signature: sig.to_string(),
        sender_ata: sender_ata.to_string(),
        recipient_ata: recipient_ata.to_string(),
    }))
}

#[derive(Deserialize)]
pub struct BurnRequest {
    pub mint: String,
    pub owner: String,
    pub amount: u64,
}

#[derive(Serialize)]
pub struct BurnResponse {
    pub signature: String,
    pub owner_ata: String,
}

#[derive(Deserialize)]
pub struct FreezeRequest {
    pub mint: String,
    pub owner: String,
}

#[derive(Serialize)]
pub struct FreezeResponse {
    pub signature: String,
    pub token_account: String,
}

pub async fn freeze_token(
    State(state): State<AppState>,
    Json(req): Json<FreezeRequest>,
) -> Result<Json<FreezeResponse>, ApiError> {
    change_freeze_state(state, req, true).await
}

pub async fn thaw_token(
    State(state): State<AppState>,
    Json(req): Json<FreezeRequest>,
) -> Result<Json<FreezeResponse>, ApiError> {
    change_freeze_state(state, req, false).await
}

async fn change_freeze_state(
    state: AppState,
    req: FreezeRequest,
    frozen: bool,
) -> Result<Json<FreezeResponse>, ApiError> {
    let mint = Pubkey::from_str(&req.mint).map_err(ApiError::bad_request)?;
    let owner = Pubkey::from_str(&req.owner).map_err(ApiError::bad_request)?;
    ensure_registered_mint(&state, mint).await?;
    let (ata, signature) = state
        .sol
        .set_frozen(mint, owner, frozen)
        .await
        .map_err(ApiError::solana)?;
    let event_type = if frozen {
        "TOKEN_ACCOUNT_FROZEN"
    } else {
        "TOKEN_ACCOUNT_THAWED"
    };
    let event = serde_json::json!({"type":event_type,"mint":mint.to_string(),"owner":owner.to_string(),"token_account":ata.to_string(),"signature":signature.to_string(),"ts":chrono::Utc::now().to_rfc3339()});
    record_op(
        &state,
        event_type,
        mint.to_string(),
        "0".to_string(),
        None,
        Some(owner.to_string()),
        Some(signature.to_string()),
        "SUCCESS",
        None,
        event,
    )
    .await
    .map_err(ApiError::db)?;
    state
        .metrics
        .token_ops
        .with_label_values(&[event_type, "success"])
        .inc();
    Ok(Json(FreezeResponse {
        signature: signature.to_string(),
        token_account: ata.to_string(),
    }))
}

pub async fn burn(
    State(state): State<AppState>,
    Json(req): Json<BurnRequest>,
) -> Result<Json<BurnResponse>, ApiError> {
    if req.amount == 0 {
        return Err(ApiError::bad_request("amount must be greater than zero"));
    }
    let started = Instant::now();
    let mint = Pubkey::from_str(&req.mint).map_err(ApiError::bad_request)?;
    let owner = Pubkey::from_str(&req.owner).map_err(ApiError::bad_request)?;
    ensure_registered_mint(&state, mint).await?;
    if owner != state.sol.authority_pubkey() {
        return Err(ApiError::forbidden(
            "this custodial burn endpoint can only burn from the configured authority wallet",
        ));
    }

    let (ata, sig) = state
        .sol
        .burn(mint, owner, req.amount)
        .await
        .map_err(ApiError::solana)?;

    let event = serde_json::json!({
        "type": "BURN", "mint": req.mint, "owner": req.owner,
        "owner_ata": ata.to_string(), "amount": req.amount.to_string(),
        "signature": sig.to_string(), "ts": chrono::Utc::now().to_rfc3339(),
    });
    record_op(
        &state,
        "BURN",
        req.mint.clone(),
        req.amount.to_string(),
        Some(req.owner.clone()),
        None,
        Some(sig.to_string()),
        "SUCCESS",
        None,
        event,
    )
    .await
    .map_err(ApiError::db)?;

    state
        .metrics
        .token_ops
        .with_label_values(&["burn", "success"])
        .inc();
    state
        .metrics
        .solana_rpc_seconds
        .with_label_values(&["burn"])
        .observe(started.elapsed().as_secs_f64());

    Ok(Json(BurnResponse {
        signature: sig.to_string(),
        owner_ata: ata.to_string(),
    }))
}

pub(crate) async fn record_op(
    state: &AppState,
    op_type: &str,
    mint: String,
    amount: String,
    sender: Option<String>,
    recipient: Option<String>,
    signature: Option<String>,
    status: &str,
    error: Option<String>,
    event: serde_json::Value,
) -> anyhow::Result<()> {
    let event_key = signature.as_deref().unwrap_or("unknown").to_owned();
    let mut tx = state.db.pool().begin().await?;
    sqlx::query(
        "insert into token_operations (op_type, mint, amount, sender, recipient, signature, status, error)
         values ($1,$2,$3,$4,$5,$6,$7,$8)",
    )
    .bind(op_type)
    .bind(mint)
    .bind(amount)
    .bind(sender)
    .bind(recipient)
    .bind(&signature)
    .bind(status)
    .bind(error)
    .execute(&mut *tx).await?;
    sqlx::query("INSERT INTO outbox_events(aggregate_type,aggregate_id,event_type,event_key,payload) VALUES('token', $1, $2, $3, $4)")
        .bind(&mint).bind(op_type).bind(event_key).bind(event)
        .execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(())
}

pub(crate) async fn ensure_registered_mint(state: &AppState, mint: Pubkey) -> Result<(), ApiError> {
    let registered: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM token_mints WHERE mint=$1)")
            .bind(mint.to_string())
            .fetch_one(state.db.pool())
            .await
            .map_err(ApiError::db)?;
    if registered {
        Ok(())
    } else {
        Err(ApiError::not_found(
            "mint is not registered by this service",
        ))
    }
}

#[derive(thiserror::Error, Debug)]
pub enum ApiError {
    #[error("bad request: {0}")]
    BadRequest(String),
    #[error("solana error: {0}")]
    Solana(String),
    #[error("db error: {0}")]
    Db(String),
    #[allow(dead_code)]
    #[error("internal error")]
    Internal,
    #[error("unauthorized: {0}")]
    Unauthorized(String),
    #[error("forbidden: {0}")]
    Forbidden(String),
    #[error("not found: {0}")]
    NotFound(String),
    #[error("conflict: {0}")]
    Conflict(String),
}

impl ApiError {
    pub(crate) fn bad_request(e: impl ToString) -> Self {
        Self::BadRequest(e.to_string())
    }
    pub(crate) fn solana(e: impl ToString) -> Self {
        Self::Solana(e.to_string())
    }
    pub(crate) fn db(e: impl ToString) -> Self {
        Self::Db(e.to_string())
    }
    pub(crate) fn unauthorized(e: impl ToString) -> Self {
        Self::Unauthorized(e.to_string())
    }
    pub(crate) fn forbidden(e: impl ToString) -> Self {
        Self::Forbidden(e.to_string())
    }
    pub(crate) fn not_found(e: impl ToString) -> Self {
        Self::NotFound(e.to_string())
    }
    pub(crate) fn conflict(e: impl ToString) -> Self {
        Self::Conflict(e.to_string())
    }
    pub(crate) fn internal(e: impl ToString) -> Self {
        let _ = e;
        Self::Internal
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, code, msg) = match &self {
            ApiError::BadRequest(m) => (StatusCode::BAD_REQUEST, "bad_request", m.clone()),
            ApiError::Solana(m) => (StatusCode::BAD_GATEWAY, "solana_error", m.clone()),
            ApiError::Db(m) => (
                StatusCode::SERVICE_UNAVAILABLE,
                "database_unavailable",
                "database operation failed".to_string(),
            ),
            ApiError::Internal => (
                StatusCode::INTERNAL_SERVER_ERROR,
                "internal_error",
                "internal server error".to_string(),
            ),
            ApiError::Unauthorized(m) => (StatusCode::UNAUTHORIZED, "unauthorized", m.clone()),
            ApiError::Forbidden(m) => (StatusCode::FORBIDDEN, "forbidden", m.clone()),
            ApiError::NotFound(m) => (StatusCode::NOT_FOUND, "not_found", m.clone()),
            ApiError::Conflict(m) => (StatusCode::CONFLICT, "conflict", m.clone()),
        };
        (status, Json(serde_json::json!({ "code": code, "message": msg, "details": null, "request_id": Uuid::new_v4() }))).into_response()
    }
}
