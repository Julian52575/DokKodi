//! The actual HTTPS request of a plugin, after every rule of `net.rs` has been applied.

use std::{net::ToSocketAddrs, time::Duration};

use super::{net, reqwest};

/// A client that only reaches the checked address of `target`, ready for a timeout.
///
/// In order: https only, without credentials; the host is a DNS name from `allowed`; every address it
/// resolves to is public (no NAS, router, localhost); the client connects to the address we checked
/// (no second lookup that could answer differently) and follows no redirect.
pub async fn pinned_client(
    target: &reqwest::Url,
    allowed: &[String],
) -> Result<reqwest::ClientBuilder, String> {
    if !target.username().is_empty() || target.password().is_some() {
        return Err("identifiants dans l'adresse interdits".into());
    }
    let host = target.host_str().ok_or("hôte manquant")?.to_string();
    net::check_target(target.scheme(), &host, allowed)?;
    let port = target.port_or_known_default().unwrap_or(443);

    let name = host.clone();
    let addrs = tauri_runtime_block(move || {
        (name.as_str(), port)
            .to_socket_addrs()
            .map(Iterator::collect::<Vec<_>>)
    })
    .await?
    .map_err(|e| format!("hôte introuvable : {e}"))?;
    let addr = net::pick_public_addr(&addrs)?;

    Ok(reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("DokKodi/0.1 (plugin runtime)")
        .resolve(&host, addr))
}

/// `image == false`: returns the body as text. `image == true`: returns a `data:` URI.
///
/// On top of the rules of `pinned_client`: 10 s; the body is cut at `max` bytes while downloading.
pub async fn get(url: &str, allowed: &[String], image: bool, max: usize) -> Result<String, String> {
    let target = reqwest::Url::parse(url).map_err(|e| e.to_string())?;
    let client = pinned_client(&target, allowed)
        .await?
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| e.to_string())?;
    let mut res = client.get(target).send().await.map_err(|e| e.to_string())?;

    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status().as_u16()));
    }
    if res.content_length().is_some_and(|l| l > max as u64) {
        return Err("réponse trop volumineuse".into());
    }
    let mime = if image {
        let header = res
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok());
        Some(net::image_type(header.unwrap_or_default()).ok_or("ce n'est pas une image acceptée")?)
    } else {
        None
    };

    let mut body = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|e| e.to_string())? {
        net::push_capped(&mut body, &chunk, max)?;
    }
    Ok(match mime {
        Some(m) => format!("data:{m};base64,{}", net::base64(&body)),
        None => String::from_utf8_lossy(&body).into_owned(),
    })
}

/// Runs a blocking call (DNS lookup) off the async executor.
async fn tauri_runtime_block<T: Send + 'static>(
    f: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
    super::spawn_blocking(f).await
}

#[cfg(test)]
mod tests {
    use super::get;

    #[tokio::test]
    async fn refuses_a_bad_target_before_any_request() {
        let allowed = ["example.com".to_owned(), "localhost".to_owned()];
        for url in [
            "not a url",
            "http://example.com/",
            "https://user:secret@example.com/",
            "https://other.example.org/",
            "https://127.0.0.1/",
            "https://localhost/",
        ] {
            assert!(get(url, &allowed, false, 10).await.is_err(), "{url}");
        }
    }
}
