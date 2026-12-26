use std::{collections::HashMap, sync::Arc, time::Duration};

use tokio::{sync::Mutex, time::Instant};

use uuid::Uuid;

#[derive(Clone)]
pub struct PairingService {
    sessions: Arc<Mutex<HashMap<String, Instant>>>,
}

impl PairingService {
    pub fn new() -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub async fn create_session(&self) -> String {
        let token = Uuid::new_v4().to_string();

        self.sessions
            .lock()
            .await
            .insert(token.clone(), Instant::now() + Duration::from_secs(120));

        token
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
