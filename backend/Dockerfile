FROM rust:1.88-bookworm AS builder
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends cmake perl pkg-config libssl-dev build-essential && rm -rf /var/lib/apt/lists/*
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
COPY onchain ./onchain
RUN cargo build --release -p rwa-service --features kafka-tls

FROM debian:bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl libssl3 && rm -rf /var/lib/apt/lists/* && useradd --system --uid 10001 --create-home rwa
WORKDIR /app
COPY --from=builder /app/target/release/rwa-service /usr/local/bin/rwa-service
USER rwa
EXPOSE 8080 9090
ENTRYPOINT ["/usr/local/bin/rwa-service"]
