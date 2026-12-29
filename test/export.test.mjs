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

// A stitch across the split in the back of the robe can stretch across
// both legs during a high kick. Check each triangle and its bone influences.
function checkBackEmbroidery(doc, primitive, ids, contents) {
  const { POSITION, JOINTS_0, WEIGHTS_0 } = primitive.attributes
  const xyz = contents(POSITION, Float32Array)
  const joints = contents(JOINTS_0, Uint8Array)
  const weights = contents(WEIGHTS_0, Uint16Array)
  const bones = doc.skins[0].joints.map(id => doc.nodes[id].name)
  const side = vertex => xyz[3 * vertex] > 0 ? '.L' : '.R'
  for (let i = 0; i < ids.length; i += 3) {
    const panel = side(ids[i])
    assert.equal(side(ids[i + 1]), panel, 'Stitch crosses the back vent')
    assert.equal(side(ids[i + 2]), panel, 'Stitch crosses the back vent')
  }
  for (let i = 0; i < joints.length; i++) {
    if (!weights[i]) continue
    const bone = bones[joints[i]]
    assert.ok(bone.endsWith(side(Math.floor(i / 4))), 'Stitch attached to opposite panel via ' + bone)
  }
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

  // Blender discards collapsed faces that the glTF validator permits.
  const binary = 28 + bytes.readUInt32LE(12)
  function contents(index, ArrayType) {
    const accessor = doc.accessors[index]
    const view = doc.bufferViews[accessor.bufferView]
    const offset = binary + (view.byteOffset || 0) + (accessor.byteOffset || 0)
    const columns = { SCALAR: 1, VEC3: 3, VEC4: 4 }
    return new ArrayType(bytes.buffer, bytes.byteOffset + offset, accessor.count * columns[accessor.type])
  }
  for (const mesh of doc.meshes) {
    for (const primitive of mesh.primitives) {
      const accessor = doc.accessors[primitive.indices]
      const ids = contents(primitive.indices, accessor.componentType === 5123 ? Uint16Array : Uint32Array)
      if (mesh.name === 'Thêu • Sóng biếc') checkBackEmbroidery(doc, primitive, ids, contents)
      for (let i = 0; i < ids.length; i += 3) {
        const a = ids[i], b = ids[i + 1], c = ids[i + 2]
        if (a === b || a === c || b === c) assert.fail(mesh.name + ' has a collapsed triangle')
      }
    }
  }
  return doc
}

test('Lâm Phong • portrait, armor, sword and casting variants', { timeout: 660000 }, t => checkExport(t, false))
test('Vân Ly • portrait, armor, embroidery and scale', { timeout: 660000 }, t => checkExport(t, true))

async function checkExport(t, female) {
  const name = female ? 'Vân Ly' : 'Lâm Phong'
  const server = localSite()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const browser = await chromium.launch({
    executablePath: [process.env.CHROME_PATH, chromium.executablePath(), '/usr/bin/google-chrome',
      '/usr/bin/chromium'].find(p => p && existsSync(p)),
    headless: true,
    args: [
      '--ignore-gpu-blocklist', '--disable-dev-shm-usage',
      ...(process.platform === 'linux' && process.env.DISPLAY
        ? ['--enable-gpu', '--use-gl=angle', '--use-angle=gl', '--ozone-platform=x11']
        : ['--enable-unsafe-swiftshader'])
    ]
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
  await page.goto('http://127.0.0.1:' + server.address().port + (female ? '/?nhan-vat=van-ly' : '/'))
  await page.waitForSelector('#loading[hidden]', { state: 'attached' })
  assert.equal(await page.locator('.identity h1').textContent(), name)
  assert.equal(await page.locator('[data-motion]').count(), female ? 6 : 7)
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
  assert.equal(full.scenes[0].name, name)
  assert.equal(full.skins[0].name, name)
  assert.equal(full.animations.length, female ? 6 : 7)
  assert.equal(full.meshes.filter(mesh => mesh.weights).length, female ? 13 : 35)
  const body = full.meshes.find(m => m.name === 'Cơ thể • ' + name)
  const top = Math.max(...body.primitives.map(p => full.accessors[p.attributes.POSITION].max[1]))
  // The clothed mesh omits the feet inside the boots. Its crown is measured
  // from the floor, including the soles, in the standing bind pose.
  const crown = female ? 1.771 : 1.933
  assert.ok(Math.abs(top - crown) < .004, 'crown height in metres including footwear')
  assert.equal(names.some(s => s.startsWith('Hoa tai')), female)
  assert.equal(names.some(s => s.startsWith('Găng')), !female)
  const locks = full.meshes.find(m => m.name === (female ? 'Tóc • Dải mây' : 'Tóc • Huyền Vân'))
  assert.deepEqual(locks.extras.targetNames, female ? ['Ngự phong', 'Làn gió', 'Võ thế'] :
    ['Gió nhẹ', 'Ngự phong', 'Làn gió', 'Kiếm chỉ'])
  const robe = full.meshes.find(m => m.name.startsWith('Tà áo •'))
  assert.ok(robe.extras.targetNames.includes('Đá cao'))
  assert.equal(robe.weights.length, female ? 6 : 9)
  if (female) {
    assert.ok(names.includes('Thêu • Sóng biếc'))
    const lotus = full.meshes.find(m => m.name === 'Thêu • Liên Trì')
    assert.ok(lotus.extras.targetNames.includes('Lướt trái'))
  } else {
    const cast = full.animations[6]
    assert.ok(cast.name.includes('Nhất Chỉ Phá Không'))
    assert.ok(Math.abs(full.accessors[cast.samplers[0].input].max[0] - 3.7) < .00001)
    const guard = full.meshes.find(m => m.name === 'Giáp vai • Hạc Dực.R')
    assert.equal(guard.weights.at(-1), 1)
    assert.equal(guard.extras.targetNames.at(-1), 'Thu gọn')
  }
  const hair = full.materials.find(m => m.name === 'hair').pbrMetallicRoughness
  assert.ok(hair.baseColorFactor[0] > .1, 'silver preset')
  await page.selectOption('#animation-set', 'rig')
  await page.uncheck('#include-sword')
  const rig = await downloadGLB(page)
  assert.equal(rig.animations, undefined)
  assert.equal(rig.meshes.length, full.meshes.length - (female ? 2 : 5))
  assert.ok(rig.meshes.every(m => !m.name.includes('Hạc Dực.R')))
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
  assert.deepEqual(packs.sort(), ['game.bin', 'studio-body.bin', 'studio-gear.bin', 'studio-hair.bin'])
  assert.deepEqual(errors, [])
}
