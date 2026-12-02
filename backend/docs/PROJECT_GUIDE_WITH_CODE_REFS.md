# RWA Tokenization Service — полный гайд по проекту (с привязкой к коду)

Этот документ объясняет **что происходит в репозитории**, **где API**, **зачем каждый компонент** и **как пользоваться микросервисом**.  
После каждого пояснения указаны **файл и строки** — открой их в IDE и сразу увидишь реализацию.

---

## Содержание

1. [Что это за проект одной фразой](#1-что-это-за-проект-одной-фразой)
2. [Общая схема: кто с кем говорит](#2-общая-схема-кто-с-кем-говорит)
3. [Структура репозитория](#3-структура-репозитория)
4. [Как сервис запускается (main)](#4-как-сервис-запускается-main)
5. [Конфигурация: переменные окружения](#5-конфигурация-переменные-окружения)
6. [REST API — где, зачем, как вызывать](#6-rest-api--где-зачем-как-вызывать)
7. [gRPC API — где, зачем, как вызывать](#7-grpc-api--где-зачем-как-вызывать)
8. [Solana-слой: транзакции on-chain](#8-solana-слой-транзакции-on-chain)
9. [PostgreSQL: что пишем и зачем](#9-postgresql-что-пишем-и-зачем)
10. [Kafka: события после операций](#10-kafka-события-после-операций)
11. [Метрики и healthcheck](#11-метрики-и-healthcheck)
12. [Docker Compose: инфраструктура](#12-docker-compose-инфраструктура)
13. [On-chain программа (Anchor) — отдельно от микросервиса](#13-on-chain-программа-anchor--отдельно-от-микросервиса)
14. [Интеграционные тесты](#14-интеграционные-тесты)
15. [Полный сценарий: от нуля до transfer](#15-полный-сценарий-от-нуля-до-transfer)
16. [Частые вопросы](#16-частые-вопросы)

---

## 1. Что это за проект одной фразой

**Микросервис `rwa-service`** принимает HTTP/gRPC-запросы, выполняет операции с **SPL-токенами в Solana** (создать mint, начислить, перевести, сжечь), подписывает транзакции ключом **authority**, сохраняет историю в **PostgreSQL**, шлёт события в **Kafka** и отдаёт метрики в **Prometheus**.

Краткое описание в корне репозитория:

```1:20:README.md
# RWA Tokenization Service (Solana)

В этом репозитории я реализовал микросервис для токенизации RWA в сети Solana.  
Сервис поддерживает базовые операции с токенами:

- `mint` (выпуск),
- `transfer` (перевод),
- `burn` (сжигание).

Я сделал два интерфейса доступа:

- REST API (HTTP/JSON),
- gRPC.

Также в проекте есть офчейн-инфраструктура:

- PostgreSQL для хранения метаданных и истории операций,
- Liquibase для версионности схемы БД,
- Kafka + Zookeeper для событий,
- Prometheus + Grafana для мониторинга.
```

Workspace Rust объединяет три crate:

```1:6:Cargo.toml
[workspace]
resolver = "2"
members = [
  "crates/service",
  "crates/proto",
  "crates/migrations",
]
```

---

## 2. Общая схема: кто с кем говорит

```mermaid
flowchart LR
  Client[Клиент REST/gRPC]
  API[rwa-service]
  Solana[Solana RPC Devnet]
  PG[(PostgreSQL)]
  Kafka[(Kafka)]
  Prom[Prometheus/Grafana]

  Client --> API
  API --> Solana
  API --> PG
  API --> Kafka
  Prom -->|scrape /metrics| API
```

**Поток одной операции (например Mint To):**

1. Клиент → `POST /v1/mint_to` или gRPC `MintTo`
2. Сервис валидирует JSON/proto → вызывает `SolanaTokenClient::mint_to`
3. Транзакция уходит в Solana RPC, возвращается `signature`
4. Запись в `token_operations` (Postgres)
5. JSON-событие в Kafka (ключ = `signature`)
6. Счётчики/гистограммы Prometheus

Логика инициализации всех зависимостей — в `main.rs`:

```23:51:crates/service/src/main.rs
#[tokio::main]
async fn main() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::from_default_env())
        .init();

    let cfg = Config::from_env();
    let db = Db::connect(&cfg.database_url).await?;
    let metrics = Metrics::new()?;
    let kafka = KafkaProducer::new(&cfg.kafka_brokers, &cfg.kafka_topic_token_events)?;
    let sol = SolanaTokenClient::new(
        &cfg.solana_rpc_url,
        &cfg.solana_commitment,
        &cfg.solana_keypair_path,
    )
    .context("init solana client")?;
    info!(
        authority = %sol.authority_pubkey(),
        rpc = %cfg.solana_rpc_url,
        "solana client ready"
    );

    let app_state = api::AppState {
        db,
        kafka,
        sol,
        metrics: metrics.clone(),
    };
```

Два сервера поднимаются параллельно (HTTP + gRPC):

```53:84:crates/service/src/main.rs
    let http_addr: SocketAddr = cfg.http_addr.parse().context("HTTP_ADDR parse")?;
    let grpc_addr: SocketAddr = cfg.grpc_addr.parse().context("GRPC_ADDR parse")?;

    let http_app: Router = api::router(app_state.clone(), metrics.clone());

    let grpc_svc = grpc::TokenGrpcService::new(app_state.clone());

    let http_server = async move {
        info!(%http_addr, "http server listening");
        let listener = tokio::net::TcpListener::bind(http_addr).await?;
        axum::serve(listener, http_app).await?;
        Ok::<(), anyhow::Error>(())
    };

    let grpc_server = async move {
        info!(%grpc_addr, "grpc server listening");
        Server::builder()
            .add_service(rwa_proto::rwa::token::v1::token_service_server::TokenServiceServer::new(
                grpc_svc,
            ))
            .serve(grpc_addr)
            .await?;
        Ok::<(), anyhow::Error>(())
    };

    tokio::select! {
        res = http_server => { res?; }
        res = grpc_server => { res?; }
        _ = shutdown_signal() => {
            warn!("shutdown signal received");
        }
    }
```

---

## 3. Структура репозитория

| Путь | Назначение | Смотри в коде |
|------|------------|---------------|
| `crates/service/` | Основной микросервис | `src/main.rs`, `api.rs`, `grpc.rs`, `solana.rs` |
| `crates/proto/` | gRPC контракт + codegen | `proto/token_service.proto`, `build.rs` |
| `crates/migrations/` | Liquibase changelog для БД | `liquibase/db.changelog.xml` |
| `docker-compose.yml` | Локальная инфра | Postgres, Kafka, Prometheus, Grafana, Liquibase |
| `onchain/programs/rwa_asset_registry/` | Anchor-программа реестра (отдельно) | `src/lib.rs` |
| `ops/` | Конфиги мониторинга | `prometheus/prometheus.yml` |
| `secrets/authority.json` | Ключ подписи (не в git!) | используется в `SolanaTokenClient::new` |

Зависимости сервиса (стек технологий):

```6:37:crates/service/Cargo.toml
[dependencies]
anyhow = "1"
async-trait = "0.1"
axum = { version = "0.7", features = ["json"] }
base64 = "0.22"
clap = { version = "4.5", features = ["derive", "env"] }
dotenvy = "0.15"
futures = "0.3"
prost-types = "0.13"
rdkafka = { version = "0.36", features = ["cmake-build", "ssl-vendored"] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
sqlx = { version = "0.7", features = ["runtime-tokio", "postgres", "uuid", "chrono", "migrate", "macros"] }
thiserror = "1"
tokio = { version = "1.40", features = ["macros", "rt-multi-thread", "signal"] }
tokio-stream = "0.1"
tonic = { version = "0.12", features = ["transport"] }
tower-http = { version = "0.6", features = ["trace", "cors"] }
tracing = "0.1"
tracing-subscriber = { version = "0.3", features = ["env-filter"] }
uuid = { version = "1", features = ["v4", "serde"] }

prometheus = "0.13"
chrono = { version = "0.4", features = ["serde"] }

solana-client = "2.1.0"
solana-sdk = "2.1.0"
solana-system-interface = { version = "1.0", features = ["bincode"] }
spl-associated-token-account = "4.0.0"
spl-token = "6.0.0"

rwa-proto = { path = "../proto" }
```

---

## 4. Как сервис запускается (main)

**Файл:** `crates/service/src/main.rs`

**Модули**, которые собирают приложение:

```1:9:crates/service/src/main.rs
mod api;
mod config;
mod db;
mod grpc;
mod kafka;
mod metrics;
mod solana;
#[cfg(test)]
mod solana_tests;
```

**Порядок старта:**

| Шаг | Что делает | Строки |
|-----|------------|--------|
| 1 | Загрузить `.env` (если есть) | `25:25:crates/service/src/main.rs` |
| 2 | Включить логи `tracing` | `26:28:crates/service/src/main.rs` |
| 3 | Прочитать `Config::from_env()` | `30:30:crates/service/src/main.rs` |
| 4 | Подключиться к Postgres | `31:31:crates/service/src/main.rs` |
| 5 | Создать Prometheus registry | `32:32:crates/service/src/main.rs` |
| 6 | Создать Kafka producer | `33:33:crates/service/src/main.rs` |
| 7 | Инициализировать Solana-клиент + keypair | `34:39:crates/service/src/main.rs` |
| 8 | Собрать `AppState` (общее состояние для REST и gRPC) | `46:51:crates/service/src/main.rs` |
| 9 | Запустить HTTP :8080 и gRPC :9090 | `56:84:crates/service/src/main.rs` |

**Команда запуска:**

```powershell
cd D:\RWA
cargo run -p rwa-service
```

Подробная шпаргалка для Windows: `docs/LOCAL_DEV_GUIDE.md`.

---

## 5. Конфигурация: переменные окружения

**Файл:** `crates/service/src/config.rs`

Все настройки читаются из env с дефолтами для локальной разработки:

```13:25:crates/service/src/config.rs
impl Config {
    pub fn from_env() -> Self {
        Self {
            http_addr: env("HTTP_ADDR", "0.0.0.0:8080"),
            grpc_addr: env("GRPC_ADDR", "0.0.0.0:9090"),
            solana_rpc_url: env("SOLANA_RPC_URL", "https://api.devnet.solana.com"),
            solana_commitment: env("SOLANA_COMMITMENT", "confirmed"),
            solana_keypair_path: env("SOLANA_KEYPAIR_PATH", "./secrets/authority.json"),
            database_url: env("DATABASE_URL", "postgres://rwa:rwa@localhost:5432/rwa"),
            kafka_brokers: env("KAFKA_BROKERS", "localhost:9092"),
            kafka_topic_token_events: env("KAFKA_TOPIC_TOKEN_EVENTS", "rwa.token.events.v1"),
        }
    }
}
```

| Переменная | По умолчанию | Зачем |
|------------|--------------|-------|
| `HTTP_ADDR` | `0.0.0.0:8080` | REST API |
| `GRPC_ADDR` | `0.0.0.0:9090` | gRPC API |
| `SOLANA_RPC_URL` | devnet RPC | Куда слать транзакции |
| `SOLANA_COMMITMENT` | `confirmed` | Насколько “финально” ждать блок |
| `SOLANA_KEYPAIR_PATH` | `./secrets/authority.json` | Кто подписывает TX |
| `DATABASE_URL` | `postgres://rwa:rwa@localhost:5432/rwa` | Журнал операций |
| `KAFKA_BROKERS` | `localhost:9092` | Брокер событий |
| `KAFKA_TOPIC_TOKEN_EVENTS` | `rwa.token.events.v1` | Топик событий |

Пример PowerShell перед запуском — в `docs/LOCAL_DEV_GUIDE.md`, раздел 4 (строки 90–118).

---

## 6. REST API — где, зачем, как вызывать

**Файл:** `crates/service/src/api.rs`

### 6.1. Где объявлены маршруты

Роутер регистрирует все endpoints и middleware для метрик:

```24:56:crates/service/src/api.rs
pub fn router(state: AppState, _metrics: Metrics) -> Router {
    let http_metrics = state.metrics.clone();
    Router::new()
        .route("/healthz", get(healthz))
        .route("/metrics", get(metrics_handler))
        .route("/v1/mints", post(create_mint))
        .route("/v1/mint_to", post(mint_to))
        .route("/v1/transfer", post(transfer))
        .route("/v1/burn", post(burn))
        .layer(CorsLayer::new().allow_origin(Any).allow_headers(Any).allow_methods(Any))
        .layer(middleware::from_fn(move |req: Request<Body>, next: Next| {
            let metrics = http_metrics.clone();
            async move {
                let start = Instant::now();
                let method = req.method().to_string();
                let path = req.uri().path().to_string();
                let res = next.run(req).await;
                let status = res.status().as_u16().to_string();
                metrics
                    .http_requests
                    .with_label_values(&[&method, &path, &status])
                    .inc();
                tracing::debug!(
                    %method,
                    %path,
                    %status,
                    elapsed_ms = start.elapsed().as_millis(),
                    "http request"
                );
                res
            }
        }))
        .with_state(state)
}
```

**Общее состояние** (БД, Kafka, Solana, метрики) передаётся в каждый handler:

```16:22:crates/service/src/api.rs
#[derive(Clone)]
pub struct AppState {
    pub db: Db,
    pub kafka: KafkaProducer,
    pub sol: SolanaTokenClient,
    pub metrics: Metrics,
}
```

### 6.2. Таблица REST endpoints

| Метод | URL | Зачем | Handler (строки) |
|-------|-----|-------|------------------|
| GET | `/healthz` | Проверка “жив ли процесс” | `59:61:crates/service/src/api.rs` |
| GET | `/metrics` | Prometheus scrape | `63:65:crates/service/src/api.rs` |
| POST | `/v1/mints` | Создать SPL mint | `78:113:crates/service/src/api.rs` |
| POST | `/v1/mint_to` | Начислить токены | `128:170:crates/service/src/api.rs` |
| POST | `/v1/transfer` | Перевод между владельцами | `187:233:crates/service/src/api.rs` |
| POST | `/v1/burn` | Сжечь токены | `248:290:crates/service/src/api.rs` |

---

### 6.3. `GET /healthz`

**Зачем:** оркестратор (Kubernetes, балансировщик) или ты вручную проверяешь, что процесс отвечает.

```59:61:crates/service/src/api.rs
async fn healthz() -> &'static str {
    "ok"
}
```

**Пример:**

```powershell
curl http://localhost:8080/healthz
# ok
```

---

### 6.4. `GET /metrics`

**Зачем:** Prometheus забирает счётчики и гистограммы.

```63:65:crates/service/src/api.rs
async fn metrics_handler(State(state): State<AppState>) -> impl IntoResponse {
    (StatusCode::OK, state.metrics.gather())
}
```

**Пример:**

```powershell
curl http://localhost:8080/metrics
```

Метрики регистрируются в `crates/service/src/metrics.rs` (см. [раздел 11](#11-метрики-и-healthcheck)).

---

### 6.5. `POST /v1/mints` — создать mint

**Зачем:** выпустить новый тип SPL-токена (один mint = один токенизированный актив/выпуск).

**Тело запроса:**

```67:70:crates/service/src/api.rs
#[derive(Deserialize)]
pub struct CreateMintRequest {
    pub decimals: u8,
}
```

**Ответ:**

```72:76:crates/service/src/api.rs
#[derive(Serialize)]
pub struct CreateMintResponse {
    pub mint: String,
    pub signature: String,
}
```

**Что делает handler по шагам:**

1. Вызывает `sol.create_mint(decimals)` → on-chain TX  
2. `INSERT` в `token_mints`  
3. `record_op` в `token_operations`  
4. Инкремент метрик  

```78:113:crates/service/src/api.rs
pub async fn create_mint(State(state): State<AppState>, Json(req): Json<CreateMintRequest>) -> Result<Json<CreateMintResponse>, ApiError> {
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
    )
    .await;

    state.metrics.token_ops.with_label_values(&["create_mint", "success"]).inc();
    state.metrics.solana_rpc_seconds.with_label_values(&["create_mint"]).observe(started.elapsed().as_secs_f64());

    Ok(Json(CreateMintResponse {
        mint: mint.to_string(),
        signature: sig.to_string(),
    }))
}
```

**Пример curl:**

```powershell
curl -X POST http://localhost:8080/v1/mints `
  -H "Content-Type: application/json" `
  -d '{"decimals":6}'
```

**Пример ответа:**

```json
{
  "mint": "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
  "signature": "5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJj4..."
}
```

Проверка в Explorer: `https://explorer.solana.com/tx/<signature>?cluster=devnet`

---

### 6.6. `POST /v1/mint_to` — начислить токены

**Зачем:** выдать доли инвестору (эмиссия на кошелёк `recipient_owner`).

**Запрос / ответ:**

```115:126:crates/service/src/api.rs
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
```

**Дополнительно:** публикуется событие в Kafka (JSON):

```152:161:crates/service/src/api.rs
    let event = serde_json::json!({
        "type": "MINT_TO",
        "mint": req.mint,
        "recipient_owner": req.recipient_owner,
        "recipient_ata": ata.to_string(),
        "amount": req.amount.to_string(),
        "signature": sig.to_string(),
        "ts": chrono::Utc::now().to_rfc3339(),
    });
    let _ = state.kafka.publish_json(&sig.to_string(), &event).await;
```

**Пример:**

```powershell
curl -X POST http://localhost:8080/v1/mint_to `
  -H "Content-Type: application/json" `
  -d '{"mint":"<MINT>","recipient_owner":"<PUBKEY>","amount":100}'
```

`amount` — в **минимальных единицах** токена (с учётом `decimals`). Для `decimals=6` значение `1000000` = 1.0 токена.

---

### 6.7. `POST /v1/transfer` — перевод

**Зачем:** передать токены от `sender_owner` к `recipient_owner` (вторичный рынок, внутренние переводы).

```172:185:crates/service/src/api.rs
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
```

**Пример:**

```powershell
curl -X POST http://localhost:8080/v1/transfer `
  -H "Content-Type: application/json" `
  -d '{"mint":"<MINT>","sender_owner":"<FROM>","recipient_owner":"<TO>","amount":50}'
```

---

### 6.8. `POST /v1/burn` — сжигание

**Зачем:** уменьшить баланс владельца и общий supply (выкуп, погашение доли).

```235:246:crates/service/src/api.rs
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
```

---

### 6.9. Ошибки REST

Типы ошибок и маппинг на HTTP-статусы:

```319:354:crates/service/src/api.rs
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
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, msg) = match &self {
            ApiError::BadRequest(m) => (StatusCode::BAD_REQUEST, m.clone()),
            ApiError::Solana(m) => (StatusCode::BAD_GATEWAY, m.clone()),
            ApiError::Db(m) => (StatusCode::SERVICE_UNAVAILABLE, m.clone()),
            ApiError::Internal => (StatusCode::INTERNAL_SERVER_ERROR, "internal".to_string()),
        };
        (status, Json(serde_json::json!({ "error": msg }))).into_response()
    }
}
```

| Ошибка | HTTP | Когда |
|--------|------|-------|
| `BadRequest` | 400 | Невалидный pubkey, параметры |
| `Solana` | 502 | RPC, недостаточно SOL, отказ сети |
| `Db` | 503 | Postgres недоступен |
| `Internal` | 500 | Прочее |

---

## 7. gRPC API — где, зачем, как вызывать

### 7.1. Контракт (proto)

**Файл:** `crates/proto/proto/token_service.proto`

Сервис и методы:

```5:10:crates/proto/proto/token_service.proto
service TokenService {
  rpc CreateMint(CreateMintRequest) returns (CreateMintResponse);
  rpc MintTo(MintToRequest) returns (MintToResponse);
  rpc Transfer(TransferRequest) returns (TransferResponse);
  rpc Burn(BurnRequest) returns (BurnResponse);
}
```

Сообщения (поля 1:1 с REST):

```12:54:crates/proto/proto/token_service.proto
message CreateMintRequest {
  uint32 decimals = 1;
}

message CreateMintResponse {
  string mint = 1;
  string signature = 2;
}

message MintToRequest {
  string mint = 1;
  string recipient_owner = 2;
  uint64 amount = 3;
}
// ... TransferRequest, BurnRequest и ответы
```

### 7.2. Генерация Rust-кода

**Файл:** `crates/proto/build.rs`

```1:8:crates/proto/build.rs
fn main() -> Result<(), Box<dyn std::error::Error>> {
    tonic_build::configure()
        .build_server(true)
        .build_client(true)
        .compile_protos(&["proto/token_service.proto"], &["proto"])?;

    Ok(())
}
```

### 7.3. Реализация handlers

**Файл:** `crates/service/src/grpc.rs`

gRPC использует **тот же** `AppState`, что и REST:

```10:18:crates/service/src/grpc.rs
#[derive(Clone)]
pub struct TokenGrpcService {
    state: AppState,
}

impl TokenGrpcService {
    pub fn new(state: AppState) -> Self {
        Self { state }
    }
}
```

Пример `CreateMint` — та же логика: Solana → Postgres → метрики:

```23:68:crates/service/src/grpc.rs
    async fn create_mint(
        &self,
        request: Request<CreateMintRequest>,
    ) -> Result<Response<CreateMintResponse>, Status> {
        let req = request.into_inner();
        let decimals = u8::try_from(req.decimals).map_err(|_| Status::invalid_argument("decimals"))?;

        let (mint, sig) = self
            .state
            .sol
            .create_mint(decimals)
            .await
            .map_err(|e| Status::internal(e.to_string()))?;
        // ... insert token_mints, token_operations, metrics
        Ok(Response::new(CreateMintResponse {
            mint: mint.to_string(),
            signature: sig.to_string(),
        }))
    }
```

**Зачем два API:**  
- REST — проще для curl, Postman, фронта.  
- gRPC — для других микросервисов (типы, скорость, streaming в будущем).

**Порт по умолчанию:** `9090` (`GRPC_ADDR`).

**Пример вызова** (нужен `grpcurl`):

```bash
grpcurl -plaintext -d '{"decimals":6}' localhost:9090 rwa.token.v1.TokenService/CreateMint
```

---

## 8. Solana-слой: транзакции on-chain

**Файл:** `crates/service/src/solana.rs`

### 8.1. Инициализация клиента

Читает RPC URL, commitment и **файл keypair** authority:

```21:42:crates/service/src/solana.rs
impl SolanaTokenClient {
    pub fn new(rpc_url: &str, commitment: &str, keypair_path: &str) -> anyhow::Result<Self> {
        let commitment = match commitment {
            "processed" => CommitmentConfig::processed(),
            "confirmed" => CommitmentConfig::confirmed(),
            "finalized" => CommitmentConfig::finalized(),
            _ => CommitmentConfig::confirmed(),
        };

        let rpc = RpcClient::new_with_commitment(rpc_url.to_string(), commitment);
        let authority = read_keypair_file(keypair_path).map_err(|e| {
            anyhow::anyhow!("read keypair at {keypair_path}: {e}")
        })?;
        Ok(Self {
            rpc: std::sync::Arc::new(rpc),
            authority: std::sync::Arc::new(authority),
        })
    }

    pub fn authority_pubkey(&self) -> Pubkey {
        self.authority.pubkey()
    }
```

**Важно:** на этом кошельке должны быть SOL (devnet faucet) — иначе транзакции не пройдут.

### 8.2. `create_mint`

Создаёт аккаунт mint + `initialize_mint2`, подписывает authority + новый mint keypair:

```44:87:crates/service/src/solana.rs
    pub async fn create_mint(&self, decimals: u8) -> anyhow::Result<(Pubkey, Signature)> {
        let mint = Keypair::new();
        let mint_pubkey = mint.pubkey();
        // ... create_account, initialize_mint2, send_and_confirm_transaction
        Ok((mint_pubkey, sig))
    }
```

### 8.3. `mint_to`

Создаёт ATA (idempotent) + инструкция `mint_to`:

```89:131:crates/service/src/solana.rs
    pub async fn mint_to(
        &self,
        mint: Pubkey,
        recipient_owner: Pubkey,
        amount: u64,
    ) -> anyhow::Result<(Pubkey, Signature)> {
        let ata = spl_associated_token_account::get_associated_token_address(&recipient_owner, &mint);
        let mut ixs = vec![ata_ix::create_associated_token_account_idempotent(
            &self.authority.pubkey(),
            &recipient_owner,
            &mint,
            &spl_token::id(),
        )];
        ixs.push(token_ix::mint_to(/* ... */)?);
        // ... send tx
        Ok((ata, sig))
    }
```

### 8.4. `transfer` и `burn`

- **Transfer:** `133:178:crates/service/src/solana.rs` — перевод между ATA, authority платит за создание ATA получателя.  
- **Burn:** `180:213:crates/service/src/solana.rs` — сжигание с ATA владельца.

### 8.5. Термины Solana в контексте проекта

| Термин | Что это в проекте |
|--------|-------------------|
| **Mint** | Адрес типа токена; создаётся в `create_mint` |
| **ATA** | Токен-счёт владельца для конкретного mint |
| **Authority** | Кошелёк из `SOLANA_KEYPAIR_PATH`; подписывает TX |
| **Signature** | ID транзакции; возвращается в API и пишется в БД/Kafka |

---

## 9. PostgreSQL: что пишем и зачем

### 9.1. Подключение

**Файл:** `crates/service/src/db.rs`

```9:21:crates/service/src/db.rs
impl Db {
    pub async fn connect(database_url: &str) -> anyhow::Result<Self> {
        let pool = PgPoolOptions::new()
            .max_connections(10)
            .connect(database_url)
            .await
            .context("connect postgres")?;
        Ok(Self { pool })
    }

    pub fn pool(&self) -> &PgPool {
        &self.pool
    }
}
```

### 9.2. Схема таблиц (Liquibase)

**Файл:** `crates/migrations/liquibase/db.changelog.xml`

**`token_mints`** — справочник выпущенных mint:

```9:19:crates/migrations/liquibase/db.changelog.xml
        <createTable tableName="token_mints">
            <column name="mint" type="varchar(64)">
                <constraints primaryKey="true" nullable="false"/>
            </column>
            <column name="decimals" type="int">
                <constraints nullable="false"/>
            </column>
            <column name="created_at" type="timestamp with time zone" defaultValueComputed="now()">
                <constraints nullable="false"/>
            </column>
        </createTable>
```

**`token_operations`** — журнал каждой операции API:

```21:44:crates/migrations/liquibase/db.changelog.xml
        <createTable tableName="token_operations">
            <column name="id" type="bigserial">
                <constraints primaryKey="true" nullable="false"/>
            </column>
            <column name="op_type" type="varchar(32)">
                <constraints nullable="false"/>
            </column>
            <column name="mint" type="varchar(64)">
                <constraints nullable="false"/>
            </column>
            <column name="amount" type="numeric(40,0)">
                <constraints nullable="false"/>
            </column>
            <column name="sender" type="varchar(64)"/>
            <column name="recipient" type="varchar(64)"/>
            <column name="signature" type="varchar(128)"/>
            <column name="status" type="varchar(32)">
                <constraints nullable="false"/>
            </column>
            <column name="error" type="text"/>
            <column name="created_at" type="timestamp with time zone" defaultValueComputed="now()">
                <constraints nullable="false"/>
            </column>
        </createTable>
```

Индексы по `mint` и `signature`: `46:52:crates/migrations/liquibase/db.changelog.xml`.

### 9.3. Запись операции из API

**Файл:** `crates/service/src/api.rs`, функция `record_op`:

```292:317:crates/service/src/api.rs
async fn record_op(
    state: &AppState,
    op_type: &str,
    mint: String,
    amount: String,
    sender: Option<String>,
    recipient: Option<String>,
    signature: Option<String>,
    status: &str,
    error: Option<String>,
) {
    let _ = sqlx::query(
        "insert into token_operations (op_type, mint, amount, sender, recipient, signature, status, error)
         values ($1,$2,$3,$4,$5,$6,$7,$8)",
    )
    .bind(op_type)
    // ...
    .execute(state.db.pool())
    .await;
}
```

**Зачем БД, если есть блокчейн:** быстрый аудит, отчёты, UI “история операций” без парсинга chain.

**Проверка вручную:**

```sql
SELECT * FROM token_operations ORDER BY id DESC LIMIT 10;
SELECT * FROM token_mints;
```

---

## 10. Kafka: события после операций

**Файл:** `crates/service/src/kafka.rs`

Producer создаётся при старте (`main.rs:33`). Публикация — JSON в топик, ключ = `signature`:

```28:40:crates/service/src/kafka.rs
    pub async fn publish_json(&self, key: &str, payload: &serde_json::Value) -> anyhow::Result<()> {
        let payload = serde_json::to_vec(payload).context("serialize kafka payload")?;
        self.producer
            .send(
                FutureRecord::to(&self.topic)
                    .key(key)
                    .payload(&payload),
                Duration::from_secs(5),
            )
            .await
            .map_err(|(e, _)| anyhow::anyhow!(e))?;
        Ok(())
    }
```

**Когда публикуется:**  
- `MINT_TO`, `TRANSFER`, `BURN` — в REST (`api.rs`) и gRPC (`grpc.rs`).  
- `CREATE_MINT` в Kafka **не** шлётся (только БД + метрики).

**Зачем:** другие сервисы (аналитика, уведомления, комплаенс) подписываются на топик `rwa.token.events.v1` без изменения токен-сервиса.

**Топик по умолчанию:** `KAFKA_TOPIC_TOKEN_EVENTS` → `rwa.token.events.v1` (`config.rs:23`).

---

## 11. Метрики и healthcheck

**Файл:** `crates/service/src/metrics.rs`

Три метрики:

```16:29:crates/service/src/metrics.rs
        let http_requests = IntCounterVec::new(
            Opts::new("http_requests_total", "Total HTTP requests"),
            &["method", "path", "status"],
        )?;

        let token_ops = IntCounterVec::new(
            Opts::new("token_ops_total", "Token operations total"),
            &["op", "status"],
        )?;

        let solana_rpc_seconds = HistogramVec::new(
            HistogramOpts::new("solana_rpc_seconds", "Solana RPC call latency seconds"),
            &["op"],
        )?;
```

| Метрика | Смысл |
|---------|--------|
| `http_requests_total` | Сколько HTTP-запросов по path/status |
| `token_ops_total` | Успешные операции create_mint/mint_to/... |
| `solana_rpc_seconds` | Сколько секунд занял вызов Solana RPC |

Prometheus в Docker скрейпит сервис на хосте:

```4:8:ops/prometheus/prometheus.yml
scrape_configs:
  - job_name: rwa-service
    metrics_path: /metrics
    static_configs:
      - targets: ["host.docker.internal:8080"]
```

Grafana: http://localhost:3000 (`admin` / `admin`) — см. `docker-compose.yml:48:59`.

---

## 12. Docker Compose: инфраструктура

**Файл:** `docker-compose.yml`

Сервис **rwa-service** в compose **не** описан — ты запускаешь его через `cargo run` на хосте, а в Docker — только инфраструктура.

### 12.1. PostgreSQL

```2:16:docker-compose.yml
  postgres:
    image: postgres:16
    environment:
      POSTGRES_USER: rwa
      POSTGRES_PASSWORD: rwa
      POSTGRES_DB: rwa
    ports:
      - "5432:5432"
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U rwa -d rwa"]
```

Строка подключения для сервиса: `postgres://rwa:rwa@localhost:5432/rwa`.

### 12.2. Kafka + Zookeeper

```18:39:docker-compose.yml
  zookeeper:
    image: confluentinc/cp-zookeeper:7.6.1
    ...
  kafka:
    image: confluentinc/cp-kafka:7.6.1
    ports:
      - "9092:9092"
    environment:
      KAFKA_ADVERTISED_LISTENERS: PLAINTEXT://localhost:9092
```

### 12.3. Prometheus + Grafana

```41:59:docker-compose.yml
  prometheus:
    image: prom/prometheus:v2.52.0
    ports:
      - "9091:9090"
  grafana:
    image: grafana/grafana:11.1.0
    ports:
      - "3000:3000"
```

### 12.4. Liquibase (миграции при старте)

```61:77:docker-compose.yml
  liquibase:
    image: liquibase/liquibase:4.29
    depends_on:
      postgres:
        condition: service_healthy
    command:
      - >
        liquibase
        --url=jdbc:postgresql://postgres:5432/rwa
        ...
        update
    volumes:
      - ./crates/migrations/liquibase:/liquibase/changelog:ro
```

**Команды:**

```powershell
cd D:\RWA
docker compose up -d      # поднять всё
docker compose ps         # статус
docker compose logs liquibase   # миграции прошли?
docker compose down       # остановить
```

**Порты (шпаргалка):**

| Сервис | Порт |
|--------|------|
| PostgreSQL | 5432 |
| Kafka | 9092 |
| Prometheus UI | 9091 |
| Grafana | 3000 |
| REST API (cargo) | 8080 |
| gRPC (cargo) | 9090 |

---

## 13. On-chain программа (Anchor) — отдельно от микросервиса

**Файл:** `onchain/programs/rwa_asset_registry/src/lib.rs`

Это **отдельная** Anchor-программа “реестр актива” (привязка mint ↔ admin), **не** вызывается напрямую из `rwa-service` в текущем коде.

Инструкции:

```9:21:onchain/programs/rwa_asset_registry/src/lib.rs
    pub fn initialize_asset(ctx: Context<InitializeAsset>, mint: Pubkey) -> Result<()> {
        let asset = &mut ctx.accounts.asset;
        asset.mint = mint;
        asset.admin = ctx.accounts.admin.key();
        asset.bump = ctx.bumps.asset;
        Ok(())
    }

    pub fn set_admin(ctx: Context<SetAdmin>, new_admin: Pubkey) -> Result<()> {
        let asset = &mut ctx.accounts.asset;
        asset.admin = new_admin;
        Ok(())
    }
```

PDA-seed для аккаунта актива:

```41:47:onchain/programs/rwa_asset_registry/src/lib.rs
    #[account(
        init,
        payer = admin,
        space = Asset::LEN,
        seeds = [b"asset", mint.as_ref()],
        bump
    )]
    pub asset: Account<'info, Asset>,
```

**Связь с микросервисом:** сейчас токен-операции идут через **SPL Token** (`solana.rs`). Registry — задел на “официальную” привязку RWA-актива к mint в отдельном on-chain аккаунте.

---

## 14. Интеграционные тесты

**Файл:** `crates/service/src/solana_tests.rs`

Подключается только при `cargo test`:

```8:9:crates/service/src/main.rs
#[cfg(test)]
mod solana_tests;
```

Тесты используют **реальный RPC** (devnet по умолчанию) и keypair из env:

```22:45:crates/service/src/solana_tests.rs
    async fn new() -> Result<Self> {
        let rpc_url = std::env::var("SOLANA_RPC_URL").unwrap_or_else(|_| DEFAULT_RPC_URL.to_string());
        ...
        let keypair_path = if let Ok(path) = std::env::var("SOLANA_TEST_KEYPAIR_PATH") {
            PathBuf::from(path)
        } else {
            // временный keypair
        };
        let client = SolanaTokenClient::new(&rpc_url, &commitment, keypair_path.to_str()?)?;
```

**Запуск всех 15 тестов:**

```powershell
cargo test -p rwa-service -- --ignored --test-threads=1
```

Флаг `--ignored` обязателен — тесты помечены как интеграционные (медленные, тратят SOL).

Список тестов: `docs/LOCAL_DEV_GUIDE.md`, строки 204–222.

---

## 15. Полный сценарий: от нуля до transfer

### Шаг 1 — Docker

```powershell
cd D:\RWA
docker compose up -d
```

См. `docker-compose.yml:1:77`.

### Шаг 2 — Ключ и SOL на devnet

```powershell
solana-keygen new -o D:\RWA\secrets\authority.json --no-bip39-passphrase
solana airdrop 2 D:\RWA\secrets\authority.json --url devnet
```

См. `docs/LOCAL_DEV_GUIDE.md:36:78`.

### Шаг 3 — Env и запуск сервиса

```powershell
$env:SOLANA_KEYPAIR_PATH = "D:\RWA\secrets\authority.json"
$env:DATABASE_URL = "postgres://rwa:rwa@localhost:5432/rwa"
$env:KAFKA_BROKERS = "localhost:9092"
cargo run -p rwa-service
```

Ожидай лог `solana client ready` — `main.rs:40:44`.

### Шаг 4 — Create mint

```powershell
curl -X POST http://localhost:8080/v1/mints -H "Content-Type: application/json" -d '{"decimals":6}'
```

Код: `api.rs:78:113`, on-chain: `solana.rs:44:87`.

### Шаг 5 — Mint to (себе или другому pubkey)

```powershell
curl -X POST http://localhost:8080/v1/mint_to -H "Content-Type: application/json" `
  -d '{"mint":"<MINT>","recipient_owner":"<PUBKEY>","amount":1000000}'
```

Код: `api.rs:128:170`, Kafka: `api.rs:152:161`.

### Шаг 6 — Transfer

Нужен баланс у `sender_owner` (часто это тот же authority, если ты mint_to на него).

```powershell
curl -X POST http://localhost:8080/v1/transfer -H "Content-Type: application/json" `
  -d '{"mint":"<MINT>","sender_owner":"<FROM>","recipient_owner":"<TO>","amount":500000}'
```

Код: `api.rs:187:233`, on-chain: `solana.rs:133:178`.

### Шаг 7 — Проверка

- Explorer: `https://explorer.solana.com/address/<AUTHORITY>?cluster=devnet`
- SQL: `SELECT * FROM token_operations ORDER BY id DESC LIMIT 5;`
- Метрики: `curl http://localhost:8080/metrics`

---

## 16. Частые вопросы

### Почему transfer подписывает authority, а не отправитель?

В `solana.rs` payer и signer для transfer — `self.authority` (`164:168:crates/service/src/solana.rs`). Это упрощённая модель “сервис управляет переводами”. В проде часто transfer подписывает владелец, а сервис только проверяет правила.

### Почему Create Mint не шлёт событие в Kafka?

В `create_mint` handler нет вызова `kafka.publish_json` — только `mint_to`, `transfer`, `burn`. См. сравнение `api.rs:78:113` vs `api.rs:152:161`.

### Где посмотреть pubkey authority при старте?

Лог в `main.rs:40:44` — поле `authority=...`.

### Сервис не в Docker — это нормально?

Да. Compose поднимает только Postgres/Kafka/мониторинг. Сам бинарь — `cargo run -p rwa-service` на Windows/Linux хосте.

### Что если Kafka/Postgres недоступны?

- Postgres: `create_mint` вернёт 503 (`ApiError::db`).  
- Kafka: ошибка публикации **игнорируется** (`let _ = state.kafka.publish_json(...)` в `api.rs:161`) — операция on-chain уже прошла, событие могло не уйти.

---

## Быстрая навигация “вопрос → файл”

| Вопрос | Открой файл:строки |
|--------|-------------------|
| Где все REST routes? | `crates/service/src/api.rs:26:33` |
| Как создаётся mint on-chain? | `crates/service/src/solana.rs:44:87` |
| Где gRPC контракт? | `crates/proto/proto/token_service.proto:5:54` |
| Где env-конфиг? | `crates/service/src/config.rs:13:25` |
| Схема БД? | `crates/migrations/liquibase/db.changelog.xml:8:53` |
| Kafka publish? | `crates/service/src/kafka.rs:28:40` |
| Docker сервисы? | `docker-compose.yml:1:77` |
| Старт приложения? | `crates/service/src/main.rs:23:87` |
| Локальный запуск Windows? | `docs/LOCAL_DEV_GUIDE.md` |
| Тесты Solana? | `crates/service/src/solana_tests.rs:1:80` |

---

*Документ сгенерирован по состоянию кода в репозитории RWA. При изменении API сверяй номера строк в IDE — они могут сдвинуться после правок.*
