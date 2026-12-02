use crate::db::Db;
use anyhow::Context;
use rdkafka::{
    producer::{FutureProducer, FutureRecord},
    ClientConfig,
};
use std::time::Duration;

#[derive(Clone)]
pub struct KafkaProducer {
    producer: FutureProducer,
    topic: String,
}

pub async fn run_outbox_worker(db: Db, kafka: KafkaProducer) {
    loop {
        if let Err(error) = publish_outbox_batch(&db, &kafka).await {
            tracing::warn!(%error, "outbox publish cycle failed");
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
}

async fn publish_outbox_batch(db: &Db, kafka: &KafkaProducer) -> anyhow::Result<()> {
    let mut tx = db.pool().begin().await?;
    let events = sqlx::query_as::<_, (i64, String, serde_json::Value)>(
        "SELECT id,event_key,payload FROM outbox_events WHERE published_at IS NULL ORDER BY created_at LIMIT 50 FOR UPDATE SKIP LOCKED",
    ).fetch_all(&mut *tx).await?;
    for (id, key, payload) in events {
        match kafka.publish_json(&key, &payload).await {
            Ok(()) => {
                sqlx::query(
                    "UPDATE outbox_events SET published_at=now(), attempts=attempts+1 WHERE id=$1",
                )
                .bind(id)
                .execute(&mut *tx)
                .await?;
            }
            Err(error) => {
                sqlx::query("UPDATE outbox_events SET attempts=attempts+1 WHERE id=$1")
                    .bind(id)
                    .execute(&mut *tx)
                    .await?;
                tracing::warn!(event_id=%id, %error, "failed to publish outbox event");
                break;
            }
        }
    }
    tx.commit().await?;
    Ok(())
}

impl KafkaProducer {
    pub fn new(brokers: &str, topic: &str, security_protocol: &str) -> anyhow::Result<Self> {
        let producer: FutureProducer = ClientConfig::new()
            .set("bootstrap.servers", brokers)
            .set("message.timeout.ms", "5000")
            .set("security.protocol", security_protocol)
            .create()
            .context("create kafka producer")?;

        Ok(Self {
            producer,
            topic: topic.to_string(),
        })
    }

    pub async fn publish_json(&self, key: &str, payload: &serde_json::Value) -> anyhow::Result<()> {
        let payload = serde_json::to_vec(payload).context("serialize kafka payload")?;
        self.producer
            .send(
                FutureRecord::to(&self.topic).key(key).payload(&payload),
                Duration::from_secs(5),
            )
            .await
            .map_err(|(e, _)| anyhow::anyhow!(e))?;
        Ok(())
    }
}
