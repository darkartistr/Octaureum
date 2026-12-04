use crate::{
    api::{ApiError, AppState},
    auth,
};
use axum::{
    extract::{Path, Query, State},
    http::HeaderMap,
    response::sse::{Event as SseEvent, KeepAlive, Sse},
    Json,
};
use futures::{
    stream::{self, Stream},
    StreamExt,
};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use std::str::FromStr;
use std::{convert::Infallible, time::Duration};
use uuid::Uuid;

#[derive(Debug, Serialize, FromRow)]
pub struct Asset {
    pub id: Uuid,
    pub category: String,
    pub title: String,
    pub ticker: String,
    pub collateral_summary: String,
    pub issuer_account_id: String,
    pub issuer_id: Uuid,
    pub issuer_name: String,
    pub spv_structure: String,
    pub jurisdiction: String,
    pub custodian: String,
    pub token_price: f64,
    pub total_supply: String,
    pub raised_amount: f64,
    pub target_amount: f64,
    pub term_label: String,
    pub liquidity_label: String,
    pub status: String,
    pub mint_address: Option<String>,
    pub category_details: serde_json::Value,
    pub created_at: chrono::DateTime<chrono::Utc>,
}

#[derive(Deserialize)]
pub struct AssetQuery {
    pub category: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

const ASSET_SELECT: &str = "SELECT a.id,a.category_code AS category,a.title,a.ticker,a.collateral_summary,w.address AS issuer_account_id,COALESCE(p.user_id,a.issuer_user_id) AS issuer_id,COALESCE(p.display_name,'RWA Issuer') AS issuer_name,a.spv_structure,a.jurisdiction,a.custodian,a.token_price::float8 AS token_price,a.total_supply::text AS total_supply,COALESCE((SELECT sum(t.quantity*t.unit_price)::float8 FROM trades t WHERE t.asset_id=a.id AND t.status='finalized'),0)::float8 AS raised_amount,a.target_amount::float8 AS target_amount,a.term_label,a.liquidity_label,a.status,a.mint_address,CASE a.category_code WHEN 'bonds' THEN (SELECT jsonb_build_object('type','bonds','coupon_rate',d.coupon_rate::text,'maturity_date',d.maturity_date::text,'seniority',d.seniority) FROM asset_bond_details d WHERE d.asset_id=a.id) WHEN 'equities' THEN (SELECT jsonb_build_object('type','equities','share_class',d.share_class,'exchange_ticker',d.exchange_ticker,'custody_reference',d.custody_reference) FROM asset_equity_details d WHERE d.asset_id=a.id) WHEN 'private_equity' THEN (SELECT jsonb_build_object('type','private_equity','company_name',d.company_name,'funding_round',d.funding_round,'valuation',d.valuation::text) FROM asset_private_equity_details d WHERE d.asset_id=a.id) WHEN 'business_debt' THEN (SELECT jsonb_build_object('type','business_debt','borrower',d.borrower,'annual_rate',d.annual_rate::text,'maturity_date',d.maturity_date::text) FROM asset_business_debt_details d WHERE d.asset_id=a.id) WHEN 'real_estate' THEN (SELECT jsonb_build_object('type','real_estate','registry_id',d.registry_id,'property_type',d.property_type,'area_sqm',d.area_sqm::text) FROM asset_real_estate_details d WHERE d.asset_id=a.id) WHEN 'movable_assets' THEN (SELECT jsonb_build_object('type','movable_assets','asset_type',d.asset_type,'serial_registry',d.serial_registry,'insurance_reference',d.insurance_reference) FROM asset_movable_details d WHERE d.asset_id=a.id) WHEN 'precious_metals' THEN (SELECT jsonb_build_object('type','precious_metals','metal',d.metal,'purity',d.purity::text,'weight_grams',d.weight_grams::text,'vault',d.vault) FROM asset_precious_metal_details d WHERE d.asset_id=a.id) END AS category_details,a.created_at FROM assets a JOIN wallets w ON w.user_id=a.issuer_user_id AND w.is_primary LEFT JOIN user_profiles p ON p.user_id=a.issuer_user_id";

pub async fn list_assets(
    State(state): State<AppState>,
    Query(query): Query<AssetQuery>,
) -> Result<Json<Vec<Asset>>, ApiError> {
    let limit = query.limit.unwrap_or(50).clamp(1, 100);
    let offset = query.offset.unwrap_or(0).max(0);
    let rows = sqlx::query_as::<_, Asset>(&format!("{ASSET_SELECT} WHERE a.status='active' AND ($1::varchar IS NULL OR a.category_code=$1) ORDER BY a.created_at DESC LIMIT $2 OFFSET $3"))
        .bind(query.category).bind(limit).bind(offset).fetch_all(state.db.pool()).await.map_err(ApiError::db)?;
    Ok(Json(rows))
}

#[derive(Serialize)]
pub struct MarketplaceStats {
    pub total_tvl_usd: f64,
    pub volume_24h_usd: f64,
    pub active_assets: i64,
}

pub async fn market_stats(
    State(state): State<AppState>,
) -> Result<Json<MarketplaceStats>, ApiError> {
    let (total_tvl_usd, volume_24h_usd, active_assets): (f64, f64, i64) = sqlx::query_as(
        "SELECT COALESCE((SELECT sum(p.quantity*a.token_price)::float8 FROM positions p JOIN assets a ON a.id=p.asset_id WHERE a.status='active'),0)::float8,COALESCE((SELECT sum(t.quantity*t.unit_price)::float8 FROM trades t WHERE t.status='finalized' AND t.created_at>=now()-interval '24 hours'),0)::float8,(SELECT count(*)::bigint FROM assets WHERE status='active')",
    ).fetch_one(state.db.pool()).await.map_err(ApiError::db)?;
    Ok(Json(MarketplaceStats {
        total_tvl_usd,
        volume_24h_usd,
        active_assets,
    }))
}

pub async fn get_asset(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Asset>, ApiError> {
    let id = Uuid::parse_str(&id).map_err(ApiError::bad_request)?;
    let row = sqlx::query_as::<_, Asset>(&format!(
        "{ASSET_SELECT} WHERE a.id=$1 AND a.status='active'"
    ))
    .bind(id)
    .fetch_optional(state.db.pool())
    .await
    .map_err(ApiError::db)?
    .ok_or_else(|| ApiError::not_found("asset not found"))?;
    Ok(Json(row))
}

#[derive(Deserialize)]
pub struct CreateAssetRequest {
    pub category: String,
    pub title: String,
    pub ticker: String,
    pub collateral_summary: String,
    pub spv_structure: String,
    pub jurisdiction: String,
    pub custodian: String,
    pub token_price: String,
    pub total_supply: String,
    pub target_amount: String,
    pub term_label: String,
    pub liquidity_label: String,
    pub category_details: serde_json::Value,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
enum CategoryDetails {
    Bonds {
        coupon_rate: String,
        maturity_date: Option<String>,
        seniority: String,
    },
    Equities {
        share_class: String,
        exchange_ticker: String,
        custody_reference: String,
    },
    PrivateEquity {
        company_name: String,
        funding_round: String,
        valuation: String,
    },
    BusinessDebt {
        borrower: String,
        annual_rate: String,
        maturity_date: Option<String>,
    },
    RealEstate {
        registry_id: String,
        property_type: String,
        area_sqm: String,
    },
    MovableAssets {
        asset_type: String,
        serial_registry: String,
        insurance_reference: String,
    },
    PreciousMetals {
        metal: String,
        purity: String,
        weight_grams: String,
        vault: String,
    },
}

pub async fn create_asset(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateAssetRequest>,
) -> Result<(axum::http::StatusCode, Json<Asset>), ApiError> {
    let details = validate_asset(&req)?;
    let (user_id, _) = auth::session_user(&state.db, &headers).await?;
    require_verified_kyc(&state, user_id).await?;
    let status = if state.config.app_env == "development" {
        "active"
    } else {
        "pending_review"
    };
    let mut tx = state.db.pool().begin().await.map_err(ApiError::db)?;
    let asset_id = sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO assets(issuer_user_id,category_code,title,ticker,collateral_summary,spv_structure,jurisdiction,custodian,token_price,total_supply,target_amount,term_label,liquidity_label,status,published_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::numeric,$10::numeric,$11::numeric,$12,$13,$14,CASE WHEN $14='active' THEN now() ELSE NULL END) RETURNING id"
    ).bind(user_id).bind(req.category).bind(req.title.trim()).bind(req.ticker.trim().to_uppercase())
        .bind(req.collateral_summary.trim()).bind(req.spv_structure.trim()).bind(req.jurisdiction.trim()).bind(req.custodian.trim())
        .bind(req.token_price).bind(req.total_supply).bind(req.target_amount).bind(req.term_label.trim()).bind(req.liquidity_label.trim()).bind(status)
        .fetch_one(&mut *tx).await.map_err(ApiError::db)?;
    match details {
        CategoryDetails::Bonds {
            coupon_rate,
            maturity_date,
            seniority,
        } => {
            sqlx::query("INSERT INTO asset_bond_details(asset_id,coupon_rate,maturity_date,seniority) VALUES($1,$2::numeric,$3::date,$4)")
                .bind(asset_id).bind(coupon_rate).bind(maturity_date).bind(seniority).execute(&mut *tx).await.map_err(ApiError::db)?;
        }
        CategoryDetails::Equities {
            share_class,
            exchange_ticker,
            custody_reference,
        } => {
            sqlx::query("INSERT INTO asset_equity_details(asset_id,share_class,exchange_ticker,custody_reference) VALUES($1,$2,$3,$4)")
                .bind(asset_id).bind(share_class).bind(exchange_ticker).bind(custody_reference).execute(&mut *tx).await.map_err(ApiError::db)?;
        }
        CategoryDetails::PrivateEquity {
            company_name,
            funding_round,
            valuation,
        } => {
            sqlx::query("INSERT INTO asset_private_equity_details(asset_id,company_name,funding_round,valuation) VALUES($1,$2,$3,$4::numeric)")
                .bind(asset_id).bind(company_name).bind(funding_round).bind(valuation).execute(&mut *tx).await.map_err(ApiError::db)?;
        }
        CategoryDetails::BusinessDebt {
            borrower,
            annual_rate,
            maturity_date,
        } => {
            sqlx::query("INSERT INTO asset_business_debt_details(asset_id,borrower,annual_rate,maturity_date) VALUES($1,$2,$3::numeric,$4::date)")
                .bind(asset_id).bind(borrower).bind(annual_rate).bind(maturity_date).execute(&mut *tx).await.map_err(ApiError::db)?;
        }
        CategoryDetails::RealEstate {
            registry_id,
            property_type,
            area_sqm,
        } => {
            sqlx::query("INSERT INTO asset_real_estate_details(asset_id,registry_id,property_type,area_sqm) VALUES($1,$2,$3,$4::numeric)")
                .bind(asset_id).bind(registry_id).bind(property_type).bind(area_sqm).execute(&mut *tx).await.map_err(ApiError::db)?;
        }
        CategoryDetails::MovableAssets {
            asset_type,
            serial_registry,
            insurance_reference,
        } => {
            sqlx::query("INSERT INTO asset_movable_details(asset_id,asset_type,serial_registry,insurance_reference) VALUES($1,$2,$3,$4)")
                .bind(asset_id).bind(asset_type).bind(serial_registry).bind(insurance_reference).execute(&mut *tx).await.map_err(ApiError::db)?;
        }
        CategoryDetails::PreciousMetals {
            metal,
            purity,
            weight_grams,
            vault,
        } => {
            sqlx::query("INSERT INTO asset_precious_metal_details(asset_id,metal,purity,weight_grams,vault) VALUES($1,$2,$3::numeric,$4::numeric,$5)")
                .bind(asset_id).bind(metal).bind(purity).bind(weight_grams).bind(vault).execute(&mut *tx).await.map_err(ApiError::db)?;
        }
    }
    sqlx::query("INSERT INTO audit_log(actor_user_id,action,entity_type,entity_id,details) VALUES($1,'asset.submitted','asset',$2,jsonb_build_object('status',$3,'demo_approved', $4))")
        .bind(user_id).bind(asset_id.to_string()).bind(status).bind(state.config.app_env == "development").execute(&mut *tx).await.map_err(ApiError::db)?;
    if status == "active" {
        let payload = serde_json::json!({"type":"ASSET_PUBLISHED","asset_id":asset_id,"issuer_account_id":auth::account_identifier(user_id),"status":status,"simulated":true});
        sqlx::query("INSERT INTO outbox_events(aggregate_type,aggregate_id,event_type,event_key,payload) VALUES('asset',$1,'ASSET_PUBLISHED',$2,$3)")
            .bind(asset_id.to_string()).bind(asset_id.to_string()).bind(payload).execute(&mut *tx).await.map_err(ApiError::db)?;
    }
    tx.commit().await.map_err(ApiError::db)?;
    let result = sqlx::query_as::<_, Asset>(&format!("{ASSET_SELECT} WHERE a.id=$1"))
        .bind(asset_id)
        .fetch_one(state.db.pool())
        .await
        .map_err(ApiError::db)?;
    Ok((axum::http::StatusCode::CREATED, Json(result)))
}

fn validate_asset(req: &CreateAssetRequest) -> Result<CategoryDetails, ApiError> {
    const CATEGORIES: &[&str] = &[
        "bonds",
        "equities",
        "private_equity",
        "business_debt",
        "real_estate",
        "movable_assets",
        "precious_metals",
    ];
    if !CATEGORIES.contains(&req.category.as_str()) {
        return Err(ApiError::bad_request("unsupported asset category"));
    }
    if req.title.trim().is_empty()
        || req.title.len() > 240
        || req.ticker.trim().is_empty()
        || req.ticker.len() > 16
        || req.collateral_summary.trim().is_empty()
        || req.collateral_summary.len() > 4000
        || [
            &req.spv_structure,
            &req.jurisdiction,
            &req.custodian,
            &req.term_label,
            &req.liquidity_label,
        ]
        .iter()
        .any(|v| v.trim().is_empty() || v.len() > 240)
    {
        return Err(ApiError::bad_request(
            "asset fields are missing or exceed allowed lengths",
        ));
    }
    for (name, value) in [
        ("token_price", &req.token_price),
        ("target_amount", &req.target_amount),
    ] {
        let n = value
            .parse::<f64>()
            .map_err(|_| ApiError::bad_request(format!("{name} must be a positive decimal")))?;
        if !n.is_finite() || n <= 0.0 {
            return Err(ApiError::bad_request(format!(
                "{name} must be a positive decimal"
            )));
        }
    }
    let supply = u64::from_str(&req.total_supply)
        .map_err(|_| ApiError::bad_request("total_supply must be a positive integer"))?;
    if supply == 0 {
        return Err(ApiError::bad_request("total_supply must be positive"));
    }
    let details: CategoryDetails =
        serde_json::from_value(req.category_details.clone()).map_err(ApiError::bad_request)?;
    let correct_variant = matches!(
        (&details, req.category.as_str()),
        (CategoryDetails::Bonds { .. }, "bonds")
            | (CategoryDetails::Equities { .. }, "equities")
            | (CategoryDetails::PrivateEquity { .. }, "private_equity")
            | (CategoryDetails::BusinessDebt { .. }, "business_debt")
            | (CategoryDetails::RealEstate { .. }, "real_estate")
            | (CategoryDetails::MovableAssets { .. }, "movable_assets")
            | (CategoryDetails::PreciousMetals { .. }, "precious_metals")
    );
    if !correct_variant {
        return Err(ApiError::bad_request(
            "category_details.type must match category",
        ));
    }
    match &details {
        CategoryDetails::Bonds {
            coupon_rate,
            maturity_date,
            seniority,
        } => {
            validate_bounded_decimal(coupon_rate, "coupon_rate", 0.0, 100.0)?;
            validate_date(maturity_date.as_deref())?;
            validate_detail_text(seniority, "seniority", 40)?;
        }
        CategoryDetails::Equities {
            share_class,
            exchange_ticker,
            custody_reference,
        } => {
            validate_detail_text(share_class, "share_class", 80)?;
            validate_detail_text(exchange_ticker, "exchange_ticker", 32)?;
            validate_detail_text(custody_reference, "custody_reference", 160)?;
        }
        CategoryDetails::PrivateEquity {
            company_name,
            funding_round,
            valuation,
        } => {
            validate_detail_text(company_name, "company_name", 200)?;
            validate_detail_text(funding_round, "funding_round", 40)?;
            validate_bounded_decimal(valuation, "valuation", 0.0, f64::MAX)?;
        }
        CategoryDetails::BusinessDebt {
            borrower,
            annual_rate,
            maturity_date,
        } => {
            validate_detail_text(borrower, "borrower", 200)?;
            validate_bounded_decimal(annual_rate, "annual_rate", 0.0, 100.0)?;
            validate_date(maturity_date.as_deref())?;
        }
        CategoryDetails::RealEstate {
            registry_id,
            property_type,
            area_sqm,
        } => {
            validate_detail_text(registry_id, "registry_id", 160)?;
            validate_detail_text(property_type, "property_type", 80)?;
            validate_bounded_decimal(area_sqm, "area_sqm", 0.0, f64::MAX)?;
        }
        CategoryDetails::MovableAssets {
            asset_type,
            serial_registry,
            insurance_reference,
        } => {
            validate_detail_text(asset_type, "asset_type", 100)?;
            validate_detail_text(serial_registry, "serial_registry", 200)?;
            validate_detail_text(insurance_reference, "insurance_reference", 200)?;
        }
        CategoryDetails::PreciousMetals {
            metal,
            purity,
            weight_grams,
            vault,
        } => {
            validate_detail_text(metal, "metal", 40)?;
            validate_bounded_decimal(purity, "purity", 0.0, 100.0)?;
            validate_bounded_decimal(weight_grams, "weight_grams", 0.0, f64::MAX)?;
            validate_detail_text(vault, "vault", 200)?;
        }
    }
    Ok(details)
}

fn validate_detail_text(value: &str, field: &str, max: usize) -> Result<(), ApiError> {
    if value.trim().is_empty() || value.len() > max {
        return Err(ApiError::bad_request(format!(
            "{field} is required and must not exceed {max} characters"
        )));
    }
    Ok(())
}

fn validate_bounded_decimal(
    value: &str,
    field: &str,
    min_exclusive: f64,
    max_inclusive: f64,
) -> Result<(), ApiError> {
    let parsed = value
        .parse::<f64>()
        .map_err(|_| ApiError::bad_request(format!("{field} must be a decimal number")))?;
    if !parsed.is_finite() || parsed <= min_exclusive || parsed > max_inclusive {
        return Err(ApiError::bad_request(format!(
            "{field} is outside the allowed range"
        )));
    }
    Ok(())
}

fn validate_date(value: Option<&str>) -> Result<(), ApiError> {
    if let Some(value) = value {
        chrono::NaiveDate::parse_from_str(value, "%Y-%m-%d").map_err(ApiError::bad_request)?;
    }
    Ok(())
}

#[derive(Serialize)]
pub struct MeResponse {
    pub user_id: Uuid,
    pub account_id: String,
    pub account_status: String,
    pub kyc_status: String,
    pub account_type: Option<String>,
}

pub async fn me(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<MeResponse>, ApiError> {
    let (user_id, wallet) = auth::session_user(&state.db, &headers).await?;
    let (account_status, kyc_status, account_type): (String, Option<String>, Option<String>) = sqlx::query_as(
        "SELECT u.status,k.status,k.account_type FROM app_users u LEFT JOIN LATERAL (SELECT status,account_type FROM kyc_cases WHERE user_id=u.id ORDER BY submitted_at DESC LIMIT 1) k ON true WHERE u.id=$1",
    ).bind(user_id).fetch_one(state.db.pool()).await.map_err(ApiError::db)?;
    Ok(Json(MeResponse {
        user_id,
        account_id: wallet,
        account_status,
        kyc_status: kyc_status.unwrap_or_else(|| "unverified".into()),
        account_type,
    }))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrivacySettings {
    pub show_jurisdiction: bool,
    pub show_account_id: bool,
    pub show_portfolio_volume: bool,
    pub show_kyc_badge: bool,
    pub show_listed_sales: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileResponse {
    pub id: Uuid,
    pub display_name: String,
    pub handle: String,
    pub role_title: String,
    pub bio: String,
    pub country: String,
    pub account_id: String,
    pub total_volume_usd: f64,
    pub completed_deals: i64,
    pub joined_at: chrono::DateTime<chrono::Utc>,
    pub kyc_verified: bool,
    pub kyc_account_type: Option<String>,
    pub privacy: PrivacySettings,
}

#[derive(FromRow)]
struct ProfileRow {
    user_id: Uuid,
    display_name: String,
    handle: String,
    role_title: String,
    bio: String,
    country: String,
    account_id: String,
    total_volume_usd: f64,
    completed_deals: i64,
    joined_at: chrono::DateTime<chrono::Utc>,
    kyc_verified: bool,
    kyc_account_type: Option<String>,
    show_jurisdiction: bool,
    show_account_id: bool,
    show_portfolio_volume: bool,
    show_kyc_badge: bool,
    show_listed_sales: bool,
}

const PROFILE_SELECT: &str = "SELECT p.user_id,p.display_name,p.handle,p.role_title,p.bio,p.country,w.address AS account_id,COALESCE((SELECT sum(t.quantity*t.unit_price)::float8 FROM trades t WHERE (t.buyer_user_id=p.user_id OR t.seller_user_id=p.user_id) AND t.status='finalized'),0)::float8 AS total_volume_usd,COALESCE((SELECT count(*) FROM trades t WHERE (t.buyer_user_id=p.user_id OR t.seller_user_id=p.user_id) AND t.status='finalized'),0)::bigint AS completed_deals,p.joined_at,COALESCE((SELECT k.status='verified' FROM kyc_cases k WHERE k.user_id=p.user_id ORDER BY k.submitted_at DESC LIMIT 1),false) AS kyc_verified,(SELECT k.account_type FROM kyc_cases k WHERE k.user_id=p.user_id ORDER BY k.submitted_at DESC LIMIT 1) AS kyc_account_type,v.show_jurisdiction,v.show_account_id,v.show_portfolio_volume,v.show_kyc_badge,v.show_listed_sales FROM user_profiles p JOIN wallets w ON w.user_id=p.user_id AND w.is_primary JOIN user_profile_privacy v ON v.user_id=p.user_id";

async fn ensure_profile(state: &AppState, user_id: Uuid, wallet: &str) -> Result<(), ApiError> {
    let handle = format!(
        "u_{}",
        wallet.chars().take(8).collect::<String>().to_lowercase()
    );
    sqlx::query(
        "INSERT INTO user_profiles(user_id,handle) VALUES($1,$2) ON CONFLICT(user_id) DO NOTHING",
    )
    .bind(user_id)
    .bind(handle)
    .execute(state.db.pool())
    .await
    .map_err(ApiError::db)?;
    sqlx::query(
        "INSERT INTO user_profile_privacy(user_id) VALUES($1) ON CONFLICT(user_id) DO NOTHING",
    )
    .bind(user_id)
    .execute(state.db.pool())
    .await
    .map_err(ApiError::db)?;
    Ok(())
}

async fn load_profile(state: &AppState, user_id: Uuid) -> Result<ProfileResponse, ApiError> {
    let row = sqlx::query_as::<_, ProfileRow>(&format!("{PROFILE_SELECT} WHERE p.user_id=$1"))
        .bind(user_id)
        .fetch_one(state.db.pool())
        .await
        .map_err(ApiError::db)?;
    Ok(profile_response(row, false))
}

fn profile_response(row: ProfileRow, public_view: bool) -> ProfileResponse {
    ProfileResponse {
        id: row.user_id,
        display_name: row.display_name,
        handle: format!("@{}", row.handle),
        role_title: row.role_title,
        bio: row.bio,
        country: if public_view && !row.show_jurisdiction {
            String::new()
        } else {
            row.country
        },
        account_id: if public_view && !row.show_account_id {
            String::new()
        } else {
            row.account_id
        },
        total_volume_usd: if public_view && !row.show_portfolio_volume {
            0.0
        } else {
            row.total_volume_usd
        },
        completed_deals: if public_view && !row.show_portfolio_volume {
            0
        } else {
            row.completed_deals
        },
        joined_at: row.joined_at,
        kyc_verified: row.kyc_verified && (!public_view || row.show_kyc_badge),
        kyc_account_type: if public_view && !row.show_kyc_badge {
            None
        } else {
            row.kyc_account_type
        },
        privacy: PrivacySettings {
            show_jurisdiction: row.show_jurisdiction,
            show_account_id: row.show_account_id,
            show_portfolio_volume: row.show_portfolio_volume,
            show_kyc_badge: row.show_kyc_badge,
            show_listed_sales: row.show_listed_sales,
        },
    }
}

pub async fn list_profiles(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<ProfileResponse>>, ApiError> {
    auth::session_user(&state.db, &headers).await?;
    let rows = sqlx::query_as::<_, ProfileRow>(&format!(
        "{PROFILE_SELECT} ORDER BY p.joined_at DESC LIMIT 100"
    ))
    .fetch_all(state.db.pool())
    .await
    .map_err(ApiError::db)?;
    Ok(Json(
        rows.into_iter()
            .map(|row| profile_response(row, true))
            .collect(),
    ))
}

pub async fn get_profile(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<ProfileResponse>, ApiError> {
    let (user_id, wallet) = auth::session_user(&state.db, &headers).await?;
    ensure_profile(&state, user_id, &wallet).await?;
    Ok(Json(load_profile(&state, user_id).await?))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileUpdate {
    pub display_name: String,
    pub handle: String,
    pub role_title: String,
    pub bio: String,
    pub country: String,
    pub privacy: PrivacySettingsInput,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrivacySettingsInput {
    pub show_jurisdiction: bool,
    pub show_account_id: bool,
    pub show_portfolio_volume: bool,
    pub show_kyc_badge: bool,
    pub show_listed_sales: bool,
}

pub async fn update_profile(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<ProfileUpdate>,
) -> Result<Json<ProfileResponse>, ApiError> {
    let (user_id, wallet) = auth::session_user(&state.db, &headers).await?;
    let clean_handle = req.handle.strip_prefix('@').unwrap_or(&req.handle);
    if req.display_name.trim().is_empty()
        || req.display_name.len() > 120
        || clean_handle.len() < 3
        || clean_handle.len() > 40
        || !clean_handle
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_')
        || req.bio.len() > 1200
        || req.country.len() > 80
        || req.role_title.len() > 120
    {
        return Err(ApiError::bad_request(
            "profile fields are invalid or too long",
        ));
    }
    ensure_profile(&state, user_id, &wallet).await?;
    let mut tx = state.db.pool().begin().await.map_err(ApiError::db)?;
    sqlx::query("UPDATE user_profiles SET display_name=$2,handle=$3,role_title=$4,bio=$5,country=$6 WHERE user_id=$1")
        .bind(user_id).bind(req.display_name.trim()).bind(clean_handle.to_lowercase()).bind(req.role_title.trim()).bind(req.bio.trim()).bind(req.country.trim())
        .execute(&mut *tx).await.map_err(|error| match &error {
            sqlx::Error::Database(database_error) if database_error.code().as_deref() == Some("23505") => ApiError::conflict("profile handle is already taken"),
            _ => ApiError::db(error),
        })?;
    sqlx::query("UPDATE user_profile_privacy SET show_jurisdiction=$2,show_account_id=$3,show_portfolio_volume=$4,show_kyc_badge=$5,show_listed_sales=$6 WHERE user_id=$1")
        .bind(user_id).bind(req.privacy.show_jurisdiction).bind(req.privacy.show_account_id).bind(req.privacy.show_portfolio_volume).bind(req.privacy.show_kyc_badge).bind(req.privacy.show_listed_sales)
        .execute(&mut *tx).await.map_err(ApiError::db)?;
    tx.commit().await.map_err(ApiError::db)?;
    Ok(Json(load_profile(&state, user_id).await?))
}

#[derive(Serialize, FromRow)]
pub struct Position {
    pub asset_id: Uuid,
    pub title: String,
    pub ticker: String,
    pub category: String,
    pub quantity: String,
    pub reserved_quantity: String,
    pub average_cost: f64,
}

pub async fn portfolio(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<Position>>, ApiError> {
    let (user_id, _) = auth::session_user(&state.db, &headers).await?;
    let rows = sqlx::query_as::<_, Position>("SELECT p.asset_id,a.title,a.ticker,a.category_code AS category,p.quantity::text AS quantity,p.reserved_quantity::text AS reserved_quantity,p.average_cost::float8 AS average_cost FROM positions p JOIN assets a ON a.id=p.asset_id WHERE p.user_id=$1 AND p.quantity > 0 ORDER BY p.updated_at DESC")
        .bind(user_id).fetch_all(state.db.pool()).await.map_err(ApiError::db)?;
    Ok(Json(rows))
}

#[derive(Serialize)]
pub struct CashBalance {
    pub available_cash: String,
    pub currency: &'static str,
    pub sandbox: bool,
}

pub async fn cash_balance(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<CashBalance>, ApiError> {
    let (user_id, _) = auth::session_user(&state.db, &headers).await?;
    let balance: Option<String> =
        sqlx::query_scalar("SELECT available_cash::text FROM account_balances WHERE user_id=$1")
            .bind(user_id)
            .fetch_optional(state.db.pool())
            .await
            .map_err(ApiError::db)?;
    Ok(Json(CashBalance {
        available_cash: balance.unwrap_or_else(|| "0.00".into()),
        currency: "USD",
        sandbox: state.config.app_env != "production",
    }))
}

#[derive(Deserialize)]
pub struct DepositRequest {
    pub amount: String,
}

pub async fn sandbox_deposit(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<DepositRequest>,
) -> Result<Json<CashBalance>, ApiError> {
    if state.config.app_env == "production" {
        return Err(ApiError::forbidden(
            "cash deposits require a configured payment provider",
        ));
    }
    let amount = positive_decimal(&req.amount, "amount")?;
    let value = amount.parse::<f64>().map_err(ApiError::bad_request)?;
    if value > 50_000.0 {
        return Err(ApiError::bad_request("sandbox deposit limit is $50,000"));
    }
    let (user_id, _) = auth::session_user(&state.db, &headers).await?;
    let mut tx = state.db.pool().begin().await.map_err(ApiError::db)?;
    let balance: String = sqlx::query_scalar("UPDATE account_balances SET available_cash=available_cash+$2::numeric WHERE user_id=$1 RETURNING available_cash::text")
        .bind(user_id).bind(&amount).fetch_one(&mut *tx).await.map_err(ApiError::db)?;
    sqlx::query("INSERT INTO cash_ledger_entries(user_id,entry_type,amount,balance_after) VALUES($1,'sandbox_credit',$2::numeric,$3::numeric)")
        .bind(user_id).bind(&amount).bind(&balance).execute(&mut *tx).await.map_err(ApiError::db)?;
    let payload = serde_json::json!({"type":"SANDBOX_CASH_CREDITED","account_id":auth::account_identifier(user_id),"amount":amount,"balance":balance});
    sqlx::query("INSERT INTO outbox_events(aggregate_type,aggregate_id,event_type,event_key,payload) VALUES('user',$1,'SANDBOX_CASH_CREDITED',$2,$3)")
        .bind(user_id.to_string()).bind(Uuid::new_v4().to_string()).bind(payload).execute(&mut *tx).await.map_err(ApiError::db)?;
    tx.commit().await.map_err(ApiError::db)?;
    Ok(Json(CashBalance {
        available_cash: balance,
        currency: "USD",
        sandbox: true,
    }))
}

#[derive(Deserialize)]
pub struct PurchaseRequest {
    pub asset_id: Uuid,
    pub quantity: String,
}

#[derive(Serialize)]
pub struct PurchaseResponse {
    pub trade_id: Uuid,
    pub asset_id: Uuid,
    pub quantity: String,
    pub total_paid: String,
    pub cash_balance: String,
    pub status: String,
}

pub async fn primary_purchase(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<PurchaseRequest>,
) -> Result<(axum::http::StatusCode, Json<PurchaseResponse>), ApiError> {
    let quantity = positive_integer(&req.quantity, "quantity")?;
    let (buyer_id, _) = auth::session_user(&state.db, &headers).await?;
    require_verified_kyc(&state, buyer_id).await?;
    let mut tx = state.db.pool().begin().await.map_err(ApiError::db)?;
    let asset: Option<(Uuid, String, String)> = sqlx::query_as("SELECT issuer_user_id,token_price::text,total_supply::text FROM assets WHERE id=$1 AND status='active' FOR UPDATE")
        .bind(req.asset_id).fetch_optional(&mut *tx).await.map_err(ApiError::db)?;
    let Some((issuer_id, price, supply)) = asset else {
        return Err(ApiError::not_found("active asset not found"));
    };
    if issuer_id == buyer_id {
        return Err(ApiError::bad_request(
            "issuer cannot buy its own primary issue",
        ));
    }
    let sold: String = sqlx::query_scalar("SELECT COALESCE(sum(quantity),0)::text FROM trades WHERE asset_id=$1 AND status='finalized'")
        .bind(req.asset_id).fetch_one(&mut *tx).await.map_err(ApiError::db)?;
    let qty = quantity.parse::<u128>().map_err(ApiError::internal)?;
    let unsold = supply
        .parse::<u128>()
        .map_err(ApiError::internal)?
        .saturating_sub(sold.parse::<u128>().map_err(ApiError::internal)?);
    if qty > unsold {
        return Err(ApiError::conflict(
            "requested quantity exceeds available primary supply",
        ));
    }
    let principal: String =
        sqlx::query_scalar("SELECT ($1::numeric*$2::numeric)::numeric(24,2)::text")
            .bind(&quantity)
            .bind(&price)
            .fetch_one(&mut *tx)
            .await
            .map_err(ApiError::db)?;
    let total: String = sqlx::query_scalar("SELECT ($1::numeric*1.0025)::numeric(24,2)::text")
        .bind(&principal)
        .fetch_one(&mut *tx)
        .await
        .map_err(ApiError::db)?;
    let buyer_balance: Option<String> = sqlx::query_scalar("UPDATE account_balances SET available_cash=available_cash-$2::numeric WHERE user_id=$1 AND available_cash >= $2::numeric RETURNING available_cash::text")
        .bind(buyer_id).bind(&total).fetch_optional(&mut *tx).await.map_err(ApiError::db)?;
    let Some(buyer_balance) = buyer_balance else {
        return Err(ApiError::conflict("insufficient cash balance"));
    };
    let seller_balance: String = sqlx::query_scalar("UPDATE account_balances SET available_cash=available_cash+$2::numeric WHERE user_id=$1 RETURNING available_cash::text")
        .bind(issuer_id).bind(&principal).fetch_one(&mut *tx).await.map_err(ApiError::db)?;
    let price_paid =
        sqlx::query_scalar::<_, String>("SELECT ($1::numeric*1.0025)::numeric(20,6)::text")
            .bind(&price)
            .fetch_one(&mut *tx)
            .await
            .map_err(ApiError::db)?;
    let trade_id: Uuid = sqlx::query_scalar("INSERT INTO trades(asset_id,buyer_user_id,seller_user_id,quantity,unit_price,status,finalized_at) VALUES($1,$2,$3,$4::numeric,$5::numeric,'finalized',now()) RETURNING id")
        .bind(req.asset_id).bind(buyer_id).bind(issuer_id).bind(&quantity).bind(price).fetch_one(&mut *tx).await.map_err(ApiError::db)?;
    sqlx::query("INSERT INTO positions(user_id,asset_id,quantity,average_cost) VALUES($1,$2,$3::numeric,$4::numeric) ON CONFLICT(user_id,asset_id) DO UPDATE SET average_cost=((positions.quantity*positions.average_cost+EXCLUDED.quantity*EXCLUDED.average_cost)/(positions.quantity+EXCLUDED.quantity)),quantity=positions.quantity+EXCLUDED.quantity,updated_at=now()")
        .bind(buyer_id).bind(req.asset_id).bind(&quantity).bind(&price_paid).execute(&mut *tx).await.map_err(ApiError::db)?;
    for (user_id, amount, balance) in [
        (buyer_id, format!("-{}", total), buyer_balance.clone()),
        (issuer_id, principal.clone(), seller_balance),
    ] {
        sqlx::query("INSERT INTO cash_ledger_entries(user_id,trade_id,entry_type,amount,balance_after) VALUES($1,$2,'primary_purchase',$3::numeric,$4::numeric)")
            .bind(user_id).bind(trade_id).bind(amount).bind(balance).execute(&mut *tx).await.map_err(ApiError::db)?;
    }
    let fee: String = sqlx::query_scalar("SELECT ($1::numeric-$2::numeric)::numeric(24,2)::text")
        .bind(&total)
        .bind(&principal)
        .fetch_one(&mut *tx)
        .await
        .map_err(ApiError::db)?;
    if fee.parse::<f64>().map_err(ApiError::internal)? > 0.0 {
        let platform_id = Uuid::from_u128(1);
        let platform_balance: String = sqlx::query_scalar("UPDATE account_balances SET available_cash=available_cash+$2::numeric WHERE user_id=$1 RETURNING available_cash::text")
            .bind(platform_id).bind(&fee).fetch_one(&mut *tx).await.map_err(ApiError::db)?;
        sqlx::query("INSERT INTO cash_ledger_entries(user_id,trade_id,entry_type,amount,balance_after) VALUES($1,$2,'primary_purchase',$3::numeric,$4::numeric)")
            .bind(platform_id).bind(trade_id).bind(&fee).bind(platform_balance).execute(&mut *tx).await.map_err(ApiError::db)?;
    }
    sqlx::query("INSERT INTO audit_log(actor_user_id,action,entity_type,entity_id,details) VALUES($1,'purchase.primary','trade',$2,jsonb_build_object('asset_id',$3::text,'quantity',$4::text,'total_paid',$5::text))")
        .bind(buyer_id).bind(trade_id.to_string()).bind(req.asset_id).bind(&quantity).bind(&total).execute(&mut *tx).await.map_err(ApiError::db)?;
    let payload = serde_json::json!({"type":"TRADE_FINALIZED","trade_id":trade_id,"asset_id":req.asset_id,"buyer_account_id":auth::account_identifier(buyer_id),"seller_account_id":auth::account_identifier(issuer_id),"quantity":quantity,"total_paid":total,"status":"finalized"});
    sqlx::query("INSERT INTO outbox_events(aggregate_type,aggregate_id,event_type,event_key,payload) VALUES('asset',$1,'TRADE_FINALIZED',$2,$3)")
        .bind(req.asset_id.to_string()).bind(trade_id.to_string()).bind(payload).execute(&mut *tx).await.map_err(ApiError::db)?;
    tx.commit().await.map_err(ApiError::db)?;
    Ok((
        axum::http::StatusCode::CREATED,
        Json(PurchaseResponse {
            trade_id,
            asset_id: req.asset_id,
            quantity,
            total_paid: total,
            cash_balance: buyer_balance,
            status: "finalized".into(),
        }),
    ))
}

pub async fn events(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Sse<impl Stream<Item = Result<SseEvent, Infallible>>>, ApiError> {
    let (_, wallet) = auth::session_user(&state.db, &headers).await?;
    let cursor = headers
        .get("last-event-id")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(0);
    let mut ticker = tokio::time::interval(Duration::from_secs(2));
    ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    let db = state.db.clone();
    let output = stream::unfold((db, wallet, cursor, ticker), |(db, wallet, mut cursor, mut ticker)| async move {
        loop {
            ticker.tick().await;
            let rows = sqlx::query_as::<_, (i64, String, serde_json::Value)>(
                "SELECT id,event_type,payload FROM outbox_events WHERE id>$1 AND (payload->>'recipient_owner'=$2 OR payload->>'sender_owner'=$2 OR payload->>'owner'=$2 OR payload->>'wallet'=$2 OR payload->>'issuer_wallet'=$2 OR payload->>'account_id'=$2 OR payload->>'issuer_account_id'=$2 OR payload->>'buyer_account_id'=$2 OR payload->>'seller_account_id'=$2) ORDER BY id LIMIT 100",
            ).bind(cursor).bind(&wallet).fetch_all(db.pool()).await;
            match rows {
                Ok(rows) if !rows.is_empty() => {
                    let mut events = Vec::with_capacity(rows.len());
                    for (id, kind, payload) in rows {
                        cursor = cursor.max(id);
                        events.push(Ok(SseEvent::default().id(id.to_string()).event(kind).json_data(payload).unwrap_or_default()));
                    }
                    return Some((stream::iter(events), (db, wallet, cursor, ticker)));
                }
                Err(error) => tracing::warn!(%error, "SSE event query failed"),
                _ => {}
            }
        }
    }).flatten();
    Ok(Sse::new(output).keep_alive(KeepAlive::default()))
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct TradeHistory {
    pub id: Uuid,
    pub asset_id: Uuid,
    pub ticker: String,
    pub quantity: String,
    pub unit_price: String,
    pub status: String,
    pub tx_signature: Option<String>,
    pub created_at: chrono::DateTime<chrono::Utc>,
    pub finalized_at: Option<chrono::DateTime<chrono::Utc>>,
}

pub async fn history(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<TradeHistory>>, ApiError> {
    let (user_id, _) = auth::session_user(&state.db, &headers).await?;
    let rows = sqlx::query_as::<_, TradeHistory>("SELECT t.id,t.asset_id,a.ticker,t.quantity::text AS quantity,t.unit_price::text AS unit_price,t.status,t.tx_signature,t.created_at,t.finalized_at FROM trades t JOIN assets a ON a.id=t.asset_id WHERE t.buyer_user_id=$1 OR t.seller_user_id=$1 ORDER BY t.created_at DESC LIMIT 100")
        .bind(user_id).fetch_all(state.db.pool()).await.map_err(ApiError::db)?;
    Ok(Json(rows))
}

#[derive(Deserialize)]
pub struct KycRequest {
    pub account_type: String,
    pub country_code: String,
}

#[derive(Serialize, FromRow)]
pub struct KycCase {
    pub id: Uuid,
    pub account_type: String,
    pub status: String,
    pub country_code: Option<String>,
    pub submitted_at: chrono::DateTime<chrono::Utc>,
}

pub async fn submit_kyc(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<KycRequest>,
) -> Result<(axum::http::StatusCode, Json<KycCase>), ApiError> {
    if !["individual", "entity"].contains(&req.account_type.as_str())
        || req.country_code.len() != 2
        || !req.country_code.chars().all(|c| c.is_ascii_alphabetic())
    {
        return Err(ApiError::bad_request(
            "account_type or ISO country code is invalid",
        ));
    }
    let (user_id, _) = auth::session_user(&state.db, &headers).await?;
    let is_demo = state.config.app_env != "production";
    let status = if is_demo { "verified" } else { "pending" };
    let provider_reference = if is_demo {
        Some("COURSEWORK-DEMO-REVIEW")
    } else {
        None
    };
    let mut tx = state.db.pool().begin().await.map_err(ApiError::db)?;
    let case = sqlx::query_as::<_, KycCase>("INSERT INTO kyc_cases(user_id,account_type,country_code,status,provider_reference,reviewed_at) VALUES($1,$2,upper($3),$4,$5,CASE WHEN $4='verified' THEN now() ELSE NULL END) RETURNING id,account_type,status,country_code,submitted_at")
        .bind(user_id).bind(req.account_type).bind(req.country_code).bind(status).bind(provider_reference).fetch_one(&mut *tx).await.map_err(ApiError::db)?;
    sqlx::query("INSERT INTO audit_log(actor_user_id,action,entity_type,entity_id,details) VALUES($1,'kyc.submitted','kyc_case',$2,jsonb_build_object('status',$3,'simulated', $4))")
        .bind(user_id).bind(case.id.to_string()).bind(status).bind(is_demo).execute(&mut *tx).await.map_err(ApiError::db)?;
    let payload = serde_json::json!({"type":"KYC_STATUS_UPDATED","wallet":auth::account_identifier(user_id),"status":status,"case_id":case.id.to_string(),"simulated":is_demo,"ts":chrono::Utc::now().to_rfc3339()});
    sqlx::query("INSERT INTO outbox_events(aggregate_type,aggregate_id,event_type,event_key,payload) VALUES('kyc_case',$1,'KYC_STATUS_UPDATED',$2,$3)")
        .bind(case.id.to_string()).bind(format!("{}:{status}",case.id)).bind(payload).execute(&mut *tx).await.map_err(ApiError::db)?;
    tx.commit().await.map_err(ApiError::db)?;
    Ok((axum::http::StatusCode::ACCEPTED, Json(case)))
}

#[derive(Deserialize)]
pub struct OrderRequest {
    pub asset_id: Uuid,
    pub quantity: String,
    pub unit_price: String,
}

#[derive(Serialize)]
pub struct OrderResponse {
    pub id: Uuid,
    pub asset_id: Uuid,
    pub quantity: String,
    pub remaining_quantity: String,
    pub unit_price: String,
    pub status: String,
}

#[derive(Deserialize)]
pub struct OrderQuery {
    pub asset_id: Option<Uuid>,
    pub limit: Option<i64>,
}

#[derive(Serialize, FromRow)]
pub struct OrderListing {
    pub id: Uuid,
    pub asset_id: Uuid,
    pub ticker: String,
    pub title: String,
    pub seller_id: Uuid,
    pub seller_name: String,
    pub quantity: String,
    pub remaining_quantity: String,
    pub unit_price: String,
    pub status: String,
    pub created_at: chrono::DateTime<chrono::Utc>,
}

pub async fn list_orders(
    State(state): State<AppState>,
    Query(query): Query<OrderQuery>,
) -> Result<Json<Vec<OrderListing>>, ApiError> {
    let limit = query.limit.unwrap_or(50).clamp(1, 100);
    let rows = sqlx::query_as::<_, OrderListing>("SELECT o.id,o.asset_id,a.ticker,a.title,o.seller_user_id AS seller_id,p.display_name AS seller_name,o.quantity::text AS quantity,o.remaining_quantity::text AS remaining_quantity,o.unit_price::text AS unit_price,o.status,o.created_at FROM orders o JOIN assets a ON a.id=o.asset_id JOIN user_profiles p ON p.user_id=o.seller_user_id WHERE o.status='open' AND o.remaining_quantity>0 AND a.status='active' AND ($1::uuid IS NULL OR o.asset_id=$1) ORDER BY o.unit_price,o.created_at LIMIT $2")
        .bind(query.asset_id).bind(limit).fetch_all(state.db.pool()).await.map_err(ApiError::db)?;
    Ok(Json(rows))
}

pub async fn my_orders(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<OrderListing>>, ApiError> {
    let (user_id, _) = auth::session_user(&state.db, &headers).await?;
    let rows = sqlx::query_as::<_, OrderListing>("SELECT o.id,o.asset_id,a.ticker,a.title,o.seller_user_id AS seller_id,p.display_name AS seller_name,o.quantity::text AS quantity,o.remaining_quantity::text AS remaining_quantity,o.unit_price::text AS unit_price,o.status,o.created_at FROM orders o JOIN assets a ON a.id=o.asset_id JOIN user_profiles p ON p.user_id=o.seller_user_id WHERE o.seller_user_id=$1 ORDER BY o.created_at DESC LIMIT 100")
        .bind(user_id).fetch_all(state.db.pool()).await.map_err(ApiError::db)?;
    Ok(Json(rows))
}

pub async fn create_order(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<OrderRequest>,
) -> Result<(axum::http::StatusCode, Json<OrderResponse>), ApiError> {
    let quantity = positive_integer(&req.quantity, "quantity")?;
    let price = positive_decimal(&req.unit_price, "unit_price")?;
    let (user_id, _) = auth::session_user(&state.db, &headers).await?;
    require_verified_kyc(&state, user_id).await?;
    let mut tx = state.db.pool().begin().await.map_err(ApiError::db)?;
    let asset_active: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM assets WHERE id=$1 AND status='active')")
            .bind(req.asset_id)
            .fetch_one(&mut *tx)
            .await
            .map_err(ApiError::db)?;
    if !asset_active {
        return Err(ApiError::not_found("active asset not found"));
    }
    let reserved: Option<Uuid> = sqlx::query_scalar("UPDATE positions SET reserved_quantity=reserved_quantity+$1::numeric WHERE user_id=$2 AND asset_id=$3 AND quantity-reserved_quantity >= $1::numeric RETURNING asset_id")
        .bind(&quantity).bind(user_id).bind(req.asset_id).fetch_optional(&mut *tx).await.map_err(ApiError::db)?;
    if reserved.is_none() {
        return Err(ApiError::conflict("unreserved position is insufficient"));
    }
    let (id, q, remaining, unit_price, status) = sqlx::query_as::<_, (Uuid, String, String, String, String)>(
        "INSERT INTO orders(asset_id,seller_user_id,quantity,remaining_quantity,unit_price) VALUES($1,$2,$3::numeric,$3::numeric,$4::numeric) RETURNING id,quantity::text,remaining_quantity::text,unit_price::text,status",
    ).bind(req.asset_id).bind(user_id).bind(quantity).bind(price).fetch_one(&mut *tx).await.map_err(ApiError::db)?;
    sqlx::query("INSERT INTO audit_log(actor_user_id,action,entity_type,entity_id,details) VALUES($1,'order.created','order',$2,jsonb_build_object('asset_id',$3::text))")
        .bind(user_id).bind(id.to_string()).bind(req.asset_id).execute(&mut *tx).await.map_err(ApiError::db)?;
    tx.commit().await.map_err(ApiError::db)?;
    Ok((
        axum::http::StatusCode::CREATED,
        Json(OrderResponse {
            id,
            asset_id: req.asset_id,
            quantity: q,
            remaining_quantity: remaining,
            unit_price,
            status,
        }),
    ))
}

#[derive(Deserialize)]
pub struct BuyOrderRequest {
    pub quantity: String,
}

pub async fn buy_order(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(req): Json<BuyOrderRequest>,
) -> Result<Json<PurchaseResponse>, ApiError> {
    let order_id = Uuid::parse_str(&id).map_err(ApiError::bad_request)?;
    let quantity = positive_integer(&req.quantity, "quantity")?;
    let buyer_id = auth::session_user(&state.db, &headers).await?.0;
    require_verified_kyc(&state, buyer_id).await?;
    let mut tx = state.db.pool().begin().await.map_err(ApiError::db)?;
    let order: Option<(Uuid, Uuid, String, String)> = sqlx::query_as("SELECT o.asset_id,o.seller_user_id,o.remaining_quantity::text,o.unit_price::text FROM orders o WHERE o.id=$1 AND o.status='open' FOR UPDATE")
        .bind(order_id).fetch_optional(&mut *tx).await.map_err(ApiError::db)?;
    let Some((asset_id, seller_id, remaining, price)) = order else {
        return Err(ApiError::not_found("open order not found"));
    };
    if seller_id == buyer_id {
        return Err(ApiError::bad_request("you cannot buy your own order"));
    }
    if quantity.parse::<u128>().map_err(ApiError::internal)?
        > remaining.parse::<u128>().map_err(ApiError::internal)?
    {
        return Err(ApiError::conflict(
            "requested quantity exceeds remaining order quantity",
        ));
    }
    let total: String = sqlx::query_scalar("SELECT ($1::numeric*$2::numeric)::numeric(24,2)::text")
        .bind(&quantity)
        .bind(&price)
        .fetch_one(&mut *tx)
        .await
        .map_err(ApiError::db)?;
    let mut account_ids = vec![buyer_id, seller_id];
    account_ids.sort();
    account_ids.dedup();
    sqlx::query(
        "SELECT user_id FROM account_balances WHERE user_id=ANY($1) ORDER BY user_id FOR UPDATE",
    )
    .bind(&account_ids)
    .fetch_all(&mut *tx)
    .await
    .map_err(ApiError::db)?;
    let buyer_balance: Option<String> = sqlx::query_scalar("UPDATE account_balances SET available_cash=available_cash-$2::numeric WHERE user_id=$1 AND available_cash >= $2::numeric RETURNING available_cash::text")
        .bind(buyer_id).bind(&total).fetch_optional(&mut *tx).await.map_err(ApiError::db)?;
    let Some(buyer_balance) = buyer_balance else {
        return Err(ApiError::conflict("insufficient cash balance"));
    };
    let seller_balance: String = sqlx::query_scalar("UPDATE account_balances SET available_cash=available_cash+$2::numeric WHERE user_id=$1 RETURNING available_cash::text")
        .bind(seller_id).bind(&total).fetch_one(&mut *tx).await.map_err(ApiError::db)?;
    let trade_id: Uuid = sqlx::query_scalar("INSERT INTO trades(order_id,asset_id,buyer_user_id,seller_user_id,quantity,unit_price,status,finalized_at) VALUES($1,$2,$3,$4,$5::numeric,$6::numeric,'finalized',now()) RETURNING id")
        .bind(order_id).bind(asset_id).bind(buyer_id).bind(seller_id).bind(&quantity).bind(&price).fetch_one(&mut *tx).await.map_err(ApiError::db)?;
    let seller_position: Option<Uuid> = sqlx::query_scalar("UPDATE positions SET quantity=quantity-$3::numeric,reserved_quantity=reserved_quantity-$3::numeric,updated_at=now() WHERE user_id=$1 AND asset_id=$2 AND quantity >= $3::numeric AND reserved_quantity >= $3::numeric RETURNING asset_id")
        .bind(seller_id).bind(asset_id).bind(&quantity).fetch_optional(&mut *tx).await.map_err(ApiError::db)?;
    if seller_position.is_none() {
        return Err(ApiError::conflict(
            "seller no longer has enough reserved tokens",
        ));
    }
    sqlx::query("INSERT INTO positions(user_id,asset_id,quantity,average_cost) VALUES($1,$2,$3::numeric,$4::numeric) ON CONFLICT(user_id,asset_id) DO UPDATE SET average_cost=((positions.quantity*positions.average_cost+EXCLUDED.quantity*EXCLUDED.average_cost)/(positions.quantity+EXCLUDED.quantity)),quantity=positions.quantity+EXCLUDED.quantity,updated_at=now()")
        .bind(buyer_id).bind(asset_id).bind(&quantity).bind(&price).execute(&mut *tx).await.map_err(ApiError::db)?;
    let remaining_after: String = sqlx::query_scalar("UPDATE orders SET remaining_quantity=remaining_quantity-$2::numeric,status=CASE WHEN remaining_quantity-$2::numeric=0 THEN 'filled' ELSE 'open' END WHERE id=$1 RETURNING remaining_quantity::text")
        .bind(order_id).bind(&quantity).fetch_one(&mut *tx).await.map_err(ApiError::db)?;
    for (user_id, amount, balance, kind) in [
        (
            buyer_id,
            format!("-{}", total),
            buyer_balance.clone(),
            "secondary_buy",
        ),
        (seller_id, total.clone(), seller_balance, "secondary_sale"),
    ] {
        sqlx::query("INSERT INTO cash_ledger_entries(user_id,trade_id,entry_type,amount,balance_after) VALUES($1,$2,$3,$4::numeric,$5::numeric)")
            .bind(user_id).bind(trade_id).bind(kind).bind(amount).bind(balance).execute(&mut *tx).await.map_err(ApiError::db)?;
    }
    sqlx::query("INSERT INTO audit_log(actor_user_id,action,entity_type,entity_id,details) VALUES($1,'purchase.secondary','trade',$2,jsonb_build_object('order_id',$3::text,'quantity',$4::text))")
        .bind(buyer_id).bind(trade_id.to_string()).bind(order_id).bind(&quantity).execute(&mut *tx).await.map_err(ApiError::db)?;
    let payload = serde_json::json!({"type":"TRADE_FINALIZED","trade_id":trade_id,"order_id":order_id,"asset_id":asset_id,"buyer_account_id":auth::account_identifier(buyer_id),"seller_account_id":auth::account_identifier(seller_id),"quantity":quantity,"total_paid":total,"remaining_order_quantity":remaining_after,"status":"finalized"});
    sqlx::query("INSERT INTO outbox_events(aggregate_type,aggregate_id,event_type,event_key,payload) VALUES('asset',$1,'TRADE_FINALIZED',$2,$3)")
        .bind(asset_id.to_string()).bind(trade_id.to_string()).bind(payload).execute(&mut *tx).await.map_err(ApiError::db)?;
    tx.commit().await.map_err(ApiError::db)?;
    Ok(Json(PurchaseResponse {
        trade_id,
        asset_id,
        quantity,
        total_paid: total,
        cash_balance: buyer_balance,
        status: "finalized".into(),
    }))
}

pub async fn cancel_order(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<axum::http::StatusCode, ApiError> {
    let id = Uuid::parse_str(&id).map_err(ApiError::bad_request)?;
    let (user_id, _) = auth::session_user(&state.db, &headers).await?;
    let mut tx = state.db.pool().begin().await.map_err(ApiError::db)?;
    let row = sqlx::query_as::<_, (Uuid, String)>("SELECT asset_id,remaining_quantity::text FROM orders WHERE id=$1 AND seller_user_id=$2 AND status='open' FOR UPDATE")
        .bind(id).bind(user_id).fetch_optional(&mut *tx).await.map_err(ApiError::db)?
        .ok_or_else(|| ApiError::not_found("open order not found"))?;
    sqlx::query("UPDATE positions SET reserved_quantity=reserved_quantity-$1::numeric WHERE user_id=$2 AND asset_id=$3 AND reserved_quantity >= $1::numeric")
        .bind(&row.1).bind(user_id).bind(row.0).execute(&mut *tx).await.map_err(ApiError::db)?;
    sqlx::query("UPDATE orders SET status='cancelled',remaining_quantity=0 WHERE id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(ApiError::db)?;
    sqlx::query("INSERT INTO audit_log(actor_user_id,action,entity_type,entity_id) VALUES($1,'order.cancelled','order',$2)")
        .bind(user_id).bind(id.to_string()).execute(&mut *tx).await.map_err(ApiError::db)?;
    tx.commit().await.map_err(ApiError::db)?;
    Ok(axum::http::StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
pub struct KycReviewRequest {
    pub status: String,
    pub provider_reference: String,
}

pub async fn review_kyc(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(req): Json<KycReviewRequest>,
) -> Result<Json<KycCase>, ApiError> {
    if !["verified", "rejected", "in_review"].contains(&req.status.as_str())
        || req.provider_reference.trim().is_empty()
        || req.provider_reference.len() > 200
    {
        return Err(ApiError::bad_request(
            "review status and provider reference are required",
        ));
    }
    let id = Uuid::parse_str(&id).map_err(ApiError::bad_request)?;
    let mut tx = state.db.pool().begin().await.map_err(ApiError::db)?;
    let case = sqlx::query_as::<_, KycCase>("UPDATE kyc_cases SET status=$2,provider_reference=$3,reviewed_at=now() WHERE id=$1 AND status IN ('pending','in_review') RETURNING id,account_type,status,country_code,submitted_at")
        .bind(id).bind(&req.status).bind(req.provider_reference.trim()).fetch_optional(&mut *tx).await.map_err(ApiError::db)?
        .ok_or_else(|| ApiError::conflict("KYC case is missing or already reviewed"))?;
    sqlx::query("INSERT INTO audit_log(action,entity_type,entity_id,details) VALUES('kyc.reviewed','kyc_case',$1,jsonb_build_object('status',$2,'provider_reference',$3))")
        .bind(id.to_string()).bind(&req.status).bind(req.provider_reference.trim()).execute(&mut *tx).await.map_err(ApiError::db)?;
    let wallet: Option<String> = sqlx::query_scalar("SELECT w.address FROM kyc_cases k JOIN wallets w ON w.user_id=k.user_id AND w.is_primary WHERE k.id=$1")
        .bind(id).fetch_optional(&mut *tx).await.map_err(ApiError::db)?;
    if let Some(wallet) = wallet {
        let payload = serde_json::json!({"type":"KYC_STATUS_UPDATED","wallet":wallet,"status":req.status,"case_id":id.to_string(),"ts":chrono::Utc::now().to_rfc3339()});
        sqlx::query("INSERT INTO outbox_events(aggregate_type,aggregate_id,event_type,event_key,payload) VALUES('kyc_case',$1,'KYC_STATUS_UPDATED',$2,$3)")
            .bind(id.to_string()).bind(format!("{id}:{}", req.status)).bind(payload).execute(&mut *tx).await.map_err(ApiError::db)?;
    }
    tx.commit().await.map_err(ApiError::db)?;
    Ok(Json(case))
}

#[derive(Deserialize)]
pub struct AssetReviewRequest {
    pub decision: String,
    pub mint_address: Option<String>,
}

pub async fn review_asset(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(req): Json<AssetReviewRequest>,
) -> Result<Json<Asset>, ApiError> {
    let id = Uuid::parse_str(&id).map_err(ApiError::bad_request)?;
    if req.decision == "reject" {
        let changed = sqlx::query("UPDATE assets SET status='rejected' WHERE id=$1 AND status IN ('draft','pending_review')")
            .bind(id).execute(state.db.pool()).await.map_err(ApiError::db)?;
        if changed.rows_affected() == 0 {
            return Err(ApiError::not_found("reviewable asset not found"));
        }
    } else if req.decision == "approve" {
        let mint = req
            .mint_address
            .as_deref()
            .ok_or_else(|| ApiError::bad_request("mint_address is required to publish an asset"))?;
        let mint_key = solana_sdk::pubkey::Pubkey::from_str(mint).map_err(ApiError::bad_request)?;
        let mint_data: Option<(i32, String)> = sqlx::query_as("SELECT m.decimals,a.total_supply::text FROM assets a JOIN token_mints m ON m.mint=$2 WHERE a.id=$1")
            .bind(id).bind(mint_key.to_string()).fetch_optional(state.db.pool()).await.map_err(ApiError::db)?;
        let Some((decimals, total_supply)) = mint_data else {
            return Err(ApiError::bad_request(
                "mint is not registered for this asset",
            ));
        };
        let (onchain_supply, onchain_decimals) = state
            .sol
            .token_supply(mint_key)
            .await
            .map_err(ApiError::solana)?;
        let scale = 10u128
            .checked_pow(u32::try_from(decimals).map_err(ApiError::bad_request)?)
            .ok_or_else(|| ApiError::bad_request("mint decimals are out of range"))?;
        let expected_supply = total_supply
            .parse::<u128>()
            .map_err(ApiError::internal)?
            .checked_mul(scale)
            .ok_or_else(|| ApiError::bad_request("asset supply exceeds supported token amount"))?;
        if onchain_decimals != u8::try_from(decimals).unwrap_or(u8::MAX)
            || onchain_supply.parse::<u128>().ok() != Some(expected_supply)
        {
            return Err(ApiError::conflict(
                "on-chain token supply and decimals do not match the asset definition",
            ));
        }
        let mut tx = state.db.pool().begin().await.map_err(ApiError::db)?;
        let has_verified_kyc: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM assets a JOIN kyc_cases k ON k.user_id=a.issuer_user_id AND k.status='verified' WHERE a.id=$1)")
            .bind(id).fetch_one(&mut *tx).await.map_err(ApiError::db)?;
        if !has_verified_kyc {
            return Err(ApiError::forbidden("issuer must have verified KYC/KYB"));
        }
        let changed = sqlx::query("UPDATE assets SET status='active',mint_address=$2,published_at=now() WHERE id=$1 AND status IN ('draft','pending_review')")
            .bind(id).bind(mint_key.to_string()).execute(&mut *tx).await.map_err(ApiError::db)?;
        if changed.rows_affected() == 0 {
            return Err(ApiError::not_found("reviewable asset not found"));
        }
        tx.commit().await.map_err(ApiError::db)?;
    } else {
        return Err(ApiError::bad_request("decision must be approve or reject"));
    }
    let row = sqlx::query_as::<_, Asset>(&format!("{ASSET_SELECT} WHERE a.id=$1"))
        .bind(id)
        .fetch_one(state.db.pool())
        .await
        .map_err(ApiError::db)?;
    Ok(Json(row))
}

fn positive_integer(value: &str, field: &str) -> Result<String, ApiError> {
    let parsed = u64::from_str(value)
        .map_err(|_| ApiError::bad_request(format!("{field} must be a positive integer")))?;
    if parsed == 0 {
        return Err(ApiError::bad_request(format!("{field} must be positive")));
    }
    Ok(parsed.to_string())
}

fn positive_decimal(value: &str, field: &str) -> Result<String, ApiError> {
    let parsed = value
        .parse::<f64>()
        .map_err(|_| ApiError::bad_request(format!("{field} must be a positive decimal")))?;
    if !parsed.is_finite() || parsed <= 0.0 {
        return Err(ApiError::bad_request(format!("{field} must be positive")));
    }
    Ok(value.to_owned())
}

async fn require_verified_kyc(state: &AppState, user_id: Uuid) -> Result<(), ApiError> {
    let verified: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM kyc_cases WHERE user_id=$1 AND status='verified')",
    )
    .bind(user_id)
    .fetch_one(state.db.pool())
    .await
    .map_err(ApiError::db)?;
    if verified {
        Ok(())
    } else {
        Err(ApiError::forbidden("verified KYC/KYB is required"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asset_request(category: &str, details: serde_json::Value) -> CreateAssetRequest {
        CreateAssetRequest {
            category: category.to_owned(),
            title: "Test asset".into(),
            ticker: "TEST".into(),
            collateral_summary: "A test collateral description".into(),
            spv_structure: "Test SPV".into(),
            jurisdiction: "Test jurisdiction".into(),
            custodian: "Test custodian".into(),
            token_price: "10.25".into(),
            total_supply: "1000".into(),
            target_amount: "10250".into(),
            term_label: "12 months".into(),
            liquidity_label: "Marketplace".into(),
            category_details: details,
        }
    }

    #[test]
    fn asset_validation_accepts_valid_details_for_all_seven_categories() {
        let samples = [
            (
                "bonds",
                serde_json::json!({"type":"bonds","coupon_rate":"8.5","maturity_date":"2030-12-31","seniority":"senior"}),
            ),
            (
                "equities",
                serde_json::json!({"type":"equities","share_class":"ordinary","exchange_ticker":"TEST","custody_reference":"REF-1"}),
            ),
            (
                "private_equity",
                serde_json::json!({"type":"private_equity","company_name":"Example Co","funding_round":"seed","valuation":"100000"}),
            ),
            (
                "business_debt",
                serde_json::json!({"type":"business_debt","borrower":"Example Co","annual_rate":"9.25","maturity_date":null}),
            ),
            (
                "real_estate",
                serde_json::json!({"type":"real_estate","registry_id":"REG-1","property_type":"commercial","area_sqm":"100.5"}),
            ),
            (
                "movable_assets",
                serde_json::json!({"type":"movable_assets","asset_type":"equipment","serial_registry":"SER-1","insurance_reference":"INS-1"}),
            ),
            (
                "precious_metals",
                serde_json::json!({"type":"precious_metals","metal":"gold","purity":"0.999","weight_grams":"10.5","vault":"Vault A"}),
            ),
        ];
        for (category, details) in samples {
            assert!(
                validate_asset(&asset_request(category, details)).is_ok(),
                "category {category} rejected"
            );
        }
    }

    #[test]
    fn asset_validation_rejects_unknown_category_and_category_detail_mismatch() {
        let unknown = asset_request(
            "collectibles",
            serde_json::json!({"type":"bonds","coupon_rate":"8","maturity_date":null,"seniority":"senior"}),
        );
        assert!(validate_asset(&unknown).is_err());
        let mismatch = asset_request(
            "bonds",
            serde_json::json!({"type":"equities","share_class":"ordinary","exchange_ticker":"TEST","custody_reference":"REF"}),
        );
        assert!(validate_asset(&mismatch).is_err());
    }

    #[test]
    fn asset_validation_rejects_invalid_price_supply_and_required_fields() {
        let details = serde_json::json!({"type":"bonds","coupon_rate":"8","maturity_date":null,"seniority":"senior"});
        let mut request = asset_request("bonds", details.clone());
        request.token_price = "NaN".into();
        assert!(validate_asset(&request).is_err());
        let mut request = asset_request("bonds", details.clone());
        request.total_supply = "0".into();
        assert!(validate_asset(&request).is_err());
        let mut request = asset_request("bonds", details);
        request.title = "  ".into();
        assert!(validate_asset(&request).is_err());
    }

    #[test]
    fn asset_validation_enforces_category_ranges_and_date_format() {
        let invalid_coupon = asset_request(
            "bonds",
            serde_json::json!({"type":"bonds","coupon_rate":"100.1","maturity_date":null,"seniority":"senior"}),
        );
        assert!(validate_asset(&invalid_coupon).is_err());
        let invalid_date = asset_request(
            "bonds",
            serde_json::json!({"type":"bonds","coupon_rate":"8","maturity_date":"31-12-2030","seniority":"senior"}),
        );
        assert!(validate_asset(&invalid_date).is_err());
    }

    #[test]
    fn order_quantities_and_prices_must_be_positive_and_finite() {
        assert_eq!(positive_integer("0007", "quantity").unwrap(), "7");
        assert!(positive_integer("0", "quantity").is_err());
        assert!(positive_integer("1.5", "quantity").is_err());
        assert_eq!(positive_decimal("10.250", "price").unwrap(), "10.250");
        for value in ["0", "-1", "NaN", "inf", "bad"] {
            assert!(
                positive_decimal(value, "price").is_err(),
                "accepted {value}"
            );
        }
    }

    #[test]
    fn bounded_decimal_and_detail_text_reject_invalid_values() {
        assert!(validate_bounded_decimal("17.5", "rate", 0.0, 100.0).is_ok());
        for value in ["0", "100.01", "NaN", "-1", "x"] {
            assert!(validate_bounded_decimal(value, "rate", 0.0, 100.0).is_err());
        }
        assert!(validate_detail_text("valid", "field", 10).is_ok());
        assert!(validate_detail_text(" ", "field", 10).is_err());
        assert!(validate_detail_text("12345678901", "field", 10).is_err());
    }

    #[test]
    fn positive_integer_normalizes_leading_zeroes() {
        assert_eq!(positive_integer("00042", "quantity").unwrap(), "42");
    }

    #[test]
    fn positive_integer_accepts_the_u64_maximum() {
        assert_eq!(
            positive_integer(&u64::MAX.to_string(), "quantity").unwrap(),
            u64::MAX.to_string()
        );
    }

    #[test]
    fn positive_integer_rejects_zero() {
        assert!(positive_integer("0", "quantity").is_err());
    }

    #[test]
    fn positive_integer_rejects_fractional_values() {
        assert!(positive_integer("1.25", "quantity").is_err());
    }

    #[test]
    fn positive_integer_rejects_overflow() {
        assert!(positive_integer("18446744073709551616", "quantity").is_err());
    }

    #[test]
    fn positive_decimal_preserves_the_original_precision() {
        assert_eq!(positive_decimal("10.2500", "price").unwrap(), "10.2500");
    }

    #[test]
    fn positive_decimal_accepts_exponent_notation() {
        assert_eq!(positive_decimal("1e2", "price").unwrap(), "1e2");
    }

    #[test]
    fn positive_decimal_rejects_non_finite_values() {
        assert!(positive_decimal("-inf", "price").is_err());
    }

    #[test]
    fn bounded_decimal_excludes_the_lower_bound() {
        assert!(validate_bounded_decimal("0", "rate", 0.0, 100.0).is_err());
    }

    #[test]
    fn bounded_decimal_includes_the_upper_bound() {
        assert!(validate_bounded_decimal("100", "rate", 0.0, 100.0).is_ok());
    }

    #[test]
    fn bounded_decimal_rejects_values_above_the_upper_bound() {
        assert!(validate_bounded_decimal("100.01", "rate", 0.0, 100.0).is_err());
    }

    #[test]
    fn date_validation_accepts_a_valid_leap_day() {
        assert!(validate_date(Some("2024-02-29")).is_ok());
    }

    #[test]
    fn date_validation_rejects_an_invalid_leap_day() {
        assert!(validate_date(Some("2023-02-29")).is_err());
    }

    #[test]
    fn date_validation_accepts_an_optional_missing_date() {
        assert!(validate_date(None).is_ok());
    }

    #[test]
    fn detail_text_rejects_whitespace_only_values() {
        assert!(validate_detail_text(" \t ", "field", 20).is_err());
    }
}
