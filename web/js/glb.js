// glTF 2.0 in a single binary file. Use the sculpted rest mesh and local bone
// samples, never the transient camera or the skinned vertices of a paused frame.
;((app, T) => {
  const ARRAY_BUFFER = 34962
  const ELEMENT_ARRAY_BUFFER = 34963
  const types = new Map([[Float32Array, 5126], [Uint32Array, 5125], [Uint16Array, 5123], [Uint8Array, 5121]])
  const dimensions = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }
  const orientation = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), -Math.PI / 2)

  class Writer {
    constructor({ character, scale }) {
      // In the viewer both rigs use the same camera coordinates. Export in metres.
      this.scale = scale
      this.doc = {
        asset: { version: '2.0', generator: character + ' · Geometal Games' },
        scene: 0, scenes: [{ name: character, nodes: [] }],
        nodes: [], meshes: [], materials: [], textures: [], images: [], skins: [],
        accessors: [], bufferViews: [], buffers: [{ byteLength: 0 }]
      }
      this.chunks = []
    }

    view(array, target) {
      const doc = this.doc
      const buffer = doc.buffers[0]
      const byteOffset = buffer.byteLength
      const byteLength = array.byteLength
      const padding = -byteLength & 3
      this.chunks.push(array)
      if (padding) this.chunks.push(new Uint8Array(padding))
      buffer.byteLength += byteLength + padding
      return doc.bufferViews.push({ buffer: 0, byteOffset, byteLength, target }) - 1
    }

    accessor(array, type, options = {}) {
      const { target, normalized, bounds } = options
      const width = dimensions[type]
      const count = array.length / width
      const accessor = {
        bufferView: this.view(array, target), componentType: types.get(array.constructor), count, type, normalized
      }
      if (bounds) {
        const min = Array(width).fill(Infinity)
        const max = Array(width).fill(-Infinity)
        for (let i = 0; i < array.length; i += width) {
          for (let j = 0; j < width; j++) {
            min[j] = Math.min(min[j], array[i + j])
            max[j] = Math.max(max[j], array[i + j])
          }
        }
        Object.assign(accessor, { min, max })
      }
      return this.doc.accessors.push(accessor) - 1
    }

    finish() {
      const json = new TextEncoder().encode(JSON.stringify(this.doc))
      const padding = new Uint8Array(-json.length & 3).fill(32)
      const jsonSize = json.length + padding.length
      const binSize = this.doc.buffers[0].byteLength
      const bytes = 28 + jsonSize + binSize
      const header = new Uint32Array([0x46546c67, 2, bytes, jsonSize, 0x4e4f534a])
      const bin = new Uint32Array([binSize, 0x004e4942])
      return new Blob([header, json, padding, bin, ...this.chunks], { type: 'model/gltf-binary' })
    }
  }

  function rig(writer, bones) {
    const { doc } = writer
    const inverse = new Float32Array(16 * bones.length)
    const transforms = []
    const joints = []
    for (const [i, bone] of bones.entries()) {
      const p = new T.Vector3().fromArray(bone.p).multiplyScalar(writer.scale)
      const q = new T.Quaternion().fromArray(bone.q).normalize()
      const matrix = new T.Matrix4()
      const node = { name: bone.name }
      const id = doc.nodes.push(node) - 1
      if (bone.parent < 0) {
        p.applyQuaternion(orientation)
        q.premultiply(orientation)
        doc.scenes[0].nodes.push(id)
      } else {
        const parent = doc.nodes[joints[bone.parent]]
        parent.children ??= []
        parent.children.push(id)
        matrix.copy(transforms[bone.parent])
      }
      node.translation = p.toArray()
      node.rotation = q.toArray()
      matrix.multiply(new T.Matrix4().compose(p, q, new T.Vector3(1, 1, 1)))
      transforms.push(matrix)
      matrix.clone().invert().toArray(inverse, 16 * i)
      joints.push(id)
    }
    doc.skins.push({
      name: doc.scenes[0].name, skeleton: joints[0], joints,
      inverseBindMatrices: writer.accessor(inverse, 'MAT4')
    })
  }

  function positionAt(out, at, source, index, scale = 1) {
    // Blender (Z up, looking down -Y) to glTF (Y up, looking down +Z).
    out[at] = source[index] * scale
    out[at + 1] = source[index + 2] * scale
    out[at + 2] = -source[index + 1] * scale
  }

  function primitive(writer, geometry, rows, indices, material, materialIndex, variant) {
    const count = rows.length
    const source = geometry.attributes
    const p = source.position.array
    const n = source.normal.array
    const position = new Float32Array(3 * count)
    const normal = new Float32Array(3 * count)
    const joints = new Uint8Array(4 * count)
    const weights = new Uint16Array(4 * count)
    const uv = material.map ? new Float32Array(2 * count) : null
    const color = material.vertexColors ? new Uint8Array(4 * count) : null
    const motions = (geometry.morphAttributes.position || []).map((position, index) => ({
      translation: position.array,
      rotation: geometry.morphAttributes.normal[index].array,
      delta: new Float32Array(3 * count),
      turn: new Float32Array(3 * count)
    }))
    for (let i = 0; i < count; i++) {
      const v = rows[i]
      const j = 3 * v
      const len = Math.hypot(n[j], n[j + 1], n[j + 2])
      positionAt(position, 3 * i, p, j, writer.scale)
      if (len > 0) positionAt(normal, 3 * i, n, j, 1 / len)
      else normal[3 * i + 1] = 1
      for (const { delta, turn, translation, rotation } of motions) {
        positionAt(delta, 3 * i, translation, j, writer.scale)
        positionAt(turn, 3 * i, rotation, j)
      }
      for (let k = 0; k < 4; k++) {
        const weight = source.skinWeight.array[4 * v + k]
        weights[4 * i + k] = weight
        joints[4 * i + k] = weight ? source.skinIndex.array[4 * v + k] : 0
      }
      if (uv) {
        uv[2 * i] = source.uv.array[2 * v]
        uv[2 * i + 1] = 1 - source.uv.array[2 * v + 1]
      }
      if (color) {
        const contact = source.crease.getX(v)
        const shade = 1 - .6 * T.MathUtils.smoothstep(contact, .1, .918)
        for (let c = 0; c < 3; c++) color[4 * i + c] = Math.round(source.color.array[j + c] * shade)
        color[4 * i + 3] = 255
      }
    }
    const attr = (array, type, options) => writer.accessor(array, type, { target: ARRAY_BUFFER, ...options })
    const attributes = {
      POSITION: attr(position, 'VEC3', { bounds: true }),
      NORMAL: attr(normal, 'VEC3'),
      JOINTS_0: attr(joints, 'VEC4'),
      WEIGHTS_0: attr(weights, 'VEC4', { normalized: true })
    }
    if (uv) attributes.TEXCOORD_0 = attr(uv, 'VEC2')
    if (color) attributes.COLOR_0 = attr(color, 'VEC4', { normalized: true })
    const result = {
      attributes, material: materialIndex,
      indices: writer.accessor(indices, 'SCALAR', { target: ELEMENT_ARRAY_BUFFER })
    }
    if (variant !== undefined) {
      // glTF does not animate skinned node visibility. Collapse the unused rigid
      // piece (or each identically weighted cord ring) before applying the skin.
      motions.push({ delta: position.map(value => -value), turn: new Float32Array(position.length) })
    }
    if (motions.length) {
      result.targets = motions.map(({ delta, turn }) => ({
        POSITION: attr(delta, 'VEC3', { bounds: true }),
        NORMAL: attr(turn, 'VEC3')
      }))
    }
    return result
  }

  function addPart(writer, { geometry, slots, info }, materials, tracks, mode) {
    const variant = mode === 'all' ? info.cast : undefined
    const { doc } = writer
    const mesh = { name: info.name, primitives: [] }
    const original = geometry.index.array
    // Compact each material separately. A game loader need not upload a copy
    // of the entire multi-material object for each primitive.
    const mapping = new Int32Array(geometry.attributes.position.count).fill(-1)
    for (const group of geometry.groups) {
      const rows = []
      const material = slots[group.materialIndex]
      const local = new Uint32Array(group.count)
      for (let i = 0; i < group.count; i++) {
        const v = original[group.start + i]
        if (mapping[v] === -1) {
          mapping[v] = rows.length
          rows.push(v)
        }
        local[i] = mapping[v]
      }
      for (const row of rows) mapping[row] = -1
      const indices = rows.length < 65536 ? new Uint16Array(local) : local
      mesh.primitives.push(primitive(writer, geometry, rows, indices, material, materials.get(material), variant))
    }
    const node = { name: info.name, mesh: doc.meshes.push(mesh) - 1, skin: 0 }
    const id = doc.nodes.push(node) - 1
    doc.scenes[0].nodes.push(id)
    if (info.motions?.length || variant !== undefined) {
      const names = (info.motions || []).map(motion => motion.track)
      if (variant !== undefined) names.push('Thu gọn')
      mesh.weights = names.map(name => Number(name === 'Thu gọn' && variant))
      mesh.extras = { targetNames: names }
      tracks.push({ node: id, names, variant })
    }
  }

  function animation(writer, model, clip, tracks) {
    // The finishing gesture holds its last sample for one frame, then ends at 3.7 s.
    const count = clip.frames + (clip.cast ? 1 : 0)
    const times = Float32Array.from({ length: count }, (_, i) => i / model.fps)
    const input = writer.accessor(times, 'SCALAR', { bounds: true })
    const channels = []
    const samplers = []
    function channel(node, path, values, type) {
      const output = writer.accessor(values, type)
      const sampler = samplers.push({ input, output, interpolation: 'LINEAR' }) - 1
      channels.push({ sampler, target: { node, path } })
    }
    const stride = model.bones.length * 7
    const q = new T.Quaternion()
    const p = new T.Vector3()
    const previous = new T.Quaternion()
    for (const [i, bone] of model.bones.entries()) {
      const positions = new Float32Array(3 * count)
      const rotations = new Float32Array(4 * count)
      for (let frame = 0; frame < count; frame++) {
        const index = Math.min(frame, clip.frames - 1) * stride + i * 7
        p.fromArray(clip.values, index).multiplyScalar(writer.scale)
        q.fromArray(clip.values, index + 3).normalize()
        if (bone.parent < 0) {
          p.applyQuaternion(orientation)
          q.premultiply(orientation)
        }
        if (frame && q.dot(previous) < 0) q.set(-q.x, -q.y, -q.z, -q.w)
        previous.copy(q)
        p.toArray(positions, 3 * frame)
        q.toArray(rotations, 4 * frame)
      }
      const joint = writer.doc.skins[0].joints[i]
      channel(joint, 'translation', positions, 'VEC3')
      channel(joint, 'rotation', rotations, 'VEC4')
    }
    for (const { node, names, variant } of tracks) {
      const folded = variant !== undefined && variant !== !!clip.cast
      const values = new Float32Array(count * names.length)
      names.forEach((name, index) => {
        if (folded && name !== 'Thu gọn') return
        const samples = clip.tracks[name]
        for (let i = 0; i < count; i++) {
          values[i * names.length + index] = name === 'Thu gọn' ? Number(folded) : samples[Math.min(i, clip.frames - 1)]
        }
      })
      channel(node, 'weights', values, 'SCALAR')
    }
    return { name: clip.name, channels, samplers }
  }

  app.toGLB = async (model, state, mode, signal, report) => {
    const writer = new Writer(model)
    const parts = model.parts.filter(({ info }) => app.hasPart(state, info, mode))
    const tracks = []
    const materials = await app.glbMaterials(writer, parts, signal)
    rig(writer, model.bones)
    for (const [i, part] of parts.entries()) {
      signal.throwIfAborted()
      if (i % 4 === 0) await report('Đang ghép lưới · ' + (i + 1) + '/' + parts.length)
      addPart(writer, part, materials, tracks, mode)
    }
    if (mode !== 'rig') {
      await report('Đang ghi chuyển động…')
      const clips = mode === 'current' ? [model.clips[state.clip]] : model.clips
      writer.doc.animations = clips.map(clip => animation(writer, model, clip, tracks))
    }
    signal.throwIfAborted()
    return writer.finish()
  }
})(window.ThanhVan, window.THREE)
