// Derive the game LOD from the studio mesh. Keep the exact vertex samples used by
// the sliders, bone weights and wind, including split vertices on texture seams.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { gzipSync, gunzipSync } from 'node:zlib'
import { MeshoptSimplifier as simplify } from 'meshoptimizer'

const character = process.argv[2] || 'lam-phong'
if (!['lam-phong', 'van-ly'].includes(character)) throw new Error('Choose lam-phong or van-ly')
const data = new URL('../web/data/' + (character === 'van-ly' ? 'van-ly/' : ''), import.meta.url)
const studioFiles = ['studio-body.bin', 'studio-gear.bin']
if (existsSync(new URL('studio-hair.bin', data))) studioFiles.splice(1, 0, 'studio-hair.bin')
const files = studioFiles.map(file => readFileSync(new URL(file, data)))
const input = Buffer.concat(files.map(file => gunzipSync(file)))
const headerSize = input.readUInt32LE()
const header = JSON.parse(input.toString('utf8', 4, 4 + headerSize))
header.studioFiles = studioFiles
header.studioBytes = files.reduce((total, file) => total + file.byteLength, 0)
const types = { B: Uint8Array, H: Uint16Array, I: Uint32Array, h: Int16Array, f: Float32Array }
const chunks = []
let size = 0

function read([offset, count, type]) {
  const ArrayType = types[type]
  const start = input.byteOffset + 4 + headerSize + offset
  return new ArrayType(input.buffer, start, count / ArrayType.BYTES_PER_ELEMENT)
}

function pack(array) {
  const type = Object.keys(types).find(key => types[key] === array.constructor)
  if (!type) throw new Error('Unsupported array type')
  const pad = -size & 3
  chunks.push(Buffer.alloc(pad), Buffer.from(array.buffer, array.byteOffset, array.byteLength))
  size += pad + array.byteLength
  return [size - array.byteLength, array.byteLength, type]
}

function subset(source, rows, columns) {
  const result = new source.constructor(rows.length * columns)
  for (let row = 0; row < rows.length; row++) {
    for (let c = 0; c < columns; c++) result[row * columns + c] = source[rows[row] * columns + c]
  }
  return result
}

// A morph is a sparse list of offsets. Re-sort it by new vertex number so the
// browser can update just the affected range when the user drags a handle.
function remapOffsets(indices, deltas, kept) {
  const old = read(indices)
  const lookup = new Map()
  old.forEach((v, i) => lookup.set(v, i))
  const used = []
  const rows = []
  kept.forEach((v, i) => {
    if (lookup.has(v)) {
      used.push(i)
      rows.push(lookup.get(v))
    }
  })
  if (!used.length) throw new Error('Morph lost during simplification')
  const IndexType = kept.length < 65536 ? Uint16Array : Uint32Array
  return [pack(new IndexType(used)), pack(subset(read(deltas), rows, 6))]
}

function budget(material, part) {
  if (material === 'skin') return 49000
  if (part.name.startsWith('Hoa tai')) return 1100
  if (material === 'satinInk') return 1700
  if (material === 'mouth' || material === 'catchlight') return 1100
  if (part.name.startsWith('Phát quan')) return 1600
  if (part.name.startsWith('Giao lĩnh')) return 2200
  if (['moonSilk', 'pearlSilk', 'mistSilk', 'wovenInk', 'silkInk', 'celadon', 'river', 'silvery'].includes(material)) return 4500
  return 0
}

// Fine strands are tubes with a UV seam and three sides. Simplifying their
// triangles in isolation leaves broken tips. Keep continuous ribbons instead,
// using two original vertices per ring so skinning and wind follow the curve.
function ribbons(indices, uv, positions, loose) {
  const result = []
  const ring = 18
  if (indices.length % ring !== 0) return null
  let strand = 0
  for (let start = 0; start < indices.length;) {
    let end = start
    while (end + ring < indices.length && indices[end + 2] === indices[end + ring + 1]) end += ring
    if (uv[2 * indices[start] + 1] !== 0 || uv[2 * indices[end + 2] + 1] < .9999) return null
    // Choose the widest strip in the portrait view. Stay on that side down
    // the entire length of the strand to avoid twists as the head turns.
    if (strand++ % 2 === 0) {
      const count = (end - start) / ring + 1
      const mid = start + Math.floor(count / 2) * ring
      let side = 0
      let width = 0
      for (const offset of [0, 6, 12]) {
        const a = indices[mid + offset] * 3
        const b = indices[mid + offset + 1] * 3
        const projected = Math.hypot(positions[b] - positions[a], positions[b + 2] - positions[a + 2])
        if (projected > width) {
          width = projected
          side = offset
        }
      }
      // Flyaways cross the bright sky. Keep their full arc at the silhouette.
      const stride = loose ? 1 : (count > 30 ? 3 : 2)
      for (let i = start; i <= end; i += stride * ring) {
        const j = Math.min(end, i + (stride - 1) * ring)
        const a = indices[i + side]
        const b = indices[i + side + 1]
        const c = indices[j + side + 2]
        const d = indices[j + side + 5]
        result.push(a, b, c, a, c, d)
      }
    }
    start = end + ring
  }
  return result
}

function hairMesh(triangles, uv, positions, reduce, loose) {
  const locks = []
  const wisps = []
  for (let i = 0; i < triangles.length; i += 3) {
    const a = uv[2 * triangles[i]]
    const b = uv[2 * triangles[i + 1]]
    const c = uv[2 * triangles[i + 2]]
    const span = Math.max(a, b, c) - Math.min(a, b, c)
    const fine = Math.abs(span - 1 / 3) < .0001
    const target = fine ? wisps : locks
    target.push(triangles[i], triangles[i + 1], triangles[i + 2])
  }
  const result = []
  if (locks.length) {
    for (const i of reduce(new Uint32Array(locks), locks.length * .225 / 3, .00035)) result.push(i)
  }
  if (wisps.length) {
    const strips = ribbons(wisps, uv, positions, loose) || reduce(new Uint32Array(wisps), wisps.length * .12 / 3, .000026)
    for (const i of strips) result.push(i)
  }
  return result
}

// A collapsed tube can leave the same triangle in both directions. Materials
// are already double-sided. Keep one copy so DCC importers see the same mesh.
function distinctTriangles(source) {
  const seen = new Set()
  const faces = []
  for (let i = 0; i < source.length; i += 3) {
    const a = source[i]
    const b = source[i + 1]
    const c = source[i + 2]
    if (a === b || b === c || a === c) continue
    const low = Math.min(a, b, c)
    const high = Math.max(a, b, c)
    const middle = a + b + c - low - high
    const key = [low, middle, high].join('/')
    if (seen.has(key)) continue
    seen.add(key)
    faces.push(a, b, c)
  }
  return faces
}

function simplifyMesh(part) {
  const positions = read(part.position)
  const normals = Float32Array.from(read(part.normal), v => v / 32767)
  const count = positions.length / 3
  const indices = read(part.indices)
  part.studioTriangles = indices.length / 3
  const locked = new Uint8Array(count)
  const first = new Int16Array(count).fill(-1)
  const segments = []
  let cursor = 0
  for (const [material, length] of part.segments) {
    const triangles = new Uint32Array(indices.subarray(cursor, cursor + length))
    for (const v of triangles) {
      if (first[v] !== -1 && first[v] !== segments.length) locked[v] = 1
      first[v] = segments.length
    }
    segments.push({ material, triangles })
    cursor += length
  }
  const face = Boolean(part.crease)
  const hair = part.uv && /^(Tóc|Chân tóc|Búi tóc)/.test(part.name)
  const loose = segments.some(segment => segment.material === 'gossamer')
  if (face) {
    // Keep the eyelid contour and the closed lip line intact when sculpting.
    const crease = read(part.crease)
    for (let i = 0; i < count; i++) {
      const x = Math.abs(positions[3 * i])
      const y = positions[3 * i + 1]
      const z = positions[3 * i + 2]
      const lid = y < -.076 && z > 1.773 && z < 1.808 && x > .009 && x < .057
      if (crease[i] > 150 || lid) locked[i] = 1
    }
  }

  const remap = new Int32Array(count).fill(-1)
  const kept = []
  const reduced = []
  const ratio = part.group === 'halo' ? .079 : .105
  part.segments = []
  for (const { material, triangles } of segments) {
    const target = budget(material, part) || Math.max(12, Math.round(triangles.length / 3 * ratio))
    function reduce(source, budget, weight) {
      const flags = ['Sparse', 'ErrorAbsolute', 'RegularizeLight']
      if (hair) flags.push('Permissive')
      const [indices] = simplify.simplifyWithAttributes(
        source, positions, 3, normals, 3, [weight, weight, weight], locked,
        Math.min(source.length, Math.round(budget) * 3), face ? .002 : .015, flags
      )
      return indices
    }
    let result
    if (hair) result = hairMesh(triangles, read(part.uv), positions, reduce, loose)
    // Keep rings intact on the decorative cords that fold away during Nhất Chỉ.
    else if (part.name.startsWith('Tơ vàng') || part.name === 'Lông mày' ||
             part.name === 'Lông mi' || material === 'eye') result = triangles
    else result = reduce(triangles, target, face ? .009 : .0012)
    result = distinctTriangles(result)
    if (!result.length) throw new Error(part.name + ' lost material ' + material)
    for (const v of result) {
      if (remap[v] < 0) {
        remap[v] = kept.length
        kept.push(v)
      }
      reduced.push(remap[v])
    }
    part.segments.push([material, result.length])
  }
  const IndexType = kept.length < 65536 ? Uint16Array : Uint32Array
  part.indices = pack(new IndexType(reduced))
  const attributes = { position: 3, normal: 3, weights: 4, joints: 4, uv: 2, tint: 3, crease: 1, gloss: 1 }
  for (const [key, width] of Object.entries(attributes)) {
    if (part[key]) part[key] = pack(subset(read(part[key]), kept, width))
  }
  for (const shape of Object.values(part.morphs || {})) {
    const [index, delta] = remapOffsets(shape.index, shape.delta, kept)
    Object.assign(shape, { index, delta })
  }
  for (const motion of part.motions || []) {
    const [indices, deltas] = remapOffsets(motion.indices, motion.deltas, kept)
    Object.assign(motion, { indices, deltas })
  }
  console.log(part.name, indices.length / 3, '→', reduced.length / 3)
  return reduced.length / 3
}

await simplify.ready
if (header.format !== 1) throw new Error('Unsupported studio file')
for (const material of Object.values(header.materials)) {
  if (material.map) material.map = pack(read(material.map))
}
const total = header.objects.map(simplifyMesh).reduce((a, b) => a + b)
for (const clip of header.clips) {
  clip.values = pack(read(clip.values))
  for (const key of Object.keys(clip.tracks)) clip.tracks[key] = pack(read(clip.tracks[key]))
}
const json = Buffer.from(JSON.stringify(header))
const padding = Buffer.alloc(-json.length & 3, 32)
const length = Buffer.alloc(4)
length.writeUInt32LE(json.length + padding.length)
const output = gzipSync(Buffer.concat([length, json, padding, ...chunks]), { level: 9 })
writeFileSync(new URL('game.bin', data), output)
console.log(total, 'triangles,', output.length, 'bytes')
