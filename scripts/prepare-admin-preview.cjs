const { randomBytes } = require('node:crypto')
const { writeFileSync } = require('node:fs')
const { join } = require('node:path')

// Keep the signing key in the server bundle, outside the static output.
writeFileSync(
  join(__dirname, '../lib/admin-preview-key.json'),
  JSON.stringify({ key: randomBytes(32).toString('hex') }),
  { mode: 0o600 }
)
