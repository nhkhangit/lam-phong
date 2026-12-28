// Exercise the browser exporter itself so its UI, gear snapshot and encoded
// skin are covered by the same regression test.
import assert from 'node:assert/strict'
import { existsSync, createReadStream } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import validator from 'gltf-validator'

const web = fileURLToPath(new URL('../web/', import.meta.url))
const mime = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.bin': 'application/octet-stream', '.png': 'image/png', '.webp': 'image/webp',
  '.woff2': 'font/woff2'
}

function localSite() {
  return createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost')
    const file = path.resolve(web, '.' + (url.pathname === '/' ? '/index.html' : url.pathname))
    const type = mime[path.extname(file)]
    if (!file.startsWith(web) || !type || !existsSync(file)) {
      res.writeHead(404).end()
      return
    }
    res.setHeader('Content-Type', type)
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'")
    createReadStream(file).pipe(res)
  })
}

async function downloadGLB(page) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#download-glb').click()
  ])
  const bytes = await readFile(await file.path())
  assert.equal(bytes.readUInt32LE(8), bytes.length)
  const doc = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)))
  const { issues } = await validator.validateBytes(bytes, { maxIssues: 10 })
  assert.equal(issues.numErrors + issues.numWarnings, 0, JSON.stringify(issues.messages))
  assert.equal(doc.skins[0].joints.length, 90)
  assert.ok(doc.meshes.length > 10 && doc.images.length === 2)
  assert.ok(doc.images.every(item => item.bufferView !== undefined && !item.uri))
  assert.ok(doc.meshes.every(m => m.primitives.every(p => 'WEIGHTS_0' in p.attributes)))
  return doc
}

test('Draft face, independent armor, sword and animation selection survive GLB export', { timeout: 420000 }, async t => {
  const server = localSite()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const browser = await chromium.launch({
    executablePath: [process.env.CHROME_PATH, chromium.executablePath(), '/usr/bin/google-chrome',
      '/usr/bin/chromium'].find(p => p && existsSync(p)),
    headless: true,
    args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage']
  })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 780 } })
  const errors = []
  const packs = []
  page.on('pageerror', err => errors.push(err.message))
  page.on('request', req => {
    if (req.url().endsWith('.bin')) packs.push(path.basename(req.url()))
  })
  page.setDefaultTimeout(100000)
  await page.goto('http://127.0.0.1:' + server.address().port)
  await page.waitForSelector('#loading[hidden]', { state: 'attached' })
  await page.click('[data-motion="5"]')
  await page.click('#show-gear')
  await page.click('[data-color="night"]')
  await page.click('[data-piece="shoulders"][data-side="L"]')
  await page.click('[data-group="weapon"]')
  await page.click('#edit-face')
  await page.click('.preset:nth-child(3)')
  await page.click('#export-face')
  assert.ok(await page.isChecked('#include-sword'))
  const full = await downloadGLB(page)
  const names = full.meshes.map(mesh => mesh.name)
  assert.ok(names.some(name => /Giáp vai.+R$/.test(name)))
  assert.ok(!names.some(name => /Giáp vai.+L$/.test(name)))
  assert.ok(names.some(name => name.startsWith('Kiếm')))
  assert.equal(full.animations.length, 6)
  assert.equal(full.meshes.filter(mesh => mesh.weights).length, 17)
  const hairMesh = full.meshes.find(mesh => mesh.name === 'Tóc • Huyền Vân')
  assert.deepEqual(hairMesh.extras.targetNames, ['Gió nhẹ', 'Ngự phong', 'Làn gió'])
  const robe = full.meshes.find(mesh => mesh.name === 'Tà áo • Phù Vân')
  assert.ok(robe.extras.targetNames.includes('Đá cao'))
  assert.equal(robe.weights.length, 6)
  const hair = full.materials.find(m => m.name === 'hair').pbrMetallicRoughness
  assert.ok(hair.baseColorFactor[0] > .1, 'Hàn Uyên has silver hair')
  await page.selectOption('#animation-set', 'rig')
  await page.uncheck('#include-sword')
  const rig = await downloadGLB(page)
  assert.equal(rig.animations, undefined)
  assert.equal(rig.meshes.length, full.meshes.length - 2)
  assert.ok(rig.meshes.every(m => !m.name.startsWith('Kiếm')))
  assert.deepEqual(packs, ['game.bin'])

  await page.check('[value="studio"]')
  await page.selectOption('#animation-set', 'current')
  const studio = await downloadGLB(page)
  assert.equal(studio.animations.length, 1)
  assert.deepEqual(studio.meshes.map(m => m.name), rig.meshes.map(m => m.name))
  const triangles = doc => doc.meshes.flatMap(m => m.primitives)
    .reduce((sum, p) => sum + doc.accessors[p.indices].count / 3, 0)
  assert.ok(triangles(studio) > triangles(rig))
  assert.deepEqual(packs.sort(), ['game.bin', 'studio-body.bin', 'studio-gear.bin'])
  assert.deepEqual(errors, [])
})
