# Локальный запуск RWA: Docker → Solana → сервис → тесты

Пошаговая шпаргалка для **Windows (PowerShell)**.  
Проверено на devnet Solana.

---

## 0. Что нужно заранее

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) — запущен
- [Rust](https://rustup.rs/) + `cargo`
- [OpenSSL Win64](https://slproweb.com/products/Win32OpenSSL.html) — для сборки `rdkafka` / `openssl-sys`
- [Solana CLI](https://docs.solanalabs.com/cli/install) — для баланса и faucet (опционально WSL)

---

## 1. Поднять Docker (Postgres, Kafka, Prometheus, Grafana, Liquibase)

```powershell
cd D:\RWA
docker compose up -d
docker compose ps
```

Дождись, пока `postgres` healthy и контейнер `liquibase` отработает (миграции БД).

| Сервис      | Порт  |
|-------------|-------|
| PostgreSQL  | 5432  |
| Kafka       | 9092  |
| Prometheus  | 9091  |
| Grafana     | 3000  (логин `admin` / `admin`) |

---

## 2. Ключ Solana (authority)

Файл по умолчанию: `D:\RWA\secrets\authority.json`

Если ключа ещё нет:

```powershell
mkdir D:\RWA\secrets -Force
solana-keygen new -o D:\RWA\secrets\authority.json --no-bip39-passphrase
```

Узнать публичный адрес:

```powershell
solana config set --url devnet
solana-keygen pubkey D:\RWA\secrets\authority.json
```

Сохрани этот адрес — на него нужно получить SOL.

---

## 3. Получить тестовые SOL (devnet)

### Вариант A — веб-faucet (рекомендуется)

1. Открой https://faucet.solana.com  
2. Выбери сеть **Devnet**  
3. Вставь pubkey из шага 2  
4. Запроси SOL (1–2 раза, чтобы было **≥ 3–5 SOL**)

### Вариант B — CLI (если faucet через RPC не заблокирован)

```powershell
solana config set --url devnet
solana airdrop 2 D:\RWA\secrets\authority.json
```

Проверка баланса:

```powershell
solana balance D:\RWA\secrets\authority.json
```

Для интеграционных тестов нужно **не меньше ~2 SOL** на этом же кошельке.

> **Важно:** SOL на другом адресе не подойдут. Тесты и сервис используют именно `secrets\authority.json`.

---

## 4. Переменные окружения (сборка + Solana + БД)

Выполни в **том же** окне PowerShell перед `cargo run` / `cargo test`:

```powershell
cd D:\RWA

# Сборка на Windows (OpenSSL + статический rdkafka)
$env:RDKAFKA_SYS_STATIC = "1"
$env:OPENSSL_DIR = "C:\Program Files\OpenSSL-Win64"
$env:OPENSSL_LIB_DIR = "C:\Program Files\OpenSSL-Win64\lib\VC\x64\MD"
$env:OPENSSL_INCLUDE_DIR = "C:\Program Files\OpenSSL-Win64\include"
$env:OPENSSL_NO_VENDOR = "1"

# Solana
$env:SOLANA_RPC_URL = "https://api.devnet.solana.com"
$env:SOLANA_COMMITMENT = "confirmed"
$env:SOLANA_KEYPAIR_PATH = "D:\RWA\secrets\authority.json"

# Для тестов (тот же keypair)
$env:SOLANA_TEST_KEYPAIR_PATH = "D:\RWA\secrets\authority.json"

# Off-chain инфраструктура
$env:DATABASE_URL = "postgres://rwa:rwa@localhost:5432/rwa"
$env:KAFKA_BROKERS = "localhost:9092"
$env:KAFKA_TOPIC_TOKEN_EVENTS = "rwa.token.events.v1"

# Адреса API (по умолчанию можно не задавать)
$env:HTTP_ADDR = "0.0.0.0:8080"
$env:GRPC_ADDR = "0.0.0.0:9090"

# Логи (опционально)
$env:RUST_LOG = "debug"
```

### WSL / Ubuntu (только Solana CLI)

Пути Windows **не работают** в bash. Используй:

```bash
cd /mnt/d/RWA
solana config set --url devnet
solana-keygen pubkey ./secrets/authority.json
solana balance ./secrets/authority.json
```

Сборку `cargo` в WSL на `/mnt/d/RWA` лучше **не** использовать (медленно, ошибки `rdkafka`).  
**Тесты и сервис запускай в PowerShell** (см. выше).

---

## 5. Запустить микросервис

**Терминал 1** — сервис (оставь работать):

```powershell
cd D:\RWA
# переменные из раздела 4

cargo run -p rwa-service
```

В логах должно появиться:

```text
solana client ready authority=<ваш_pubkey> rpc=https://api.devnet.solana.com
http server listening ...
grpc server listening ...
```

Проверка:

```powershell
curl http://localhost:8080/healthz
curl http://localhost:8080/metrics
```

### Примеры REST API

```powershell
# Создать mint (decimals=6)
curl -X POST http://localhost:8080/v1/mints `
  -H "Content-Type: application/json" `
  -d '{"decimals":6}'

# Mint to (подставь mint и recipient из ответа выше)
curl -X POST http://localhost:8080/v1/mint_to `
  -H "Content-Type: application/json" `
  -d '{"mint":"<MINT_PUBKEY>","recipient":"<RECIPIENT_PUBKEY>","amount":100}'
```

Подписи транзакций из API также пишутся в PostgreSQL (`token_operations`).

---

## 6. Запустить все Solana-тесты

**Терминал 2** — отдельное окно PowerShell (сервис в первом можно не останавливать):

```powershell
cd D:\RWA
# переменные из раздела 4 (обязательно SOLANA_RPC_URL и SOLANA_TEST_KEYPAIR_PATH)

cargo test -p rwa-service -- --ignored --test-threads=1
```

Ожидаемый результат:

```text
test result: ok. 15 passed; 0 failed
```

### Один тест

```powershell
cargo test -p rwa-service mint_to_creates_associated_account -- --ignored --test-threads=1
```

### Список всех 15 тестов

| Тест |
|------|
| `mint_to_creates_associated_account` |
| `mint_to_writes_requested_amount` |
| `mint_to_accumulates_on_repeat_calls` |
| `mint_to_zero_amount_keeps_balance_zero` |
| `mint_to_fails_for_unknown_mint` |
| `transfer_moves_requested_amount` |
| `transfer_creates_recipient_ata` |
| `transfer_zero_amount_does_not_change_balances` |
| `transfer_fails_with_wrong_sender_owner` |
| `transfer_fails_when_amount_exceeds_balance` |
| `burn_reduces_balance` |
| `burn_zero_amount_keeps_balance` |
| `burn_fails_with_wrong_owner` |
| `burn_fails_when_amount_exceeds_balance` |
| `burn_after_transfer_updates_sender_balance` |

---

## 7. Где смотреть транзакции в блокчейне

### Solana Explorer (devnet)

1. https://explorer.solana.com  
2. Переключи кластер на **Devnet**  
3. Поиск по адресу authority:

```text
https://explorer.solana.com/address/<ВАШ_PUBKEY>?cluster=devnet
```

4. Вкладка с историей транзакций — все операции от тестов и от API.

Одна транзакция по подписи:

```text
https://explorer.solana.com/tx/<SIGNATURE>?cluster=devnet
```

### Альтернативы

| Сайт | URL |
|------|-----|
| Solana Explorer | https://explorer.solana.com/?cluster=devnet |
| Solana FM | https://solana.fm/?cluster=devnet-qn1 |
| Solscan | https://solscan.io/?cluster=devnet |

### CLI — последние транзакции

```powershell
solana config set --url devnet
solana transaction-history <ВАШ_PUBKEY> --limit 25
```

---

## 8. Мониторинг (Docker)

| Что | URL |
|-----|-----|
| Grafana | http://localhost:3000 (`admin` / `admin`) |
| Prometheus | http://localhost:9091 |
| Метрики сервиса | http://localhost:8080/metrics |

---

## 9. Частые проблемы

| Симптом | Решение |
|---------|---------|
| `request authority airdrop` / rate limit | На `authority.json` < 2 SOL → faucet https://faucet.solana.com (devnet) |
| 5 SOL на другом кошельке | Пополни адрес из `solana-keygen pubkey secrets\authority.json` |
| Docker: pipe not found | Запусти Docker Desktop |
| Пересборка в WSL очень долгая | Тесты только в **PowerShell** на `D:\RWA` |
| `$env:OPENSSL_*` в Ubuntu | Не работает — это только Windows |
| Тесты не запускаются | Нужен флаг `--ignored` |
| В Explorer пусто | Проверь кластер **Devnet**, не Mainnet |

---

## 10. Быстрый чеклист

```text
[ ] docker compose up -d
[ ] solana balance authority.json ≥ 2 SOL (devnet)
[ ] export OPENSSL + SOLANA + DATABASE_URL + KAFKA
[ ] cargo run -p rwa-service          (терминал 1)
[ ] cargo test -p rwa-service -- --ignored --test-threads=1   (терминал 2)
[ ] explorer.solana.com → Devnet → адрес authority
```

---

*Документ: локальная разработка RWA, devnet Solana, Windows PowerShell.*
