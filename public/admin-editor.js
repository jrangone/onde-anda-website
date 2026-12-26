const form = document.querySelector('form[data-section]');
const button = form.querySelector('button[type="submit"]');
const status = document.querySelector('#save-status');
const galleryLink = document.querySelector('.gallery-link');
const { section, destination } = form.dataset;
const itemsList = document.querySelector('#gallery-items');
const itemsStatus = document.querySelector('#items-status');
const removeDialog = document.querySelector('#remove-item');
const removeTitle = document.querySelector('#remove-item-title');
const removeDescription = document.querySelector('#remove-item-description');
const removeConfirm = removeDialog.querySelector('[value=remove]');
const merchPreview = document.querySelector('#merch-preview');
const canPublish = !button.disabled;
const mimeByExtension = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', pdf: 'application/pdf', mp3: 'audio/mpeg',
};
const allowedTypes = {
  file: { events: ['image/jpeg', 'image/png', 'application/pdf'], merch: ['image/jpeg', 'image/png'], music: ['audio/mpeg'] },
  cover: { music: ['image/jpeg'] },
};
let draftId;
let merchPreviewUrl;
const preparedFiles = new WeakMap();

form.addEventListener('change', () => {
  draftId = null;
  galleryLink.hidden = true;
});

function showStatus(message, failed = false) {
  status.hidden = false;
  status.textContent = message;
  status.classList.toggle('error', failed);
}

async function firstPdfPage(file) {
  const pdfjs = await import('/admin-pdf/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = '/admin-pdf/pdf.worker.min.mjs';
  const task = pdfjs.getDocument({
    data: await file.arrayBuffer(),
    isEvalSupported: false,
    cMapUrl: '/admin-pdf/cmaps/',
    iccUrl: '/admin-pdf/iccs/',
    standardFontDataUrl: '/admin-pdf/standard_fonts/',
    wasmUrl: '/admin-pdf/wasm/',
  });
  try {
    const pdf = await task.promise;
    const page = await pdf.getPage(1);
    const original = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: 2400 / Math.max(original.width, original.height) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({
      canvas,
      canvasContext: canvas.getContext('2d'),
      viewport,
      background: '#ffffff',
    }).promise;
    const image = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.94));
    if (!image) throw new Error('Empty image');
    return { bytes: image, width: canvas.width, height: canvas.height };
  } catch {
    throw new Error('This PDF could not be read. Try a JPG or PNG export of the poster.');
  } finally {
    await task.destroy();
  }
}

async function prepareFile(field, file) {
  if (preparedFiles.has(file)) return preparedFiles.get(file);
  const extension = file.name.split('.').pop().toLowerCase();
  let mediaType = mimeByExtension[extension];
  if (!allowedTypes[field][section].includes(mediaType)) {
    throw new Error(field === 'cover' ? 'Choose a JPG for the cover image.' : 'Choose a supported file format.');
  }
  const limit = mediaType === 'audio/mpeg' ? 100 : 15;
  if (!file.size || file.size > limit * 1024 * 1024) throw new Error(`Choose a file up to ${limit} MB.`);
  let media = { bytes: file };
  if (mediaType === 'application/pdf') {
    showStatus('Preparing the first page of your PDF…');
    media = await firstPdfPage(file);
    mediaType = 'image/jpeg';
  } else if (mediaType !== 'audio/mpeg') {
    const bitmap = await createImageBitmap(file).catch(() => {
      throw new Error('This image could not be read. Choose a different JPG or PNG.');
    });
    try {
      if (section === 'merch') {
        const { makeMerchCutout } = await import('/admin-merch/cutout.mjs');
        media = await makeMerchCutout(bitmap);
        mediaType = 'image/png';
      } else {
        media.width = bitmap.width;
        media.height = bitmap.height;
      }
    } finally {
      bitmap.close();
    }
  }
  const prepared = { mediaType, ...media };
  preparedFiles.set(file, prepared);
  return prepared;
}

function clearMerchPreview() {
  if (!merchPreview) return;
  if (merchPreviewUrl) URL.revokeObjectURL(merchPreviewUrl);
  merchPreviewUrl = undefined;
  merchPreview.hidden = true;
  merchPreview.querySelector('img').removeAttribute('src');
}

if (merchPreview && canPublish) {
  const picture = form.elements.file;
  picture.addEventListener('change', async () => {
    clearMerchPreview();
    const file = picture.files[0];
    button.disabled = Boolean(file);
    if (!file) {
      status.hidden = true;
      return;
    }
    showStatus('Preparing the product cutout…');
    try {
      const { bytes } = await prepareFile('file', file);
      if (picture.files[0] !== file) return;
      merchPreviewUrl = URL.createObjectURL(bytes);
      merchPreview.querySelector('img').src = merchPreviewUrl;
      merchPreview.hidden = false;
      status.hidden = true;
    } catch (error) {
      if (picture.files[0] !== file) return;
      showStatus(error.message === 'No clear cutout'
        ? 'Try a photo with a clear subject or a transparent PNG.'
        : `Could not prepare the cutout. ${error.message}`, true);
      picture.value = '';
      button.disabled = false;
    } finally {
      if (picture.files[0] === file) button.disabled = merchPreview.hidden;
    }
  });
}

async function adminRequest(body) {
  const response = await fetch('/admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw new Error(result?.error || 'This entry could not be saved. Please try again.');
  }
  return result;
}

let itemsRequest;
let pendingRemoval;

function showItemsStatus(message, failed = false) {
  itemsStatus.textContent = message;
  itemsStatus.classList.toggle('error', failed);
}

function itemRow(item) {
  const row = document.createElement('li');
  row.dataset.itemId = item.id;
  const thumbnail = document.createElement(item.imageUrl ? 'img' : 'span');
  thumbnail.className = 'item-image';
  if (item.imageUrl) {
    thumbnail.src = item.imageUrl;
    thumbnail.alt = '';
    thumbnail.loading = 'lazy';
  }
  const label = document.createElement('span');
  label.className = 'item-label';
  label.textContent = item.label;
  const action = document.createElement('button');
  action.type = 'button';
  action.className = item.removed ? 'secondary' : 'remove';
  action.textContent = item.removed ? 'Add back' : 'Remove';
  action.setAttribute('aria-label', `${action.textContent} ${item.label}`);
  if (item.removed) {
    const state = document.createElement('p');
    state.className = 'hint';
    state.textContent = 'Removed';
    label.append(state);
  }
  action.addEventListener('click', () => {
    if (item.removed) {
      updateItem({ item, button: action }, 'restore');
    } else {
      confirmRemoval(item, action, 'remove');
    }
  });
  const actions = document.createElement('div');
  actions.className = 'item-actions';
  actions.append(action);
  if (item.removed) {
    const hide = document.createElement('button');
    hide.type = 'button';
    hide.className = 'remove';
    hide.textContent = 'Remove from Admin';
    hide.setAttribute('aria-label', `Remove ${item.label} from Admin`);
    hide.addEventListener('click', () => confirmRemoval(item, hide, 'hide-from-admin'));
    actions.append(hide);
  }
  row.append(thumbnail, label, actions);
  return row;
}

function confirmRemoval(item, button, action) {
  const fromAdmin = action === 'hide-from-admin';
  pendingRemoval = { item, button, action };
  removeTitle.textContent = fromAdmin ? 'Remove from Admin?' : 'Remove item?';
  removeConfirm.textContent = fromAdmin ? 'Remove from Admin' : 'Remove';
  removeDescription.textContent = fromAdmin
    ? `“${item.label}” will stay off the ${destination} and disappear from this list. You won’t be able to add it back from Admin.`
    : `Remove “${item.label}” from the ${destination}?`;
  removeDialog.showModal();
}

async function loadGalleryItems(successMessage = '', focusId) {
  itemsRequest?.abort();
  const request = new AbortController();
  itemsRequest = request;
  itemsList.setAttribute('aria-busy', 'true');
  try {
    const response = await fetch(`/admin/${section}?items=1`, { signal: request.signal });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    if (request.signal.aborted) return;
    itemsList.replaceChildren(...result.map(itemRow));
    showItemsStatus(successMessage || (result.length ? '' : 'There are no items in this gallery.'));
    if (focusId !== undefined) {
      const row = [...itemsList.children].find(element => element.dataset.itemId === focusId);
      (row?.querySelector('button') ?? itemsStatus).focus({ preventScroll: true });
    }
  } catch (error) {
    if (!request.signal.aborted) showItemsStatus(error.message || 'Could not load gallery items.', true);
  } finally {
    if (!request.signal.aborted) itemsList.removeAttribute('aria-busy');
  }
}

async function updateItem(pending, action) {
  const row = pending.button.closest('li');
  const controls = row.querySelectorAll('button');
  const fromAdmin = action === 'hide-from-admin';
  const restoring = action === 'restore';
  const wasFocused = row.contains(document.activeElement) || document.activeElement === document.body;
  const neighbor = row.nextElementSibling ?? row.previousElementSibling;
  const focusId = fromAdmin ? neighbor?.dataset.itemId ?? null : pending.item.id;
  for (const control of controls) control.disabled = true;
  showItemsStatus(fromAdmin ? 'Removing from Admin…' : restoring ? 'Adding item back…' : 'Removing item…');
  try {
    await adminRequest({ action, section, id: pending.item.id });
    const success = fromAdmin ? 'Removed from Admin.'
      : restoring ? `Added back to the ${destination}.` : `Removed from the ${destination}.`;
    await loadGalleryItems(success, wasFocused ? focusId : undefined);
  } catch (error) {
    showItemsStatus(error.message, true);
  } finally {
    for (const control of controls) control.disabled = false;
  }
}

removeDialog.querySelector('form').addEventListener('submit', event => {
  if (event.submitter !== removeConfirm) return;
  event.preventDefault();
  const pending = pendingRemoval;
  pendingRemoval = null;
  removeDialog.close();
  if (pending) updateItem(pending, pending.action);
});

if (!button.disabled) loadGalleryItems();

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled) return;
  const fields = new FormData(form);
  draftId ??= crypto.randomUUID();
  const files = ['file', 'cover'].flatMap(field => {
    const file = fields.get(field);
    fields.delete(field);
    return file?.name ? [[field, file]] : [];
  });
  const record = { id: draftId, section, ...Object.fromEntries(fields) };
  const inputs = [...form.querySelectorAll('input:not(:disabled)')];
  inputs.forEach(input => { input.disabled = true; });
  galleryLink.hidden = true;
  button.disabled = true;
  form.setAttribute('aria-busy', 'true');
  try {
    if (files.length) {
      const prepared = {};
      for (const [field, file] of files) {
        const { bytes, mediaType, width, height } = await prepareFile(field, file);
        prepared[field] = { bytes, mediaType };
        const metadata = field === 'file' ? { mediaType, width, height, ...(section === 'merch' ? { cutout: true } : {}) }
          : { [`${field}MediaType`]: mediaType, [`${field}Width`]: width, [`${field}Height`]: height };
        Object.assign(record, metadata);
      }
      showStatus('Uploading…');
      const { plans } = await adminRequest({ ...record, action: 'prepare-upload' });
      await Promise.all(plans.filter(plan => !plan.uploaded).map(async ({ field, uploadUrl }) => {
        const { bytes, mediaType } = prepared[field];
        const upload = await fetch(uploadUrl, { method: 'PUT', body: bytes, headers: { 'Content-Type': mediaType } });
        if (!upload.ok) throw new Error('Upload failed. Please try again with the same files.');
      }));
    }
    showStatus(`Saving to the ${destination}…`);
    await adminRequest({ ...record, action: 'publish' });
    form.reset();
    clearMerchPreview();
    draftId = null;
    showStatus(destination === 'preview' ? 'Added to the preview.' : 'Published to the website.');
    galleryLink.hidden = false;
    loadGalleryItems();
  } catch (error) {
    showStatus(error.message || 'This entry could not be saved.', true);
  } finally {
    button.disabled = false;
    inputs.forEach(input => { input.disabled = false; });
    form.removeAttribute('aria-busy');
  }
});
