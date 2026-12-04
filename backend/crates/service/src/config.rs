use anyhow::Context;

#[derive(Clone, Debug)]
pub struct Config {
    pub http_addr: String,
    pub grpc_addr: String,
    pub solana_rpc_url: String,
    pub solana_commitment: String,
    pub solana_cluster: String,
    pub solana_keypair_path: String,
    pub database_url: String,
    pub kafka_brokers: String,
    pub kafka_topic_token_events: String,
    pub kafka_security_protocol: String,
    pub app_origin: String,
    pub auth_domain: String,
    pub session_cookie_secure: bool,
    pub session_ttl_hours: i64,
    pub service_api_key: String,
    pub admin_api_key: String,
    pub app_env: String,
}

impl Config {
    pub fn from_env() -> Self {
        Self {
            http_addr: env("HTTP_ADDR", "0.0.0.0:8080"),
            grpc_addr: env("GRPC_ADDR", "0.0.0.0:9090"),
            solana_rpc_url: env("SOLANA_RPC_URL", "https://api.devnet.solana.com"),
            solana_commitment: env("SOLANA_COMMITMENT", "confirmed"),
            solana_cluster: env("SOLANA_CLUSTER", "devnet"),
            solana_keypair_path: env("SOLANA_KEYPAIR_PATH", "./secrets/authority.json"),
            database_url: env("DATABASE_URL", "postgres://rwa:rwa@localhost:5432/rwa"),
            kafka_brokers: env("KAFKA_BROKERS", "localhost:9092"),
            kafka_topic_token_events: env("KAFKA_TOPIC_TOKEN_EVENTS", "rwa.token.events.v1"),
            kafka_security_protocol: env("KAFKA_SECURITY_PROTOCOL", "plaintext"),
            app_origin: env("APP_ORIGIN", "http://localhost:3000"),
            auth_domain: env("AUTH_DOMAIN", "localhost"),
            session_cookie_secure: env("SESSION_COOKIE_SECURE", "false") == "true",
            session_ttl_hours: env("SESSION_TTL_HOURS", "12")
                .parse()
                .unwrap_or(12)
                .clamp(1, 168),
            service_api_key: env("SERVICE_API_KEY", ""),
            admin_api_key: env("ADMIN_API_KEY", ""),
            app_env: env("APP_ENV", "development"),
        }
    }

    pub fn validate(&self) -> anyhow::Result<()> {
        let origin =
            url::Url::parse(&self.app_origin).context("APP_ORIGIN must be an absolute URL")?;
        anyhow::ensure!(
            origin.host_str().is_some()
                && origin.path() == "/"
                && origin.query().is_none()
                && origin.fragment().is_none(),
            "APP_ORIGIN must contain only scheme and host"
        );
        anyhow::ensure!(
            self.auth_domain == origin.host_str().unwrap_or_default(),
            "AUTH_DOMAIN must match APP_ORIGIN host"
        );
        anyhow::ensure!(
            matches!(
                self.solana_commitment.as_str(),
                "processed" | "confirmed" | "finalized"
            ),
            "SOLANA_COMMITMENT must be processed, confirmed, or finalized"
        );
        anyhow::ensure!(
            matches!(
                self.solana_cluster.as_str(),
                "devnet" | "testnet" | "mainnet-beta"
            ),
            "SOLANA_CLUSTER must be devnet, testnet, or mainnet-beta"
        );
        anyhow::ensure!(
            matches!(self.kafka_security_protocol.as_str(), "plaintext" | "ssl"),
            "KAFKA_SECURITY_PROTOCOL must be plaintext or ssl"
        );
        anyhow::ensure!(
            matches!(self.app_env.as_str(), "development" | "test" | "production"),
            "APP_ENV must be development, test, or production"
        );
        if self.app_env == "production" {
            anyhow::ensure!(
                origin.scheme() == "https" && self.session_cookie_secure,
                "production requires HTTPS APP_ORIGIN and Secure cookies"
            );
            anyhow::ensure!(
                self.service_api_key.len() >= 32,
                "production requires SERVICE_API_KEY of at least 32 characters"
            );
            anyhow::ensure!(
                self.admin_api_key.len() >= 32,
                "production requires ADMIN_API_KEY of at least 32 characters"
            );
            anyhow::ensure!(
                self.solana_rpc_url.starts_with("https://"),
                "production requires an HTTPS Solana RPC endpoint"
            );
            anyhow::ensure!(self.kafka_security_protocol == "ssl", "production requires KAFKA_SECURITY_PROTOCOL=ssl and a build with --features kafka-tls");
        }
        Ok(())
    }
}

fn env(key: &str, default: &str) -> String {
    std::env::var(key).unwrap_or_else(|_| default.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn development_config() -> Config {
        Config {
            http_addr: "127.0.0.1:8080".into(),
            grpc_addr: "127.0.0.1:9090".into(),
            solana_rpc_url: "https://api.devnet.solana.com".into(),
            solana_commitment: "confirmed".into(),
            solana_cluster: "devnet".into(),
            solana_keypair_path: "test-keypair.json".into(),
            database_url: "postgres://localhost/rwa".into(),
            kafka_brokers: "localhost:9092".into(),
            kafka_topic_token_events: "rwa.token.events.v1".into(),
            kafka_security_protocol: "plaintext".into(),
            app_origin: "http://localhost:3000".into(),
            auth_domain: "localhost".into(),
            session_cookie_secure: false,
            session_ttl_hours: 12,
            service_api_key: String::new(),
            admin_api_key: String::new(),
            app_env: "development".into(),
        }
    }

    #[test]
    fn valid_development_configuration_passes() {
        assert!(development_config().validate().is_ok());
    }

    #[test]
    fn origin_must_be_origin_only_and_match_auth_domain() {
        let mut config = development_config();
        config.app_origin = "http://localhost:3000/app".into();
        assert!(config.validate().is_err());
        let mut config = development_config();
        config.auth_domain = "example.com".into();
        assert!(config.validate().is_err());
    }

    #[test]
    fn unsupported_environment_and_protocols_are_rejected() {
        let mut config = development_config();
        config.app_env = "staging".into();
        assert!(config.validate().is_err());
        let mut config = development_config();
        config.kafka_security_protocol = "sasl_plaintext".into();
        assert!(config.validate().is_err());
        let mut config = development_config();
        config.solana_commitment = "unknown".into();
        assert!(config.validate().is_err());
    }

    #[test]
    fn production_requires_https_secure_cookies_strong_keys_and_ssl_kafka() {
        let mut config = development_config();
        config.app_env = "production".into();
        assert!(config.validate().is_err());
        config.app_origin = "https://rwa.example.com".into();
        config.auth_domain = "rwa.example.com".into();
        config.session_cookie_secure = true;
        config.service_api_key = "s".repeat(32);
        config.admin_api_key = "a".repeat(32);
        config.kafka_security_protocol = "ssl".into();
        assert!(config.validate().is_ok());
    }

    #[test]
    fn processed_commitment_is_supported() {
        let mut config = development_config();
        config.solana_commitment = "processed".into();
        assert!(config.validate().is_ok());
    }

    #[test]
    fn finalized_commitment_is_supported() {
        let mut config = development_config();
        config.solana_commitment = "finalized".into();
        assert!(config.validate().is_ok());
    }

    #[test]
    fn unsupported_commitment_is_rejected() {
        let mut config = development_config();
        config.solana_commitment = "recent".into();
        assert!(config.validate().is_err());
    }

    #[test]
    fn testnet_cluster_is_supported() {
        let mut config = development_config();
        config.solana_cluster = "testnet".into();
        assert!(config.validate().is_ok());
    }

    #[test]
    fn mainnet_cluster_is_supported() {
        let mut config = development_config();
        config.solana_cluster = "mainnet-beta".into();
        assert!(config.validate().is_ok());
    }

    #[test]
    fn unsupported_cluster_is_rejected() {
        let mut config = development_config();
        config.solana_cluster = "localnet".into();
        assert!(config.validate().is_err());
    }

    #[test]
    fn ssl_kafka_protocol_is_supported_outside_production() {
        let mut config = development_config();
        config.kafka_security_protocol = "ssl".into();
        assert!(config.validate().is_ok());
    }

    #[test]
    fn unsupported_kafka_protocol_is_rejected() {
        let mut config = development_config();
        config.kafka_security_protocol = "sasl_ssl".into();
        assert!(config.validate().is_err());
    }

    #[test]
    fn origin_with_a_path_is_rejected() {
        let mut config = development_config();
        config.app_origin = "http://localhost/app".into();
        assert!(config.validate().is_err());
    }

    #[test]
    fn origin_with_a_query_is_rejected() {
        let mut config = development_config();
        config.app_origin = "http://localhost?mode=test".into();
        assert!(config.validate().is_err());
    }

    #[test]
    fn origin_with_a_fragment_is_rejected() {
        let mut config = development_config();
        config.app_origin = "http://localhost#section".into();
        assert!(config.validate().is_err());
    }

    #[test]
    fn production_configuration_accepts_secure_services() {
        let mut config = development_config();
        config.app_env = "production".into();
        config.app_origin = "https://rwa.example.com".into();
        config.auth_domain = "rwa.example.com".into();
        config.session_cookie_secure = true;
        config.service_api_key = "s".repeat(32);
        config.admin_api_key = "a".repeat(32);
        config.solana_rpc_url = "https://rpc.example.com".into();
        config.kafka_security_protocol = "ssl".into();
        assert!(config.validate().is_ok());
    }

    #[test]
    fn production_configuration_rejects_an_http_solana_rpc_url() {
        let mut config = development_config();
        config.app_env = "production".into();
        config.app_origin = "https://rwa.example.com".into();
        config.auth_domain = "rwa.example.com".into();
        config.session_cookie_secure = true;
        config.service_api_key = "s".repeat(32);
        config.admin_api_key = "a".repeat(32);
        config.kafka_security_protocol = "ssl".into();
        config.solana_rpc_url = "http://rpc.example.com".into();
        assert!(config.validate().is_err());
    }
}
