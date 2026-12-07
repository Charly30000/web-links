use std::{io, path::{Path, PathBuf}, sync::Arc};

use axum::body::Bytes;
use serde::{Deserialize, Serialize};
use tokio::{fs, io::AsyncWriteExt, sync::Mutex};
use uuid::Uuid;

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum IconFormat {
    Png,
    Jpeg,
    Webp,
}

impl IconFormat {
    fn extension(self) -> &'static str {
        match self {
            Self::Png => "png",
            Self::Jpeg => "jpeg",
            Self::Webp => "webp",
        }
    }

    pub fn content_type(self) -> &'static str {
        match self {
            Self::Png => "image/png",
            Self::Jpeg => "image/jpeg",
            Self::Webp => "image/webp",
        }
    }
}

#[derive(Clone, Copy, Deserialize, Serialize)]
pub struct Icon {
    id: Uuid,
    format: IconFormat,
}

#[derive(Clone, Deserialize, Serialize)]
pub struct Link {
    id: Uuid,
    title: String,
    url: String,
    #[serde(default)]
    url_kind: UrlKind,
    icon: Option<Icon>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    group_id: Option<Uuid>,
}

#[derive(Clone, Deserialize, Serialize)]
pub struct Group {
    id: Uuid,
    name: String,
}

#[derive(Clone, Default, Deserialize, Serialize)]
pub struct Catalog {
    groups: Vec<Group>,
    links: Vec<Link>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum StoredCatalog {
    Grouped(Catalog),
    Ungrouped(Vec<Link>),
}

#[derive(Clone, Copy, Default, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum UrlKind {
    #[default]
    Absolute,
    Relative,
}

pub enum IconChange {
    Keep,
    Replace(IconFormat, Bytes),
    Remove,
}

#[derive(Clone, Copy, Default)]
pub enum GroupChange {
    #[default]
    Keep,
    Set(Option<Uuid>),
}

pub struct LinkInput {
    pub title: String,
    pub url: String,
    pub url_kind: UrlKind,
    pub icon: IconChange,
    pub group: GroupChange,
}

pub enum StoreError {
    Io(io::Error),
    LinkMissing,
    GroupMissing,
    DuplicateGroup,
}

impl From<io::Error> for StoreError {
    fn from(error: io::Error) -> Self {
        Self::Io(error)
    }
}

#[derive(Clone)]
pub struct Store {
    directory: PathBuf,
    catalog: Arc<Mutex<Catalog>>,
}

impl Store {
    pub async fn open(directory: PathBuf) -> io::Result<Self> {
        fs::create_dir_all(directory.join("icons")).await?;
        let catalog = match fs::read(directory.join("links.json")).await {
            Ok(data) => match serde_json::from_slice(&data)? {
                StoredCatalog::Grouped(catalog) => catalog,
                StoredCatalog::Ungrouped(links) => Catalog { groups: Vec::new(), links },
            },
            Err(error) if error.kind() == io::ErrorKind::NotFound => Catalog::default(),
            Err(error) => return Err(error),
        };
        Ok(Self { directory, catalog: Arc::new(Mutex::new(catalog)) })
    }

    pub async fn list(&self) -> Vec<Link> {
        self.catalog.lock().await.links.clone()
    }

    pub async fn catalog(&self) -> Catalog {
        self.catalog.lock().await.clone()
    }

    pub async fn save(&self, id: Option<Uuid>, input: LinkInput) -> Result<Link, StoreError> {
        let mut catalog = self.catalog.lock().await;
        let existing = match id {
            Some(id) => Some(catalog.links.iter().position(|link| link.id == id).ok_or(StoreError::LinkMissing)?),
            None => None,
        };
        let previous_icon = existing.and_then(|index| catalog.links[index].icon);
        let previous_group = existing.and_then(|index| catalog.links[index].group_id);
        let group_id = match input.group {
            GroupChange::Keep => previous_group,
            GroupChange::Set(group) => {
                validate_group(&catalog, group)?;
                group
            }
        };
        let uploaded_icon = match input.icon {
            IconChange::Replace(format, ref bytes) => {
                let icon = Icon { id: Uuid::new_v4(), format };
                write_atomic(&self.icon_path(icon), bytes).await?;
                Some(icon)
            }
            _ => None,
        };
        let icon = match input.icon {
            IconChange::Keep => previous_icon,
            IconChange::Replace(..) => uploaded_icon,
            IconChange::Remove => None,
        };
        let updated = Link {
            id: id.unwrap_or_else(Uuid::new_v4),
            title: input.title,
            url: input.url,
            url_kind: input.url_kind,
            icon,
            group_id,
        };
        let mut next = catalog.clone();
        if let Some(index) = existing.filter(|_| group_id == previous_group) {
            next.links[index] = updated.clone();
        } else {
            if let Some(index) = existing {
                next.links.remove(index);
            }
            next.links.push(updated.clone());
        }

        if let Err(error) = self.write_catalog(&next).await {
            self.remove_icon(uploaded_icon).await;
            return Err(error.into());
        }
        *catalog = next;
        if !matches!(input.icon, IconChange::Keep) {
            self.remove_icon(previous_icon).await;
        }
        Ok(updated)
    }

    pub async fn delete(&self, id: Uuid) -> io::Result<bool> {
        let mut catalog = self.catalog.lock().await;
        let Some(index) = catalog.links.iter().position(|link| link.id == id) else {
            return Ok(false);
        };
        let mut next = catalog.clone();
        let removed = next.links.remove(index);
        self.write_catalog(&next).await?;
        *catalog = next;
        self.remove_icon(removed.icon).await;
        Ok(true)
    }

    pub async fn move_link(&self, id: Uuid, before: Option<Uuid>, group: GroupChange) -> io::Result<Option<Vec<Link>>> {
        let mut catalog = self.catalog.lock().await;
        let links = &catalog.links;
        let Some(current) = links.iter().position(|link| link.id == id) else {
            return Ok(None);
        };
        let previous_group = links[current].group_id;
        let group_id = match group {
            GroupChange::Keep => previous_group,
            GroupChange::Set(group_id) => group_id,
        };
        if validate_group(&catalog, group_id).is_err() {
            return Ok(None);
        }
        let belongs_to_group = |link: &Link| link.group_id == group_id;
        let target = match before {
            Some(anchor) => {
                let Some(index) = links.iter().position(|link| link.id == anchor && belongs_to_group(link)) else {
                    return Ok(None);
                };
                index
            }
            None => links.iter().rposition(belongs_to_group).map_or(links.len(), |index| index + 1),
        };
        let destination = if current < target { target - 1 } else { target };
        if current == destination && group_id == previous_group {
            return Ok(Some(links.clone()));
        }

        let mut next = catalog.clone();
        let mut moved = next.links.remove(current);
        moved.group_id = group_id;
        next.links.insert(destination, moved);
        self.write_catalog(&next).await?;
        *catalog = next;
        Ok(Some(catalog.links.clone()))
    }

    pub async fn move_group(&self, id: Uuid, before: Option<Uuid>) -> Result<Catalog, StoreError> {
        let mut catalog = self.catalog.lock().await;
        let position = |id| catalog.groups.iter().position(|group| group.id == id).ok_or(StoreError::GroupMissing);
        let current = position(id)?;
        let target = before.map(position).transpose()?.unwrap_or(catalog.groups.len());
        let destination = if current < target { target - 1 } else { target };
        if current == destination {
            return Ok(catalog.clone());
        }

        let mut next = catalog.clone();
        let moved = next.groups.remove(current);
        next.groups.insert(destination, moved);
        self.write_catalog(&next).await?;
        *catalog = next;
        Ok(catalog.clone())
    }

    pub async fn save_group(&self, id: Option<Uuid>, name: String) -> Result<Catalog, StoreError> {
        let mut catalog = self.catalog.lock().await;
        validate_group(&catalog, id)?;
        let name_key = name.to_lowercase();
        if catalog.groups.iter().any(|group| Some(group.id) != id && group.name.to_lowercase() == name_key) {
            return Err(StoreError::DuplicateGroup);
        }
        let mut next = catalog.clone();
        match next.groups.iter_mut().find(|group| Some(group.id) == id) {
            Some(group) => group.name = name,
            None => next.groups.push(Group { id: Uuid::new_v4(), name }),
        }
        self.write_catalog(&next).await?;
        *catalog = next;
        Ok(catalog.clone())
    }

    pub async fn delete_group(&self, id: Uuid) -> Result<Catalog, StoreError> {
        let mut catalog = self.catalog.lock().await;
        validate_group(&catalog, Some(id))?;
        let mut next = catalog.clone();
        next.groups.retain(|group| group.id != id);
        for link in &mut next.links {
            if link.group_id == Some(id) {
                link.group_id = None;
            }
        }
        self.write_catalog(&next).await?;
        *catalog = next;
        Ok(catalog.clone())
    }

    pub async fn read_icon(&self, id: Uuid, format: IconFormat) -> io::Result<Vec<u8>> {
        fs::read(self.icon_path(Icon { id, format })).await
    }

    fn catalog_path(&self) -> PathBuf {
        self.directory.join("links.json")
    }

    fn icon_path(&self, icon: Icon) -> PathBuf {
        self.directory.join("icons").join(format!("{}.{}", icon.id, icon.format.extension()))
    }

    async fn write_catalog(&self, catalog: &Catalog) -> io::Result<()> {
        let mut data = if catalog.groups.is_empty() {
            serde_json::to_vec_pretty(&catalog.links)?
        } else {
            serde_json::to_vec_pretty(catalog)?
        };
        data.push(b'\n');
        write_atomic(&self.catalog_path(), &data).await
    }

    async fn remove_icon(&self, icon: Option<Icon>) {
        if let Some(icon) = icon {
            let path = self.icon_path(icon);
            if let Err(error) = fs::remove_file(&path).await {
                if error.kind() != io::ErrorKind::NotFound {
                    eprintln!("No se pudo eliminar {}: {error}", path.display());
                }
            }
        }
    }
}

fn validate_group(catalog: &Catalog, id: Option<Uuid>) -> Result<(), StoreError> {
    if id.is_some_and(|id| !catalog.groups.iter().any(|group| group.id == id)) {
        return Err(StoreError::GroupMissing);
    }
    Ok(())
}

async fn write_atomic(path: &Path, contents: &[u8]) -> io::Result<()> {
    let temporary_path = path.with_extension(format!("{}.tmp", Uuid::new_v4()));
    let mut temporary = fs::File::create_new(&temporary_path).await?;
    let result = async {
        temporary.write_all(contents).await?;
        temporary.sync_all().await?;
        drop(temporary);
        fs::rename(&temporary_path, path).await
    }.await;
    if result.is_err() {
        let _ = fs::remove_file(&temporary_path).await;
    }
    result
}
