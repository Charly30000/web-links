mod http;
mod store;

use std::{env, error::Error, path::PathBuf};

use store::Store;
use tokio::net::TcpListener;

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<(), Box<dyn Error>> {
    let address = env::var("WEB_LINKS_ADDR").unwrap_or_else(|_| {
        let host = env::var("WEB_LINKS_BIND").unwrap_or_else(|_| "127.0.0.1".into());
        let port = env::var("WEB_LINKS_PORT").unwrap_or_else(|_| "3000".into());
        format!("{host}:{port}")
    });
    let data_dir = env::var_os("WEB_LINKS_DATA_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("./data"));

    let store = Store::open(data_dir).await?;
    let listener = TcpListener::bind(address).await?;
    println!("Web Links disponible en http://{}", listener.local_addr()?);
    axum::serve(listener, http::router(store))
        .with_graceful_shutdown(shutdown())
        .await?;
    Ok(())
}

async fn shutdown() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};

        if let Ok(mut terminate) = signal(SignalKind::terminate()) {
            tokio::select! {
                _ = terminate.recv() => {},
                _ = tokio::signal::ctrl_c() => {},
            }
            return;
        }
    }

    let _ = tokio::signal::ctrl_c().await;
}
