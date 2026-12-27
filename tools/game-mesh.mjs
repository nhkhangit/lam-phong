// Derive the game LOD from the studio mesh. Keep the exact vertex samples used by
// the sliders, bone weights and wind, including split vertices on texture seams.
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync, gunzipSync } from 'node:zlib'
import { MeshoptSimplifier as simplify } from 'meshoptimizer'

const data = new URL('../web/data/', import.meta.url)
const input = gunzipSync(readFileSync(new URL('studio.bin', data)))
const headerSize = input.readUInt32LE()
const header = JSON.parse(input.toString('utf8', 4, 4 + headerSize))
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
  if (material === 'skin') return 42500
  if (material === 'eye') return 3800
  if (material === 'mouth' || material === 'catchlight') return 1100
  if (part.name.startsWith('Phát quan')) return 1400
  // The high collar and sleeve trims frame the face in portrait mode.
  if (part.name.startsWith('Áo') && ['gold', 'lightgold', 'trim', 'thread', 'silver', 'brocade', 'shadowSilk'].includes(material)) return 1500
  if (material === 'lining' || material === 'cloth') return 4500
  if (part.name === 'Lông mi') return 5100
  return 0
}

// Eyebrows consist of six rings per hair. Preserve the full silhouette of
// each hair when seen from the front by replacing its tube with a tapered strip.
function browStrips(indices, positions) {
  const strips = []
  for (let i = 0; i < indices.length; i += 120) {
    const start = indices[i]
    let prev
    for (const t of [0, 2, 3, 5]) {
      const a = start + t * 4
      const width = k => Math.hypot(positions[3 * k] - positions[3 * k + 6], positions[3 * k + 2] - positions[3 * k + 8])
      const left = width(a) > width(a + 1) ? a : a + 1
      if (prev !== undefined) strips.push(prev, prev + 2, left + 2, prev, left + 2, left)
      prev = left
    }
  }
  return strips
}

function hairMesh(triangles, uv, reduce) {
  // Keep detail on the large locks. Fine flyaway fibres use four or five
  // sides per UV ring and should not compete with the main locks for samples.
  const locks = []
  const wisps = []
  for (let i = 0; i < triangles.length; i += 3) {
    const a = uv[2 * triangles[i]]
    const b = uv[2 * triangles[i + 1]]
    const c = uv[2 * triangles[i + 2]]
    const span = Math.max(a, b, c) - Math.min(a, b, c)
    const target = Math.abs(span - .25) < .0001 || Math.abs(span - .2) < .0001 ? wisps : locks
    target.push(triangles[i], triangles[i + 1], triangles[i + 2])
  }
  const result = []
  if (locks.length) {
    for (const i of reduce(new Uint32Array(locks), locks.length * .19 / 3, .00035)) result.push(i)
  }
  if (wisps.length) {
    for (const i of reduce(new Uint32Array(wisps), wisps.length * .038 / 3, .000026)) result.push(i)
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
  const hair = part.name.startsWith('Tóc')
  if (face) {
    // A very narrow seam controls whether the mouth closes in the neutral pose.
    const crease = read(part.crease)
    for (let i = 0; i < count; i++) {
      if (crease[i] > 150) locked[i] = 1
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
    if (hair) result = hairMesh(triangles, read(part.uv), reduce)
    else if (part.name === 'Lông mày') result = browStrips(triangles, positions)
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
  if (part.motion) {
    const motion = part.motion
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
  for (const key of ['values', 'tone', 'wind']) clip[key] = pack(read(clip[key]))
}
const json = Buffer.from(JSON.stringify(header))
const padding = Buffer.alloc(-json.length & 3, 32)
const length = Buffer.alloc(4)
length.writeUInt32LE(json.length + padding.length)
const output = gzipSync(Buffer.concat([length, json, padding, ...chunks]), { level: 9 })
writeFileSync(new URL('game.bin', data), output)
console.log(total, 'triangles,', output.length, 'bytes')
