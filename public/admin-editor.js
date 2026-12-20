import { videoThumbnailTime } from './video-link.mjs';

const form = document.querySelector('form[data-section]');
const button = form.querySelector('button[type="submit"]');
const status = document.querySelector('#save-status');
const galleryLink = document.querySelector('.gallery-link');
const { section, destination } = form.dataset;
const mimeByExtension = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', pdf: 'application/pdf', mp3: 'audio/mpeg',
};
const allowedTypes = {
  file: { events: ['image/jpeg', 'image/png', 'application/pdf'], merch: ['image/jpeg', 'image/png'], music: ['audio/mpeg'] },
  cover: { music: ['image/jpeg'] },
  thumbnail: { video: ['image/jpeg', 'image/png'] },
};
let draftId;
const preparedFiles = new WeakMap();

function updateThumbnailField() {
  if (section !== 'video') return;
  const { videoUrl, thumbnail } = form.elements;
  let timestamp = null;
  try { timestamp = videoThumbnailTime(new URL(videoUrl.value)); } catch {}
  const hasTimestamp = Number.isFinite(timestamp);
  form.querySelector('.timestamp-thumbnail').hidden = !hasTimestamp;
  thumbnail.disabled = !hasTimestamp;
  thumbnail.required = hasTimestamp;
}

form.elements.videoUrl?.addEventListener('input', updateThumbnailField);
updateThumbnailField();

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
    media.width = bitmap.width;
    media.height = bitmap.height;
    bitmap.close();
  }
  const prepared = { mediaType, ...media };
  preparedFiles.set(file, prepared);
  return prepared;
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

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled) return;
  const fields = new FormData(form);
  draftId ??= crypto.randomUUID();
  const files = ['file', 'cover', 'thumbnail'].flatMap(field => {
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
        const metadata = field === 'file' ? { mediaType, width, height }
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
    draftId = null;
    showStatus(destination === 'preview' ? 'Added to the preview.' : 'Published to the website.');
    galleryLink.hidden = false;
  } catch (error) {
    showStatus(error.message || 'This entry could not be saved.', true);
  } finally {
    button.disabled = false;
    inputs.forEach(input => { input.disabled = false; });
    updateThumbnailField();
    form.removeAttribute('aria-busy');
  }
});
