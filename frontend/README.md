# RWA frontend

React/Vite клиент платформы. Состояние каталога, аккаунта, KYC, cash ledger, портфеля, сделок и заявок загружается с Rust API через `src/api.ts`. HTTP-запросы отправляют `X-Request-Id`, CSRF header и idempotency UUID для критических мутаций. Cookie-сессия не сохраняется в JavaScript storage.

## Локальная разработка

```sh
npm install
npm run dev
```

Vite запускается на `http://localhost:3000` и проксирует `/v1`, `/healthz`, `/readyz` на Rust API `http://localhost:8080`. Сначала запустите зависимости/сервис из `backend` через `docker compose up`.

## Docker

`Dockerfile` собирает Vite bundle и отдаёт его через Nginx на порту 3000. В backend Compose frontend и API находятся в одной сети, браузер использует same-origin Nginx reverse proxy. Для деплоя поставьте TLS reverse proxy перед frontend.

Режимы работы и ограничения учебного KYC/платёжного ledger описаны в `backend/README.md`.

## Тесты

```sh
npm test
npm run lint
npm run build
```

`npm test` запускает модульные проверки API-клиента и преобразований серверных данных: заголовки запросов, CSRF и идемпотентность, отображение активов и профилей, нормализацию HTTP-ошибок и сетевых сбоев. Эти проверки не требуют работающего бэкенда.
