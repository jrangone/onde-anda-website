const sections = ['Events', 'Video', 'Music', 'Merch']

function renderAdminPage({ signedIn = false, invalidLogin = false } = {}) {
  const content = signedIn
    ? `<ul class="sections">
        ${sections.map((section) => `<li>${section}</li>`).join('')}
      </ul>
      <form method="post" action="/admin">
        <button class="sign-out" name="action" value="sign-out">Sign out</button>
      </form>`
    : `<form class="sign-in" method="post" action="/admin">
        ${invalidLogin ? '<p class="error" role="alert">Username or password is incorrect.</p>' : ''}
        <label for="username">Username</label>
        <input id="username" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="128" required>
        <label for="password">Password</label>
        <input id="password" name="password" type="password" autocomplete="current-password" maxlength="128" required>
        <button name="action" value="sign-in">Sign in</button>
      </form>`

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
    .sign-in { display: flex; flex-direction: column; gap: 8px }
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
    :focus-visible { outline: 2px solid #3e5931; outline-offset: 3px }
    .error { color: #962e2e; margin: 0 0 4px }
    .sections { list-style: none; padding: 0; margin: 0 0 20px }
    .sections li { padding: 12px 0; border-bottom: 1px solid #c9cdbf }
    .sign-out {
      background: transparent;
      border-color: transparent;
      color: inherit;
      padding-inline: 0;
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    .sign-out:hover { background: transparent; color: #3e5931 }
  </style>
</head>
<body>
  <main>
    <h1>Admin</h1>
    ${content}
  </main>
</body>
</html>`
}

module.exports = { renderAdminPage }
