const { randomBytes } = require('node:crypto')
const { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs')
const { dirname, join } = require('node:path')
const { galleryInventory } = require('./gallery-inventory.cjs')

if (process.env.VERCEL_ENV === 'production' && !process.env.BLOB_STORE_ID && !process.env.BLOB_READ_WRITE_TOKEN) {
  throw new Error('Connect the production Blob store before deploying the live admin.')
}

// Keep the signing key in the server bundle, outside the static output.
writeFileSync(
  join(__dirname, '../lib/admin-preview-key.json'),
  JSON.stringify({ key: randomBytes(32).toString('hex') }),
  { mode: 0o600 }
)

const pdfDirectory = join(__dirname, '../public/admin-pdf')
const galleryHtml = readFileSync(join(__dirname, '../public/index.html'), 'utf8')
writeFileSync(join(__dirname, '../lib/built-in-gallery.json'), JSON.stringify(galleryInventory(galleryHtml)))

const merchDirectory = join(__dirname, '../public/admin-merch')
const onnxDist = dirname(require.resolve('onnxruntime-web/wasm'))
for (const file of ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
  copyFileSync(join(onnxDist, file), join(merchDirectory, file))
}

mkdirSync(pdfDirectory, { recursive: true })
for (const file of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
  copyFileSync(require.resolve(`pdfjs-dist/build/${file}`), join(pdfDirectory, file))
}
const pdfPackage = dirname(require.resolve('pdfjs-dist/package.json'))
for (const directory of ['cmaps', 'iccs', 'standard_fonts', 'wasm']) {
  cpSync(join(pdfPackage, directory), join(pdfDirectory, directory), { recursive: true })
}
