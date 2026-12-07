use std::io;

use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Multipart, Path, State, multipart::MultipartError},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    middleware,
    response::{IntoResponse, Response},
    routing::get,
};
use imagesize::ImageType;
use serde::{Deserialize, Deserializer};
use serde_json::json;
use url::Url;
use uuid::Uuid;

use crate::store::{Catalog, GroupChange, IconChange, IconFormat, Link, LinkInput, Store, StoreError, UrlKind};

const MAX_ICON_BYTES: usize = 512 * 1024;
const MAX_ICON_EDGE: usize = 2048;

pub fn router(store: Store) -> Router {
    Router::new()
        .route("/", get(|| async { asset("text/html; charset=utf-8", include_str!("../public/index.html")) }))
        .route("/styles.css", get(|| async { asset("text/css; charset=utf-8", include_str!("../public/styles.css")) }))
        .route("/theme.js", get(|| async { asset("text/javascript; charset=utf-8", include_str!("../public/theme.js")) }))
        .route("/app.js", get(|| async { asset("text/javascript; charset=utf-8", include_str!("../public/app.js")) }))
        .route("/reorder.js", get(|| async { asset("text/javascript; charset=utf-8", include_str!("../public/reorder.js")) }))
        .route("/assets/{name}", get(icon_asset))
        .route("/api/catalog", get(get_catalog))
        .route("/api/groups", axum::routing::post(create_group))
        .route("/api/groups/{id}", axum::routing::put(update_group).delete(delete_group))
        .route("/api/groups/{id}/position", axum::routing::put(move_group))
        .route("/api/links", get(list_links).post(create_link))
        .route("/api/links/{id}", axum::routing::put(update_link).delete(delete_link))
        .route("/api/links/{id}/position", axum::routing::put(move_link))
        .route("/icons/{id}/{format}", get(get_icon))
        .layer(DefaultBodyLimit::max(MAX_ICON_BYTES + 16 * 1024))
        .layer(middleware::map_response(safety_headers))
        .with_state(store)
}

fn asset(content_type: &'static str, text: &'static str) -> Response {
    ([(header::CONTENT_TYPE, content_type), (header::CACHE_CONTROL, "no-cache")], text).into_response()
}

async fn icon_asset(Path(name): Path<String>) -> Response {
    let svg = match name.as_str() {
        "arrow-up-right.svg" => include_str!("../public/assets/arrow-up-right.svg"),
        "chevron-right.svg" => include_str!("../public/assets/chevron-right.svg"),
        "close.svg" => include_str!("../public/assets/close.svg"),
        "edit.svg" => include_str!("../public/assets/edit.svg"),
        "favicon.svg" => include_str!("../public/assets/favicon.svg"),
        "grip.svg" => include_str!("../public/assets/grip.svg"),
        "link.svg" => include_str!("../public/assets/link.svg"),
        "moon.svg" => include_str!("../public/assets/moon.svg"),
        "plus.svg" => include_str!("../public/assets/plus.svg"),
        "sun.svg" => include_str!("../public/assets/sun.svg"),
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    asset("image/svg+xml", svg)
}

async fn safety_headers(mut response: Response) -> Response {
    let headers = response.headers_mut();
    headers.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    headers.insert(header::REFERRER_POLICY, HeaderValue::from_static("no-referrer"));
    headers.insert(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static(
        "default-src 'self'; img-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    ));
    response
}

async fn list_links(State(store): State<Store>) -> impl IntoResponse {
    ([(header::CACHE_CONTROL, "no-store")], Json(store.list().await))
}

async fn get_catalog(State(store): State<Store>) -> impl IntoResponse {
    ([(header::CACHE_CONTROL, "no-store")], Json(store.catalog().await))
}

#[derive(Deserialize)]
struct GroupInput {
    name: String,
}

impl GroupInput {
    fn validated_name(&self) -> Result<String, ApiError> {
        let name = self.name.trim();
        if name.is_empty() || name.chars().count() > 80 || name.chars().any(char::is_control) {
            return Err(ApiError(StatusCode::BAD_REQUEST, "Introduce un nombre de grupo de entre 1 y 80 caracteres."));
        }
        Ok(name.into())
    }
}

async fn create_group(
    State(store): State<Store>,
    headers: HeaderMap,
    Json(input): Json<GroupInput>,
) -> Result<(StatusCode, Json<Catalog>), ApiError> {
    require_edit_header(&headers)?;
    let catalog = store.save_group(None, input.validated_name()?).await?;
    Ok((StatusCode::CREATED, Json(catalog)))
}

async fn update_group(
    State(store): State<Store>,
    Path(id): Path<Uuid>,
    headers: HeaderMap,
    Json(input): Json<GroupInput>,
) -> Result<Json<Catalog>, ApiError> {
    require_edit_header(&headers)?;
    Ok(Json(store.save_group(Some(id), input.validated_name()?).await?))
}

#[derive(Deserialize)]
struct GroupPosition {
    before: Option<Uuid>,
}

async fn move_group(
    State(store): State<Store>,
    Path(id): Path<Uuid>,
    headers: HeaderMap,
    Json(position): Json<GroupPosition>,
) -> Result<Json<Catalog>, ApiError> {
    require_edit_header(&headers)?;
    Ok(Json(store.move_group(id, position.before).await?))
}

async fn delete_group(
    State(store): State<Store>,
    Path(id): Path<Uuid>,
    headers: HeaderMap,
) -> Result<Json<Catalog>, ApiError> {
    require_edit_header(&headers)?;
    Ok(Json(store.delete_group(id).await?))
}

async fn create_link(
    State(store): State<Store>,
    headers: HeaderMap,
    form: Multipart,
) -> Result<Response, ApiError> {
    save_link(&store, None, &headers, form).await
}

async fn update_link(
    State(store): State<Store>,
    Path(id): Path<Uuid>,
    headers: HeaderMap,
    form: Multipart,
) -> Result<Response, ApiError> {
    save_link(&store, Some(id), &headers, form).await
}

#[derive(Deserialize)]
struct LinkPosition {
    before: Option<Uuid>,
    #[serde(default, rename = "group_id", deserialize_with = "deserialize_group_change")]
    group: GroupChange,
}

fn deserialize_group_change<'de, D: Deserializer<'de>>(deserializer: D) -> Result<GroupChange, D::Error> {
    Option::<Uuid>::deserialize(deserializer).map(GroupChange::Set)
}

async fn move_link(
    State(store): State<Store>,
    Path(id): Path<Uuid>,
    headers: HeaderMap,
    Json(position): Json<LinkPosition>,
) -> Result<Json<Vec<Link>>, ApiError> {
    require_edit_header(&headers)?;
    store.move_link(id, position.before, position.group).await?.map(Json).ok_or(ApiError(
        StatusCode::CONFLICT,
        "La lista cambió. Vuelve a ordenar los enlaces con la lista actualizada.",
    ))
}

async fn save_link(
    store: &Store,
    id: Option<Uuid>,
    headers: &HeaderMap,
    form: Multipart,
) -> Result<Response, ApiError> {
    require_edit_header(headers)?;
    let input = parse_link(form).await?;
    let link = store.save(id, input).await?;
    let status = if id.is_some() { StatusCode::OK } else { StatusCode::CREATED };
    Ok((status, Json(link)).into_response())
}

async fn delete_link(
    State(store): State<Store>,
    Path(id): Path<Uuid>,
    headers: HeaderMap,
) -> Result<StatusCode, ApiError> {
    require_edit_header(&headers)?;
    if store.delete(id).await? {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiError(StatusCode::NOT_FOUND, "El enlace ya no existe."))
    }
}

fn require_edit_header(headers: &HeaderMap) -> Result<(), ApiError> {
    // Los formularios de otras páginas no pueden enviar esta cabecera sin una autorización CORS.
    if headers.get("x-web-links-edit").is_some_and(|value| value == "1") {
        Ok(())
    } else {
        Err(ApiError(StatusCode::FORBIDDEN, "La petición de edición no es válida."))
    }
}

async fn get_icon(
    State(store): State<Store>,
    Path((id, format)): Path<(Uuid, IconFormat)>,
) -> Result<Response, ApiError> {
    let bytes = match store.read_icon(id, format).await {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            return Err(ApiError(StatusCode::NOT_FOUND, "El icono ya no existe."));
        }
        Err(error) => return Err(error.into()),
    };
    Ok(([
        (header::CONTENT_TYPE, format.content_type()),
        (header::CACHE_CONTROL, "public, max-age=86400, immutable"),
    ], bytes).into_response())
}

async fn parse_link(mut form: Multipart) -> Result<LinkInput, ApiError> {
    let mut title = None;
    let mut url = None;
    let mut url_kind = None;
    let mut group = None;
    let mut icon = IconChange::Keep;

    while let Some(field) = form.next_field().await? {
        match field.name() {
            Some("title") if title.is_none() => title = Some(field.text().await?),
            Some("url") if url.is_none() => url = Some(field.text().await?),
            Some("url_kind") if url_kind.is_none() => {
                url_kind = Some(match field.text().await?.as_str() {
                    "absolute" => UrlKind::Absolute,
                    "relative" => UrlKind::Relative,
                    _ => return Err(ApiError(StatusCode::BAD_REQUEST, "Selecciona una URL absoluta o relativa.")),
                });
            }
            Some("group_id") if group.is_none() => {
                let value = field.text().await?;
                let id = if value.is_empty() {
                    None
                } else {
                    Some(Uuid::parse_str(&value).map_err(|_| ApiError(StatusCode::BAD_REQUEST, "Selecciona un grupo válido."))?)
                };
                group = Some(GroupChange::Set(id));
            }
            Some("icon") if matches!(icon, IconChange::Keep) => {
                let bytes = field.bytes().await?;
                let format = validate_icon(&bytes)?;
                icon = IconChange::Replace(format, bytes);
            }
            Some("remove_icon") if matches!(icon, IconChange::Keep) => icon = IconChange::Remove,
            _ => return Err(ApiError(StatusCode::BAD_REQUEST, "El formulario contiene campos duplicados o desconocidos.")),
        }
    }

    let title = title.as_deref().unwrap_or_default().trim();
    if title.is_empty() || title.chars().count() > 80 || title.chars().any(char::is_control) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "Introduce un nombre de entre 1 y 80 caracteres."));
    }

    let url_kind = url_kind.unwrap_or_default();
    Ok(LinkInput {
        title: title.into(),
        url: validate_url(url.as_deref().unwrap_or_default(), url_kind)?,
        url_kind,
        icon,
        group: group.unwrap_or_default(),
    })
}

fn validate_url(raw: &str, kind: UrlKind) -> Result<String, ApiError> {
    let invalid = || ApiError(StatusCode::BAD_REQUEST, match kind {
        UrlKind::Absolute => "Introduce una URL HTTP o HTTPS válida y sin credenciales.",
        UrlKind::Relative => "Introduce una ruta de este sitio, como /panel o ./documentos.",
    });
    let raw = raw.trim();
    if raw.is_empty() || raw.len() > 2048 || raw.chars().any(char::is_control) {
        return Err(invalid());
    }
    if matches!(kind, UrlKind::Relative) {
        let base = Url::parse("http://web-links.invalid/").expect("valid base URL");
        if raw.starts_with("//") || raw.contains('\\') || Url::parse(raw).is_ok()
            || base.join(raw).map_or(true, |resolved| resolved.origin() != base.origin())
        {
            return Err(invalid());
        }
        return Ok(raw.into());
    }
    let parsed = Url::parse(raw).map_err(|_| invalid())?;
    if !matches!(parsed.scheme(), "http" | "https") || parsed.host().is_none()
        || !parsed.username().is_empty() || parsed.password().is_some()
    {
        return Err(invalid());
    }
    Ok(parsed.into())
}

fn validate_icon(bytes: &[u8]) -> Result<IconFormat, ApiError> {
    let unsupported = || ApiError(StatusCode::UNSUPPORTED_MEDIA_TYPE, "Selecciona una imagen PNG, JPG o WebP válida.");
    if bytes.len() > MAX_ICON_BYTES {
        return Err(ApiError(StatusCode::PAYLOAD_TOO_LARGE, "El icono puede ocupar hasta 512 KB."));
    }
    let format = match imagesize::image_type(bytes) {
        Ok(ImageType::Png) => IconFormat::Png,
        Ok(ImageType::Jpeg) => IconFormat::Jpeg,
        Ok(ImageType::Webp) => IconFormat::Webp,
        _ => return Err(unsupported()),
    };
    let dimensions = imagesize::blob_size(bytes).map_err(|_| unsupported())?;
    if dimensions.width == 0 || dimensions.height == 0
        || dimensions.width > MAX_ICON_EDGE || dimensions.height > MAX_ICON_EDGE
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "El icono puede medir hasta 2048 × 2048 píxeles."));
    }
    Ok(format)
}

struct ApiError(StatusCode, &'static str);

impl From<io::Error> for ApiError {
    fn from(error: io::Error) -> Self {
        eprintln!("Error de almacenamiento: {error}");
        Self(StatusCode::INTERNAL_SERVER_ERROR, "No se pudo acceder a los datos. Inténtalo de nuevo.")
    }
}

impl From<StoreError> for ApiError {
    fn from(error: StoreError) -> Self {
        match error {
            StoreError::Io(error) => error.into(),
            StoreError::LinkMissing => Self(StatusCode::NOT_FOUND, "El enlace ya no existe."),
            StoreError::GroupMissing => Self(StatusCode::CONFLICT, "El grupo ya no está disponible."),
            StoreError::DuplicateGroup => Self(StatusCode::CONFLICT, "Ya hay un grupo con ese nombre."),
        }
    }
}

impl From<MultipartError> for ApiError {
    fn from(error: MultipartError) -> Self {
        if error.status() == StatusCode::PAYLOAD_TOO_LARGE {
            Self(StatusCode::PAYLOAD_TOO_LARGE, "El icono puede ocupar hasta 512 KB.")
        } else {
            Self(StatusCode::BAD_REQUEST, "No se pudo leer el formulario.")
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.0, Json(json!({ "error": self.1 }))).into_response()
    }
}
