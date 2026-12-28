use std::{
    collections::{HashMap, HashSet},
    sync::Arc,
    time::Duration,
};

use tokio::{
    sync::{Mutex, Notify},
    time::Instant,
};

use uuid::Uuid;

/// How long a QR code can be used. The desktop screen is told, so it only lives here.
pub const SESSION_TTL: Duration = Duration::from_secs(120);

#[derive(Clone)]
pub struct PairingService {
    sessions: Arc<Mutex<HashMap<String, Instant>>>,
    /// Access tokens of the paired devices. In memory: a restart means pairing again.
    devices: Arc<Mutex<HashSet<String>>>,
    paired: Arc<Notify>,
}

impl PairingService {
    pub fn new() -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
            devices: Arc::default(),
            paired: Arc::default(),
        }
    }

    pub async fn create_session(&self) -> String {
        let token = Uuid::new_v4().to_string();

        let now = Instant::now();
        let mut sessions = self.sessions.lock().await;
        // The screen renews its code on its own: drop the ones nobody scanned.
        sessions.retain(|_, expiration| *expiration > now);
        sessions.insert(token.clone(), now + SESSION_TTL);

        token
    }

    pub async fn register_device(&self) -> String {
        let token = Uuid::new_v4().to_string();
        self.devices.lock().await.insert(token.clone());
        self.paired.notify_one();
        token
    }

    /// Resolves once a phone has just been paired, which also means its QR code is used up.
    pub async fn next_pairing(&self) {
        self.paired.notified().await;
    }

    pub async fn is_paired(&self, token: &str) -> bool {
        self.devices.lock().await.contains(token)
    }

    pub async fn validate_session(&self, token: &str) -> bool {
        let mut sessions = self.sessions.lock().await;

        match sessions.remove(token) {
            Some(expiration) => expiration > Instant::now(),
            None => false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn tells_when_a_device_is_paired() {
        let pairing = PairingService::new();
        pairing.register_device().await;
        tokio::time::timeout(Duration::from_secs(1), pairing.next_pairing())
            .await
            .expect("the screen is told");
    }

    #[tokio::test(start_paused = true)]
    async fn a_token_expires_after_two_minutes() {
        let pairing = PairingService::new();
        let (early, late) = (
            pairing.create_session().await,
            pairing.create_session().await,
        );
        tokio::time::advance(Duration::from_secs(119)).await;
        assert!(pairing.validate_session(&early).await);
        tokio::time::advance(Duration::from_secs(2)).await;
        assert!(!pairing.validate_session(&late).await);
    }
}
