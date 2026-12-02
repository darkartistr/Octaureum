# RWA Coursework Platform

Учебный RWA-маркетплейс: React-клиент, Rust HTTP/gRPC API, PostgreSQL, Kafka и мониторинг. Пользовательские криптокошельки не подключаются. Вход выполняется по email и паролю; в локальном режиме расчёты идут через демонстрационный внутренний USD-ledger.

## Запуск всего проекта

Требуются Docker Desktop с Linux Engine и доступ к реестрам Docker/NPM при первой сборке. Файл `backend/.env.example` можно скопировать в `backend/.env`; для локального запуска достаточно значений по умолчанию. `SERVICE_API_KEY` и `ADMIN_API_KEY` нужны только для внутренних/административных API. Не передавайте их браузеру.

Из каталога `backend`:

```sh
docker compose up --build
```

Откройте frontend на `http://localhost:3000`. Он проксирует `/v1` к Rust-сервису в том же Compose network. REST API доступен через браузер по тому же origin; backend отдельно слушает HTTP `8080` и gRPC `9090`. PostgreSQL — `5432`, Kafka — `9092`, Prometheus — `9091`, Grafana — `3001`.

Compose поднимает PostgreSQL, Liquibase, Kafka/Zookeeper, создаёт `rwa.token.events.v1` с тремя партициями, запускает Rust API и Nginx frontend. Локальная конфигурация Liquibase использует `LIQUIBASE_CONTEXTS=demo`: она добавляет по одному примеру актива в каждую из семи категорий. Для production миграций выставить `LIQUIBASE_CONTEXTS=production`, чтобы пропустить демонстрационные данные.

## Учётная запись и учебные сценарии

1. Зарегистрируйтесь через форму на главной странице. Пароль хранится как PBKDF2-SHA256 hash, сессия выдаётся в HttpOnly cookie, CSRF защищён double-submit cookie.
2. В `APP_ENV=development` новый аккаунт получает начальный тестовый баланс `$250,000`. Внешняя платёжная система не вызывается.
3. Учебная KYC-форма сохраняет только тип субъекта и двухбуквенный код страны. В dev-режиме проверка помечается как симулированная и публикуется как outbox/Kafka событие. В production заявка остаётся на ручной проверке.
4. После KYC можно покупать активы первичного предложения, выставлять принадлежащие доли на продажу, покупать/отменять вторичные заявки, редактировать профиль и создавать новые активы. В dev новые активы автоматически становятся доступными, а в production уходят в ручную проверку.
5. Пополнение разрешено только в development и является тестовым ledger-credit (до `$50,000` за запрос). В production endpoint закрыт до подключения реального платёжного провайдера.

Покупка в этом coursework-профиле атомарно меняет балансы, позиции, ордера и сделки в PostgreSQL. Это демонстрационный оффчейн ledger, не перевод денег и не юридически исполнимая сделка. Он включён для проверки бизнес-потоков без подключения кошелька/платёжного провайдера.

## Реализовано

- Email/password регистрация и вход; PBKDF2-SHA256, серверные сессии, HttpOnly/SameSite cookie, CSRF, logout.
- Server-backed каталог, категории, профили с серверной фильтрацией приватных полей, cash balance, позиции, сделки и заявки.
- Покупка первичного выпуска и исполнение вторичной заявки внутри одной транзакции PostgreSQL с `FOR UPDATE`, idempotency keys, ledger и audit log.
- KYC coursework flow, создание активов с семью типизированными наборами полей, профиль/настройки приватности.
- Transactional outbox PostgreSQL -> Kafka; события по торговле, KYC, sandbox-credit и публикации активов. Браузер потребляет обновления только через SSE (`Last-Event-ID`), напрямую к Kafka не подключается.
- REST контракт OpenAPI, HTTP/gRPC token service (привилегированные операции только с service key), liveness/readiness, Prometheus и Grafana.
- Два отдельных Dockerfile: `backend/Dockerfile` и `frontend/Dockerfile`.

## Важные ограничения

Демо-покупки и пополнения не связаны с банком, фиатным шлюзом, эскроу или сетью Solana. Пользовательских криптокошельков нет. Текущие KYC и auto-approval активов в development — учебная симуляция; нет загрузки и шифрования документов, внешнего AML/KYC-провайдера и production approval console. Solana token service остаётся внутренним сервисом и не вызывается пользовательским браузером. Нет indexer/webhook, RPC failover, Redis-backed rate limit, distributed locks или production alerts.

Не используйте development `.env`, seed-активы, тестовый баланс, пароли или admin/service keys на публичном production deployment. Реальные деньги и соответствие финансовому регулированию требуют платёжного провайдера, хранения KYC-документов, формальной проверки и операционных процедур.

## Проверки и мониторинг

- `GET /healthz` — liveness; `GET /readyz` — соединение с PostgreSQL; `GET /metrics` — метрики Prometheus.
- `backend/docs/openapi.yaml` — REST API контракт.
- `backend/ops/prometheus/prometheus.yml` — scrape-конфигурация.
- Grafana provisioning расположен в `backend/ops/grafana`.

## Тесты

Запуск автоматических unit-тестов Rust-сервиса:

```sh
cargo test -p rwa-service --bin rwa-service
```

Набор проверяет нормализацию email, требования к паролю, хеширование и проверку пароля, разбор cookie, ключи доступа, валидацию семи категорий актива, числовые ограничения и правила конфигурации. В `solana_tests.rs` также есть интеграционные проверки, помеченные `ignored`: они требуют доступного локального валидатора или тестового RPC и запускаются отдельно через `cargo test -p rwa-service --bin rwa-service -- --ignored`.

Тесты REST-операций с PostgreSQL и Kafka требуют запущенных контейнеров; отдельный unit-набор не подменяет интеграционную проверку полной инфраструктуры.

Production требует HTTPS перед frontend/API, `APP_ENV=production`, `LIQUIBASE_CONTEXTS=production`, `APP_ORIGIN` с HTTPS, `SESSION_COOKIE_SECURE=true`, отдельные сильные service/admin secrets, SSL Kafka и HTTPS RPC. Смена APP_ORIGIN должна совпадать с reverse-proxy/public origin.
