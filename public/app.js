import { enableReordering } from './reorder.js';

const byId = (id) => document.getElementById(id);
const grid = byId('link-grid');
const dialog = byId('manager');
const listView = byId('manager-list-view');
const managerList = byId('manager-list');
const form = byId('link-form');
const titleInput = byId('link-title');
const urlInput = byId('link-url');
const fileInput = byId('link-icon');
const iconField = byId('icon-field');
const linkGroupInput = byId('link-group');
const deleteConfirm = byId('delete-confirm');
const managerNotice = byId('manager-notice');
const orderStatus = byId('order-status');
const formError = byId('form-error');
const groupForm = byId('group-form');
const groupNameInput = byId('group-name');
const groupError = byId('group-error');
const groupDeleteConfirm = byId('group-delete-confirm');
const maxIconBytes = 512 * 1024;
const tints = ['moss', 'iris', 'ochre', 'clay'];

let links = [];
let groups = [];
let currentLink = null;
let currentGroup = null;
let previewUrl = null;
let iconRemoved = false;
let busy = false;
let loaded = false;
let pressedBackdrop = false;
let fileDragDepth = 0;

function showMessage(element, message = '') {
    element.textContent = message;
    element.hidden = !message;
}

function showManagerNotice(message, error = false) {
    managerNotice.classList.toggle('error', error);
    showMessage(managerNotice, message);
}

function storedIcon(link) {
    return link?.icon ? `./icons/${encodeURIComponent(link.icon.id)}/${encodeURIComponent(link.icon.format)}` : null;
}

function renderIcon(element, title, source) {
    const first = Array.from(title.trim())[0];
    element.dataset.tint = tints[(first?.codePointAt(0) ?? 0) % tints.length];

    const showDefault = () => element.replaceChildren(byId('default-icon-template').content.cloneNode(true));
    if (!source) {
        showDefault();
        return;
    }

    const image = new Image();
    image.alt = '';
    image.decoding = 'async';
    image.addEventListener('error', () => {
        if (element.contains(image)) showDefault();
    }, { once: true });
    image.src = source;
    element.replaceChildren(image);
}

function destinationFor(link) {
    try {
        const relative = link.url_kind === 'relative';
        const destination = relative ? new URL(link.url, document.baseURI) : new URL(link.url);
        if (!['http:', 'https:'].includes(destination.protocol)) return null;
        if (relative && destination.origin !== location.origin) return null;
        return destination;
    } catch {
        return null;
    }
}

function fillLinkCopy(node, link) {
    const destination = destinationFor(link);
    node.querySelector('.card-text strong').textContent = link.title;
    node.querySelector('.card-text > span').textContent = link.url_kind === 'relative'
        ? link.url
        : destination?.host ?? link.url;
    renderIcon(node.querySelector('.tile-icon'), link.title, storedIcon(link));
    return destination;
}

function sectionsByGroup() {
    const named = groups.map((group) => ({ ...group, links: [] }));
    const ungrouped = { id: null, name: 'Sin grupo', links: [] };
    const byGroup = new Map(named.map((group) => [group.id, group]));
    for (const link of links) (byGroup.get(link.group_id) ?? ungrouped).links.push(link);
    return { named, ungrouped };
}

function createCard(link) {
    const card = byId('card-template').content.firstElementChild.cloneNode(true);
    card.dataset.linkId = link.id;
    const destination = fillLinkCopy(card, link);
    const anchor = card.querySelector('a');
    if (destination) anchor.href = destination.href;
    anchor.title = link.title;
    return card;
}

function renderCards(reuseCards = false) {
    const { named, ungrouped } = sectionsByGroup();
    const visibleGroups = named.filter((group) => group.links.length > 0);
    const homeGroups = byId('link-groups');
    const existing = reuseCards ? new Map([...homeGroups.querySelectorAll('li'), ...grid.children]
        .map((card) => [card.dataset.linkId, card])) : new Map();
    const cardFor = (link) => existing.get(link.id) ?? createCard(link);

    homeGroups.replaceChildren(...visibleGroups.map((group) => {
        const section = byId('link-group-template').content.cloneNode(true);
        const list = section.querySelector('ul');
        section.querySelector('h2').textContent = group.name;
        list.setAttribute('aria-label', group.name);
        list.append(...group.links.map(cardFor));
        return section;
    }));
    grid.replaceChildren(...ungrouped.links.map(cardFor));
    grid.parentElement.hidden = !ungrouped.links.length;
    byId('ungrouped-heading').hidden = !visibleGroups.length || !ungrouped.links.length;
    byId('empty-state').hidden = !loaded || links.length > 0;
    if (loaded) {
        byId('link-count').textContent = links.length === 1 ? '1 enlace guardado' : `${links.length} enlaces guardados`;
    }
}

function renderManagerList() {
    const canReorder = links.length > 1 || (links.length > 0 && groups.length > 0);
    const { named, ungrouped } = sectionsByGroup();
    const sections = groups.length || links.length ? [...named, ungrouped] : [];

    function createRow(link) {
        const row = byId('manager-row-template').content.cloneNode(true);
        const button = row.querySelector('.manager-row');
        const handle = row.querySelector('.reorder-handle');
        fillLinkCopy(row, link);
        row.firstElementChild.dataset.linkId = link.id;
        handle.hidden = !canReorder;
        handle.disabled = busy;
        handle.setAttribute('aria-label', `Mover ${link.title}`);
        button.disabled = busy;
        button.setAttribute('aria-label', `Editar ${link.title}`);
        button.addEventListener('click', () => {
            const current = links.find((item) => item.id === link.id);
            if (current) showForm(current);
        });
        return row;
    }

    managerList.replaceChildren(...sections.map((group) => {
        const section = byId('manager-group-template').content.cloneNode(true);
        const list = section.querySelector('ul');
        const groupButton = section.querySelector('.edit-group');
        const groupHandle = section.querySelector('.group-reorder-handle');
        if (group.id) section.firstElementChild.dataset.groupId = group.id;
        section.querySelector('h3').textContent = group.name;
        section.querySelector('.manager-group-heading').hidden = !groups.length;
        groupHandle.hidden = !group.id || groups.length < 2;
        groupHandle.disabled = busy;
        groupHandle.setAttribute('aria-label', `Mover grupo ${group.name}`);
        groupButton.hidden = !group.id;
        groupButton.disabled = busy;
        groupButton.setAttribute('aria-label', `Editar grupo ${group.name}`);
        groupButton.addEventListener('click', () => showGroupForm(group));
        list.dataset.groupId = group.id ?? '';
        list.setAttribute('aria-label', groups.length ? group.name : 'Enlaces para editar');
        list.append(...group.links.map(createRow));
        return section;
    }));
    byId('manager-empty').hidden = !loaded || sections.length > 0;
    byId('manager-order-hint').hidden = !canReorder && groups.length < 2;
}

function managerShowsOrder() {
    const { named, ungrouped } = sectionsByGroup();
    const expected = [...named, ungrouped];
    const lists = managerList.querySelectorAll('.manager-list');
    return lists.length === expected.length && [...lists].every((list, position) => {
        const { id, links: groupLinks } = expected[position];
        const rows = [...list.querySelectorAll('li[data-link-id]')];
        return (id ?? '') === list.dataset.groupId && groupLinks.length === rows.length
            && rows.every((row, index) => row.dataset.linkId === groupLinks[index].id);
    });
}

async function loadLinks() {
    try {
        const response = await fetch('./api/catalog', { cache: 'no-store' });
        if (!response.ok) throw new Error();
        ({ links, groups } = await response.json());
        loaded = true;
        showMessage(byId('page-error'));
        renderCards();
        if (dialog.open) renderManagerList();
        return true;
    } catch {
        byId('link-count').textContent = 'Enlaces guardados';
        showMessage(byId('page-error'), 'No se pudieron cargar los enlaces. Recarga la página para volver a intentarlo.');
        return false;
    }
}

function openManager(addImmediately = false) {
    form.hidden = true;
    groupForm.hidden = true;
    listView.hidden = false;
    showManagerNotice();
    orderStatus.textContent = '';
    renderManagerList();
    dialog.showModal();
    if (addImmediately) showForm();
}

function isBackdrop(event) {
    if (event.target !== dialog) return false;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom;
}

function releasePreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
}

function refreshPreview() {
    const source = previewUrl ?? (iconRemoved ? null : storedIcon(currentLink));
    renderIcon(byId('icon-preview'), titleInput.value, source);
    byId('remove-icon').hidden = !source;
}

function iconSelectionError(file) {
    if (file.size > maxIconBytes) return 'El icono puede ocupar hasta 512 KB.';
    const knownMime = fileInput.accept.split(',').includes(file.type);
    const knownExtension = /\.(png|jpe?g|webp)$/i.test(file.name);
    return knownMime || knownExtension ? '' : 'Selecciona una imagen PNG, JPG o WebP.';
}

function showSelectedIcon(file, error = '') {
    releasePreview();
    showMessage(formError, error);
    if (file) previewUrl = URL.createObjectURL(file);
    refreshPreview();
}

function resetIconDrop() {
    fileDragDepth = 0;
    iconField.classList.remove('is-drag-over');
}

function isFileDrag(event) {
    return Array.from(event.dataTransfer?.types ?? []).includes('Files');
}

function updateUrlHint() {
    const relative = form.elements.url_kind.value === 'relative';
    urlInput.placeholder = relative ? '/panel' : 'https://ejemplo.com';
    byId('url-hint').textContent = relative
        ? 'Se resuelve desde la dirección de esta página. Puedes usar /panel o ./documentos.'
        : 'Usa una dirección completa que empiece por http:// o https://.';
}

function showForm(link = null) {
    if (busy) return;
    currentLink = link;
    iconRemoved = false;
    releasePreview();
    resetIconDrop();
    form.reset();
    form.elements.url_kind.value = link?.url_kind ?? 'absolute';
    titleInput.value = link?.title ?? '';
    urlInput.value = link?.url ?? '';
    linkGroupInput.replaceChildren(new Option('Sin grupo', ''), ...groups.map((group) => new Option(group.name, group.id)));
    linkGroupInput.value = groups.some((group) => group.id === link?.group_id) ? link.group_id : '';
    byId('link-group-field').hidden = !groups.length;
    byId('form-title').textContent = link ? 'Modificar enlace' : 'Nuevo enlace';
    byId('delete-link').hidden = !link;
    deleteConfirm.hidden = true;
    showMessage(formError);
    listView.hidden = true;
    form.hidden = false;
    updateUrlHint();
    refreshPreview();
    titleInput.focus();
}

function returnToList(message = '', focusId = currentLink?.id) {
    releasePreview();
    resetIconDrop();
    currentLink = null;
    currentGroup = null;
    form.hidden = true;
    groupForm.hidden = true;
    listView.hidden = false;
    renderManagerList();
    showManagerNotice(message);
    focusManagerRow(focusId, '.manager-row');
}

function focusManagerRow(id, selector, options) {
    const row = [...managerList.querySelectorAll('li[data-link-id]')].find((item) => item.dataset.linkId === id);
    (row?.querySelector(`${selector}:not([hidden])`) ?? byId('add-link')).focus(options);
}

function setBusy(next) {
    busy = next;
    for (const id of [
        'form-fields', 'close-manager', 'add-link', 'delete-link', 'confirm-delete', 'cancel-delete', 'cancel-form', 'save-link',
        'group-fields', 'add-group', 'delete-group', 'confirm-delete-group', 'cancel-delete-group', 'cancel-group-form', 'save-group',
    ]) {
        byId(id).disabled = next;
    }
    for (const button of managerList.querySelectorAll('button')) button.disabled = next;
}

async function editRequest(path, options) {
    const response = await fetch(path, { ...options, headers: { ...options.headers, 'X-Web-Links-Edit': '1' } });
    if (response.ok) return response;
    const data = await response.json().catch(() => ({}));
    throw Object.assign(new Error(data.error ?? 'No se pudo completar el cambio. Inténtalo de nuevo.'), { status: response.status });
}

async function savePosition(resource, id, before, groupId) {
    if (busy) return;
    const movingGroup = resource === 'groups';
    const focusOptions = { preventScroll: true };
    const focusMoved = () => {
        if (!movingGroup) {
            focusManagerRow(id, '.reorder-handle', focusOptions);
            return;
        }
        const section = [...managerList.children].find((item) => item.dataset.groupId === id);
        (section?.querySelector('.group-reorder-handle:not([hidden])') ?? byId('add-group')).focus(focusOptions);
    };
    busy = true;
    managerList.setAttribute('aria-busy', 'true');
    orderStatus.textContent = '';
    focusMoved();
    const previous = new Map(links.map((link) => [link.id, link]));
    const previousGroups = new Map(groups.map((group) => [group.id, group.name]));
    try {
        const response = await editRequest(`./api/${resource}/${encodeURIComponent(id)}/position`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(movingGroup ? { before } : { before, group_id: groupId }),
        });
        const result = await response.json();
        if (movingGroup) ({ links, groups } = result);
        else links = result;
        const sameContent = links.length === previous.size && links.every((link) => {
            const old = previous.get(link.id);
            return old && old.title === link.title && old.url === link.url && old.url_kind === link.url_kind
                && storedIcon(old) === storedIcon(link);
        });
        const sameGroups = groups.length === previousGroups.size && groups.every((group) => previousGroups.get(group.id) === group.name);
        renderCards(sameContent);
        if (!sameContent || !sameGroups || !managerShowsOrder()) renderManagerList();
        if (managerNotice.hidden) orderStatus.textContent = 'Orden guardado.';
        else showManagerNotice('Orden guardado.');
    } catch (error) {
        if (error.status !== 409 || !await loadLinks()) renderManagerList();
        showManagerNotice(error.message, true);
    } finally {
        setBusy(false);
        managerList.removeAttribute('aria-busy');
        focusMoved();
    }
}

async function saveLink(event) {
    event.preventDefault();
    if (busy) return;
    const editing = currentLink;
    const body = new FormData(form);
    if (fileInput.files[0]) body.set('icon', fileInput.files[0]);
    else if (iconRemoved) body.set('remove_icon', '1');

    showMessage(formError);
    deleteConfirm.hidden = true;
    setBusy(true);
    let updated;
    try {
        const endpoint = editing ? `./api/links/${encodeURIComponent(editing.id)}` : './api/links';
        const response = await editRequest(endpoint, { method: editing ? 'PUT' : 'POST', body });
        updated = await response.json();
        if (editing && editing.group_id === updated.group_id) {
            links = links.map((link) => link.id === updated.id ? updated : link);
        } else {
            links = [...links.filter((link) => link.id !== updated.id), updated];
        }
    } catch (error) {
        showMessage(formError, error.message);
    } finally {
        setBusy(false);
    }
    if (updated) {
        renderCards();
        returnToList(editing ? 'Enlace actualizado.' : 'Enlace añadido.', updated.id);
    }
}

async function deleteLink() {
    if (busy || !currentLink) return;
    const id = currentLink.id;
    showMessage(formError);
    setBusy(true);
    let deleted = false;
    try {
        await editRequest(`./api/links/${encodeURIComponent(id)}`, { method: 'DELETE' });
        links = links.filter((link) => link.id !== id);
        deleted = true;
    } catch (error) {
        showMessage(formError, error.message);
    } finally {
        setBusy(false);
    }
    if (deleted) {
        renderCards();
        returnToList('Enlace eliminado.');
    }
}

function showGroupForm(group = null) {
    if (busy) return;
    currentGroup = group;
    groupNameInput.value = group?.name ?? '';
    byId('group-form-title').textContent = group ? 'Modificar grupo' : 'Nuevo grupo';
    byId('delete-group').hidden = !group;
    groupDeleteConfirm.hidden = true;
    showMessage(groupError);
    listView.hidden = true;
    groupForm.hidden = false;
    groupNameInput.focus();
}

async function changeGroup(method) {
    if (busy) return;
    const id = currentGroup?.id;
    const endpoint = id ? `./api/groups/${encodeURIComponent(id)}` : './api/groups';
    const options = method === 'DELETE' ? { method } : {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: groupNameInput.value }),
    };

    showMessage(groupError);
    setBusy(true);
    let updated = false;
    try {
        const response = await editRequest(endpoint, options);
        ({ links, groups } = await response.json());
        updated = true;
    } catch (error) {
        showMessage(groupError, error.message);
    } finally {
        setBusy(false);
    }
    if (updated) {
        renderCards();
        const message = method === 'DELETE' ? 'Grupo eliminado.' : id ? 'Grupo actualizado.' : 'Grupo añadido.';
        returnToList(message, null);
        byId('add-group').focus();
    }
}

byId('manage-button').addEventListener('click', () => openManager());
byId('first-link').addEventListener('click', () => openManager(true));
byId('close-manager').addEventListener('click', () => {
    if (!busy) dialog.close();
});
byId('add-link').addEventListener('click', () => showForm());
byId('cancel-form').addEventListener('click', () => returnToList());
byId('delete-link').addEventListener('click', () => {
    deleteConfirm.hidden = false;
    byId('cancel-delete').focus();
});
byId('cancel-delete').addEventListener('click', () => {
    deleteConfirm.hidden = true;
    byId('delete-link').focus();
});
byId('confirm-delete').addEventListener('click', deleteLink);
byId('add-group').addEventListener('click', () => showGroupForm());
byId('cancel-group-form').addEventListener('click', () => returnToList());
byId('delete-group').addEventListener('click', () => {
    groupDeleteConfirm.hidden = false;
    byId('cancel-delete-group').focus();
});
byId('cancel-delete-group').addEventListener('click', () => {
    groupDeleteConfirm.hidden = true;
    byId('delete-group').focus();
});
byId('confirm-delete-group').addEventListener('click', () => changeGroup('DELETE'));
groupForm.addEventListener('submit', (event) => {
    event.preventDefault();
    changeGroup(currentGroup ? 'PUT' : 'POST');
});
dialog.addEventListener('pointerdown', (event) => {
    pressedBackdrop = event.isPrimary && event.button === 0 && isBackdrop(event);
});
dialog.addEventListener('click', (event) => {
    const shouldClose = pressedBackdrop && !busy && isBackdrop(event);
    pressedBackdrop = false;
    if (shouldClose) dialog.close();
});
dialog.addEventListener('cancel', (event) => {
    if (busy) event.preventDefault();
});
dialog.addEventListener('close', () => {
    releasePreview();
    resetIconDrop();
});
form.addEventListener('submit', saveLink);
form.querySelectorAll('input[name="url_kind"]').forEach((input) => input.addEventListener('change', updateUrlHint));
titleInput.addEventListener('input', refreshPreview);
fileInput.addEventListener('change', () => {
    const file = fileInput.files[0];
    const error = file ? iconSelectionError(file) : '';
    if (error) fileInput.value = '';
    showSelectedIcon(error ? null : file, error);
});
iconField.addEventListener('dragenter', (event) => {
    if (busy || !isFileDrag(event)) return;
    fileDragDepth++;
    iconField.classList.add('is-drag-over');
});
iconField.addEventListener('dragover', (event) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = busy ? 'none' : 'copy';
});
iconField.addEventListener('dragleave', () => {
    if (fileDragDepth > 0) fileDragDepth--;
    if (!fileDragDepth) resetIconDrop();
});
iconField.addEventListener('drop', (event) => {
    const files = event.dataTransfer?.files;
    if (!files?.length && !isFileDrag(event)) return;
    event.preventDefault();
    resetIconDrop();
    if (busy || !files?.length) return;
    const file = files[0];
    const error = files.length === 1 ? iconSelectionError(file) : 'Suelta una sola imagen para el icono.';
    if (error) {
        showMessage(formError, error);
        return;
    }
    const selection = new DataTransfer();
    selection.items.add(file);
    fileInput.files = selection.files;
    showSelectedIcon(file);
});
byId('remove-icon').addEventListener('click', () => {
    releasePreview();
    fileInput.value = '';
    iconRemoved = true;
    refreshPreview();
    fileInput.focus();
});

enableReordering(managerList, dialog, savePosition, () => busy);
loadLinks();
