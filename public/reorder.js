export function enableReordering(root, scrollContainer, moveLink, isBusy) {
    let drag = null;
    let scrollFrame = 0;
    const animations = new WeakMap();
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

    function rowForHandle(target) {
        return target.closest('.reorder-handle:not(:disabled)')?.closest('li');
    }

    function animateLayout(change, excludedRow) {
        // Mide la posición visible incluso si la fila aún se está animando.
        const positions = reducedMotion.matches ? [] : [...root.querySelectorAll('li[data-link-id]')]
            .filter((item) => item !== excludedRow)
            .map((item) => [item, item.getBoundingClientRect().top]);
        for (const [item] of positions) animations.get(item)?.cancel();
        change();

        for (const [item, previousTop] of positions) {
            const distance = previousTop - item.getBoundingClientRect().top;
            if (Math.abs(distance) < 1) continue;
            animations.set(item, item.animate(
                [{ transform: `translateY(${distance}px)` }, { transform: 'translateY(0)' }],
                { duration: 170, easing: 'ease-out' },
            ));
        }
    }

    function previewPlacement(list, before) {
        const row = drag.row;
        if (row.parentElement === list && row.nextElementSibling === before) return;
        animateLayout(() => list.insertBefore(row, before), row);
    }

    function updatePlacement() {
        const { left, right, top, bottom } = scrollContainer.getBoundingClientRect();
        const { x, y, row } = drag;
        const insideDialog = x >= left && x < right && y >= top && y < bottom;
        const section = insideDialog && [...root.children].find((item) => {
            const bounds = item.getBoundingClientRect();
            return x >= bounds.left && x < bounds.right && y >= bounds.top && y < bounds.bottom;
        });
        drag.valid = Boolean(section);
        if (!section) return;

        const list = section.querySelector('.manager-list');
        const listTop = list.getBoundingClientRect().top;
        const localY = y - listTop;
        if (row.parentElement === list && localY >= row.offsetTop && localY < row.offsetTop + row.offsetHeight) return;

        const before = [...list.children].find((item) => {
            return item !== row && item.dataset.linkId && localY < item.offsetTop + item.offsetHeight / 2;
        }) ?? null;
        previewPlacement(list, before);
    }

    function liftRow() {
        const ghost = document.createElement('div');
        ghost.className = 'reorder-ghost';
        ghost.inert = true;
        ghost.setAttribute('aria-hidden', 'true');
        ghost.style.width = `${drag.row.getBoundingClientRect().width}px`;
        ghost.append(...drag.row.cloneNode(true).children);
        scrollContainer.style.height = `${scrollContainer.getBoundingClientRect().height}px`;
        drag.originList.style.minHeight = `${drag.originList.getBoundingClientRect().height}px`;
        drag.row.classList.add('is-dragging');
        scrollContainer.append(ghost);
        drag.ghost = ghost;
        scrollFrame = requestAnimationFrame(scrollNearEdge);
    }

    function scrollNearEdge() {
        const { top, bottom, left, right } = scrollContainer.getBoundingClientRect();
        const edge = 36;
        if (drag.x >= left && drag.x < right && drag.y >= top && drag.y < bottom) {
            const movement = Math.max(0, drag.y - bottom + edge) - Math.max(0, top + edge - drag.y);
            if (movement) scrollContainer.scrollTop += Math.round(movement / 3);
        }
        scrollFrame = requestAnimationFrame(scrollNearEdge);
    }

    function stopDragging(commit = false) {
        if (!drag) return;
        const { row, originList, originNext, pointerId, ghost } = drag;
        const changed = row.parentElement !== originList || row.nextElementSibling !== originNext;
        const shouldSave = commit && drag.valid && changed;
        if (changed && !shouldSave && originList.isConnected) {
            previewPlacement(originList, originNext?.parentElement === originList ? originNext : null);
        }
        const before = row.nextElementSibling?.dataset.linkId ?? null;
        const groupId = row.parentElement?.dataset.groupId || null;
        if (ghost) animateLayout(() => {
            row.classList.remove('is-dragging');
            originList.style.removeProperty('min-height');
            scrollContainer.style.removeProperty('height');
            ghost.remove();
        });
        cancelAnimationFrame(scrollFrame);
        drag = null;
        if (root.hasPointerCapture(pointerId)) root.releasePointerCapture(pointerId);
        if (shouldSave) moveLink(row.dataset.linkId, before, groupId);
    }

    root.addEventListener('pointerdown', (event) => {
        if (drag || isBusy() || !event.isPrimary || event.button !== 0) return;
        const row = rowForHandle(event.target);
        if (!row) return;
        event.preventDefault();
        row.querySelector('.reorder-handle').focus({ preventScroll: true });

        const { left, top } = row.getBoundingClientRect();
        drag = {
            row, pointerId: event.pointerId, originList: row.parentElement, originNext: row.nextElementSibling,
            startX: event.clientX, startY: event.clientY, offsetX: event.clientX - left, offsetY: event.clientY - top,
        };
        root.setPointerCapture(event.pointerId);
    });

    root.addEventListener('pointermove', (event) => {
        if (event.pointerId !== drag?.pointerId) return;
        drag.x = event.clientX;
        drag.y = event.clientY;
        if (!drag.ghost) {
            if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < 5) return;
            liftRow();
        }
        drag.ghost.style.transform = `translate(${drag.x - drag.offsetX}px, ${drag.y - drag.offsetY}px)`;
        updatePlacement();
    });

    root.addEventListener('pointerup', (event) => {
        if (event.pointerId !== drag?.pointerId) return;
        if (drag.ghost && (drag.x !== event.clientX || drag.y !== event.clientY)) {
            drag.x = event.clientX;
            drag.y = event.clientY;
            updatePlacement();
        }
        stopDragging(true);
    });

    root.addEventListener('lostpointercapture', (event) => {
        if (event.target === root && event.pointerId === drag?.pointerId) stopDragging();
    });
    scrollContainer.addEventListener('scroll', () => {
        if (drag?.ghost) updatePlacement();
    }, { passive: true });
    scrollContainer.addEventListener('close', () => stopDragging());

    root.addEventListener('keydown', (event) => {
        if (drag || isBusy() || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
        const row = rowForHandle(event.target);
        if (!row) return;
        event.preventDefault();

        const up = event.key === 'ArrowUp';
        const adjacent = up ? row.previousElementSibling : row.nextElementSibling;
        if (!adjacent?.dataset.linkId) return;
        const before = up ? adjacent : adjacent.nextElementSibling;
        const list = row.parentElement;
        animateLayout(() => list.insertBefore(row, before));
        moveLink(row.dataset.linkId, before?.dataset.linkId ?? null, list.dataset.groupId || null);
    });
}
