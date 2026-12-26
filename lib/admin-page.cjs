const { sections } = require('./gallery-content.cjs')

const sectionFields = {
  events: `<label for="file">Poster</label>
    <input id="file" name="file" type="file" accept=".jpg,.jpeg,.png,.pdf" required>
    <p class="hint">JPG, PNG or PDF. The first page of a PDF becomes the poster.</p>
    <label for="date">Event date</label>
    <input id="date" name="date" type="date" required>
    <label for="ticketUrl">Ticket link <span class="hint">(optional)</span></label>
    <input id="ticketUrl" name="ticketUrl" type="url" maxlength="2048">
    <p class="hint">Tickets stay linked through the event date in London.</p>`,
  video: `<label for="videoUrl">Video URL</label>
    <input id="videoUrl" name="videoUrl" type="url" maxlength="2048" required>
    <p class="hint">YouTube videos use their published thumbnail and play from the beginning.</p>`,
  music: `<label for="file">MP3 file</label>
    <input id="file" name="file" type="file" accept=".mp3,audio/mpeg" required>
    <label for="cover">Cover image (JPG)</label>
    <input id="cover" name="cover" type="file" accept=".jpg,.jpeg,image/jpeg" required>
    <label for="title">Song name</label>
    <input id="title" name="title" maxlength="150" required>
    <label for="artist">Artist</label>
    <input id="artist" name="artist" maxlength="150" required>`,
  merch: `<label for="file">Product picture</label>
    <input id="file" name="file" type="file" accept=".jpg,.jpeg,.png" required>
    <p class="hint">The background is removed automatically. Check the preview before publishing.</p>
    <figure id="merch-preview" hidden>
      <img alt="Merch cutout preview">
    </figure>
    <label for="description">Product description</label>
    <input id="description" name="description" maxlength="150" required>
    <label for="storeUrl">Web store link</label>
    <input id="storeUrl" name="storeUrl" type="url" maxlength="2048" required>`,
}

function renderAdminPage({ signedIn = false, invalidLogin = false, section, storageAvailable = false, isPreview = true } = {}) {
  const signOut = `<form method="post" action="/admin">
      <button class="sign-out" name="action" value="sign-out">Sign out</button>
    </form>`
  const signIn = `<form class="editor" method="post" action="/admin${section ? '/' + section : ''}">
        ${invalidLogin ? '<p class="error" role="alert">Username or password is incorrect.</p>' : ''}
        <label for="username">Username</label>
        <input id="username" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="128" required>
        <label for="password">Password</label>
        <div class="password-field">
          <input id="password" name="password" type="password" autocomplete="current-password" autocapitalize="none" spellcheck="false" maxlength="128" required>
          <button type="button" class="password-toggle" aria-controls="password" aria-label="Show password" hidden>Show</button>
        </div>
        <button name="action" value="sign-in">Sign in</button>
      </form>`
  const dashboard = `<ul class="sections">
        ${Object.entries(sections).map(([id, name]) => `<li><a href="/admin/${id}">${name}</a></li>`).join('')}
      </ul>
      ${signOut}`
  const editor = signedIn && section
  const galleryHash = section === 'video' ? 'videos' : section
  const editorContent = editor ? `<form class="editor" data-section="${section}" data-destination="${isPreview ? 'preview' : 'website'}">
        ${sectionFields[section]}
        ${storageAvailable ? '' : '<p class="hint" role="status">Saving is unavailable until storage is connected.</p>'}
        <button type="submit"${storageAvailable ? '' : ' disabled'}>${isPreview ? 'Add to preview' : 'Publish to website'}</button>
        <p id="save-status" role="status" hidden></p>
      </form>
      <p class="gallery-link" hidden><a href="/#${galleryHash}">Open the ${sections[section]} gallery</a></p>
      <section class="manage-items" aria-labelledby="gallery-items-title">
        <h2 id="gallery-items-title">Gallery items</h2>
        <p id="items-status" class="hint" role="status" tabindex="-1">${storageAvailable ? 'Loading gallery items…' : 'Gallery storage is unavailable.'}</p>
        <ul id="gallery-items"></ul>
      </section>
      <dialog id="remove-item" aria-labelledby="remove-item-title" aria-describedby="remove-item-description">
        <form method="dialog">
          <h2 id="remove-item-title">Remove item?</h2>
          <p id="remove-item-description"></p>
          <div class="dialog-actions">
            <button type="submit" class="secondary" value="cancel" autofocus>Cancel</button>
            <button type="submit" class="remove" value="remove">Remove</button>
          </div>
        </form>
      </dialog>` : ''
  const content = editor ? editorContent : signedIn ? dashboard : signIn

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>Admin · ONDE ANDA</title>
  <style>
    :root {
      color-scheme: light;
      background: #f8f6ec;
      color: #263822;
      font: 16px/1.5 system-ui, sans-serif;
    }
    * { box-sizing: border-box }
    body {
      min-height: 100vh;
      margin: 0;
      display: grid;
      place-items: center;
      padding: 32px 24px;
    }
    main { width: min(100%, 360px) }
    h1 { font-size: 30px; line-height: 1.15; margin: 0 0 26px }
    .editor { display: flex; flex-direction: column; gap: 8px }
    #merch-preview { background: #435d35; padding: 10px; margin: 0 0 12px }
    #merch-preview img {
      display: block;
      width: 100%;
      height: 150px;
      object-fit: contain;
      filter: drop-shadow(0 5px 7px rgb(18 31 12 / 36%));
    }
    input, button { font: inherit; border-radius: 4px }
    input {
      width: 100%;
      border: 1px solid #72806b;
      background: #fffef9;
      color: inherit;
      padding: 10px 12px;
      margin-bottom: 12px;
    }
    button {
      border: 1px solid #3e5931;
      background: #3e5931;
      color: #fffef9;
      padding: 10px 14px;
      cursor: pointer;
    }
    button:hover { background: #304626 }
    button:disabled { opacity: .6; cursor: default }
    .password-field {
      display: flex;
      align-items: stretch;
      gap: 8px;
      margin-bottom: 12px;
    }
    .password-field input { min-width: 0; margin-bottom: 0 }
    .password-toggle {
      flex: 0 0 4.5rem;
      padding-inline: 8px;
      background: transparent;
      color: inherit;
    }
    .password-toggle:hover { background: #e8ebdf }
    :focus-visible { outline: 2px solid #3e5931; outline-offset: 3px }
    .error { color: #962e2e; margin: 0 0 4px }
    .hint { margin: 0 0 8px; color: #4a5746; font-size: .875rem }
    .hint.error { color: #962e2e }
    a { color: inherit; text-underline-offset: 3px }
    .back { display: inline-block; margin-bottom: 12px }
    .sections { list-style: none; padding: 0; margin: 0 0 20px }
    .sections li { border-bottom: 1px solid #c9cdbf }
    .sections a { display: block; padding: 12px 0; text-decoration: none }
    .sections a:hover { text-decoration: underline }
    .sign-out {
      background: transparent;
      border-color: transparent;
      color: inherit;
      padding-inline: 0;
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    .sign-out:hover { background: transparent; color: #3e5931 }
    .manage-items { border-top: 1px solid #c9cdbf; margin-top: 28px; padding-top: 18px }
    .manage-items h2, #remove-item h2 { font-size: 19px; margin: 0 0 8px }
    #gallery-items { list-style: none; margin: 0; padding: 0 }
    #gallery-items li {
      display: grid;
      grid-template-columns: 3rem minmax(0, 1fr) auto;
      align-items: center;
      gap: 10px;
      padding: 10px 0;
      border-bottom: 1px solid #c9cdbf;
      font-size: .875rem;
    }
    .item-image { width: 3rem; height: 3rem; object-fit: contain; background: #e8ebdf }
    .item-label { overflow-wrap: anywhere }
    .item-label .hint { margin: 0 }
    .item-actions { display: grid; gap: 6px }
    .item-actions button { padding-inline: 8px }
    button.remove { border-color: #963737; background: transparent; color: #842e2e }
    button.remove:hover { background: #f3e5e0 }
    button.secondary { background: transparent; color: inherit }
    button.secondary:hover { background: #e8ebdf }
    #remove-item {
      width: min(360px, calc(100% - 32px));
      border: 1px solid #72806b;
      border-radius: 6px;
      background: #fffef9;
      color: inherit;
      padding: 20px;
      overflow-wrap: anywhere;
    }
    #remove-item::backdrop { background: rgb(26 39 22 / 55%) }
    .dialog-actions { display: flex; justify-content: flex-end; gap: 8px }
  </style>
</head>
<body>
  <main>
    ${editor ? '<a class="back" href="/admin">Back to Admin</a>' : ''}
    <h1>${editor ? sections[section] : 'Admin'}</h1>
    ${content}
  </main>
  ${editor ? '<script type="module" src="/admin-editor.js?v=8"></script>' : ''}
  ${signedIn ? '' : '<script defer src="/admin-sign-in.js?v=1"></script>'}
</body>
</html>`
}

module.exports = { renderAdminPage }
