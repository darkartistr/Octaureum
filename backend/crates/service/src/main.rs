mod api;
mod auth;
mod config;
mod db;
mod grpc;
mod kafka;
mod metrics;
mod platform;
mod solana;
#[cfg(test)]
mod solana_tests;

use anyhow::Context;
use axum::Router;
use config::Config;
use db::Db;
use kafka::KafkaProducer;
use metrics::Metrics;
use solana::SolanaTokenClient;
use std::net::SocketAddr;
use tokio::signal;
use tonic::transport::Server;
use tracing::{info, warn};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::from_default_env())
        .init();

    let cfg = Config::from_env();
    cfg.validate().context("invalid service configuration")?;
    let db = Db::connect(&cfg.database_url).await?;
    let metrics = Metrics::new()?;
    let kafka = KafkaProducer::new(
        &cfg.kafka_brokers,
        &cfg.kafka_topic_token_events,
        &cfg.kafka_security_protocol,
    )?;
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
        config: cfg.clone(),
    };
    tokio::spawn(kafka::run_outbox_worker(
        app_state.db.clone(),
        app_state.kafka.clone(),
    ));

    let http_addr: SocketAddr = cfg.http_addr.parse().context("HTTP_ADDR parse")?;
    let grpc_addr: SocketAddr = cfg.grpc_addr.parse().context("GRPC_ADDR parse")?;

    let http_app: Router = api::router(app_state.clone(), metrics.clone());

    let grpc_svc = grpc::TokenGrpcService::new(app_state.clone());
    let grpc_api_key = cfg.service_api_key.clone();

    let http_server = async move {
        info!(%http_addr, "http server listening");
        let listener = tokio::net::TcpListener::bind(http_addr).await?;
        axum::serve(listener, http_app)
            .with_graceful_shutdown(shutdown_signal())
            .await?;
        Ok::<(), anyhow::Error>(())
    };

    let grpc_server = async move {
        info!(%grpc_addr, "grpc server listening");
        Server::builder()
            .add_service(rwa_proto::rwa::token::v1::token_service_server::TokenServiceServer::with_interceptor(
                grpc_svc,
                move |request: tonic::Request<()>| {
                    let provided = request.metadata().get("authorization").and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("Bearer "));
                    if crate::auth::valid_service_key(provided, &grpc_api_key) { Ok(request) }
                    else { Err(tonic::Status::unauthenticated("service API credential required")) }
                },
            ))
            .serve_with_shutdown(grpc_addr, shutdown_signal())
            .await?;
        Ok::<(), anyhow::Error>(())
    };

    tokio::pin!(http_server);
    tokio::pin!(grpc_server);
    tokio::select! {
        result = &mut http_server => {
            result.context("HTTP server stopped")?;
            grpc_server.await.context("gRPC server stopped")?;
        }
        result = &mut grpc_server => {
            result.context("gRPC server stopped")?;
            http_server.await.context("HTTP server stopped")?;
        }
    }

    Ok(())
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        let _ = signal::unix::signal(signal::unix::SignalKind::terminate())
            .expect("install SIGTERM handler")
            .recv()
            .await;
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => { warn!("Ctrl-C received"); },
        _ = terminate => {},
    }
}
