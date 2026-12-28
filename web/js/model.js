// Đọc dữ liệu lưới, ảnh và khung hình đã đóng gói cùng bản xem.
;((app, T) => {
  const types = { B: Uint8Array, H: Uint16Array, I: Uint32Array, h: Int16Array, f: Float32Array }

  app.unpack = async function unpack(files, update, signal) {
    const names = Array.isArray(files) ? files : [files]
    const responses = await Promise.all(names.map(async name => {
      const response = await fetch('data/' + name, { signal })
      if (!response.ok || !response.body) throw new Error('Không tải được ' + name)
      return response
    }))
    const lengths = responses.map(response => Number(response.headers.get('Content-Length')))
    const total = lengths.every(size => size > 0) ? lengths.reduce((a, b) => a + b) : 0
    let loaded = 0
    const buffers = await Promise.all(responses.map(response => {
      let source = response.body
      if (update && total) {
        source = source.pipeThrough(new TransformStream({
          transform(chunk, controller) {
            loaded += chunk.byteLength
            update(Math.round(100 * loaded / total))
            controller.enqueue(chunk)
          }
        }))
      }
      return new Response(source.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    }))
    const [data] = buffers
    const headerSize = new DataView(data).getUint32(0, true)
    const header = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, headerSize)))
    if (header.format !== 1) throw new Error('Sai phiên bản dữ liệu nhân vật.')
    // Các phần dùng chung bảng địa chỉ. Mỗi thuộc tính nằm trọn trong một bộ đệm.
    header.read = ([offset, byteCount, type]) => {
      const Type = types[type]
      let local = 4 + headerSize + offset
      for (const buffer of buffers) {
        if (local < buffer.byteLength) return new Type(buffer, local, byteCount / Type.BYTES_PER_ELEMENT)
        local -= buffer.byteLength
      }
      throw new RangeError('Dữ liệu nhân vật bị thiếu.')
    }
    return header
  }

  async function embeddedTexture(bytes) {
    const url = await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(new Blob([bytes], { type: 'image/png' }))
    })
    const texture = await new T.TextureLoader().loadAsync(url)
    texture.colorSpace = T.SRGBColorSpace
    texture.anisotropy = 4
    return texture
  }

  function textileNormal() {
    const size = 128
    const array = new Uint8Array(size * size * 4)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (x + size * y) * 4
        const odd = (Math.floor(x / 8) + Math.floor(y / 8)) % 2
        array[i] = 128 + (odd ? 42 : 17) * Math.sin(Math.PI * x / 4)
        array[i + 1] = 128 + (odd ? 17 : 42) * Math.sin(Math.PI * y / 4)
        array[i + 2] = 249
        array[i + 3] = 255
      }
    }
    const tex = new T.DataTexture(array, size, size)
    tex.wrapS = tex.wrapT = T.RepeatWrapping
    tex.magFilter = T.LinearFilter
    tex.minFilter = T.LinearMipMapLinearFilter
    tex.generateMipmaps = true
    tex.needsUpdate = true
    return tex
  }

  async function makeMaterials(header) {
    const palette = {}
    const weave = textileNormal()
    const fabrics = new Set(['cloth', 'pants', 'dark', 'trim', 'crimson', 'shadowSilk', 'brocade', 'lining', 'cloud'])
    await Promise.all(Object.entries(header.materials).map(async ([name, spec]) => {
      const Surface = name === 'eye' ? T.MeshPhysicalMaterial : T.MeshStandardMaterial
      const material = new Surface({
        color: '#' + spec.color,
        metalness: spec.metalness,
        roughness: spec.roughness,
        side: T.DoubleSide,
        envMapIntensity: spec.metalness > 0.3 ? 1.1 : 0.6,
        alphaTest: spec.alpha ? (name === 'eye' ? 0.45 : 0.19) : 0
      })
      material.name = name
      if (spec.map) material.map = await embeddedTexture(header.read(spec.map))
      if (name === 'skin') {
        material.color.setRGB(1, 1, 1)
        material.roughness = 0.643
        material.envMapIntensity = .47
      }
      if (name === 'mouth') {
        material.roughness = .96
        material.envMapIntensity = .05
      }
      if (name === 'eye') {
        material.userData.irisTint = new T.Vector3(1, 1, 1)
        material.onBeforeCompile = shader => {
          shader.uniforms.irisTint = { value: material.userData.irisTint }
          shader.fragmentShader = 'uniform vec3 irisTint;\n' + shader.fragmentShader.replace('#include <map_fragment>',
            `#include <map_fragment>
             vec2 center = vMapUv.y > .5 ? vec2(.7052,.7032) : vec2(.2925,.2942);
             float edge = smoothstep(.111, .1225, length(vMapUv - center));
             diffuseColor.rgb *= mix(irisTint, vec3(1.), edge);`).replace('#include <lights_fragment_end>', `
             #include <lights_fragment_end>
             // Lift the iris below the upper eyelid while preserving the dark pupil.
             reflectedLight.directDiffuse += diffuseColor.rgb * mix(.69, .22, edge);
             reflectedLight.indirectDiffuse += vec3(.007, .0058, .006) * (1. - edge);`)
        }
        material.clearcoat = .119
        material.clearcoatRoughness = .18
        material.envMapIntensity = .44
        material.roughness = .315
        material.specularIntensity = .26
      }
      if (name === 'catchlight') {
        material.emissive.setRGB(1.,.92,.8)
        material.emissiveIntensity = .99
      }
      if (fabrics.has(name)) {
        material.color.multiplyScalar(['cloth','trim','brocade','lining'].includes(name) ? .91 : 1.21)
        material.normalMap = weave
        material.normalScale.setScalar(0.33)
      }
      if (name.startsWith('hair') || name === 'strand' || name === 'gossamer') {
        material.roughness = .76
        material.envMapIntensity = .23
      }
      if (name === 'browline' || name === 'fuzz') {
        material.roughness = .88
        material.envMapIntensity = .12
      }
      if (spec.nightColor) {
        material.userData.day = material.color.clone()
        material.userData.night = new T.Color('#' + spec.nightColor)
      }
      if (spec.emission) {
        material.emissive.copy(material.color)
        material.emissiveIntensity = spec.emission
      }
      app.finishSurface(name, material)
      palette[name] = material
    }))
    return palette
  }

  function buildGeometry(header, info, materials) {
    const geometry = new T.BufferGeometry()
    const attribute = (key, n, normalized = false) =>
      new T.BufferAttribute(header.read(info[key]), n, normalized)
    geometry.setAttribute('position', attribute('position', 3))
    geometry.setAttribute('normal', attribute('normal', 3, true))
    geometry.setAttribute('skinWeight', attribute('weights', 4, true))
    geometry.setAttribute('skinIndex', attribute('joints', 4))
    for (const target of info.motions || []) {
      const indices = header.read(target.indices)
      const deltas = header.read(target.deltas)
      const size = geometry.getAttribute('position').count * 3
      const motion = new Float32Array(size)
      const turn = new Float32Array(size)
      for (let i = 0; i < indices.length; i++) {
        for (let j = 0; j < 3; j++) {
          motion[indices[i] * 3 + j] = deltas[i * 6 + j] / target.scale
          turn[indices[i] * 3 + j] = deltas[i * 6 + j + 3] / 16000
        }
      }
      geometry.morphTargetsRelative = true
      geometry.morphAttributes.position ??= []
      geometry.morphAttributes.normal ??= []
      geometry.morphAttributes.position.push(new T.BufferAttribute(motion, 3))
      geometry.morphAttributes.normal.push(new T.BufferAttribute(turn, 3))
    }
    if (info.gloss) geometry.setAttribute('gloss', attribute('gloss', 1, true))
    if (info.crease) geometry.setAttribute('crease', attribute('crease', 1, true))
    if (info.tint) {
      geometry.setAttribute('color', attribute('tint', 3, true))
      materials.skin.vertexColors = true
    }
    geometry.setIndex(attribute('indices', 1))
    if (info.uv) {
      geometry.setAttribute('uv', attribute('uv', 2))
    } else {
      // Chiếu sợi vải theo tọa độ khi may để hoa văn đi cùng áo và quần.
      const points = geometry.getAttribute('position')
      const uv = new Float32Array(points.count * 2)
      for (let k = 0; k < points.count; k++) {
        uv[k * 2] = (points.getX(k) + points.getY(k) * 0.65) * 35
        uv[k * 2 + 1] = (points.getZ(k) + points.getY(k) * 0.12) * 35
      }
      geometry.setAttribute('uv', new T.BufferAttribute(uv, 2))
    }
    let first = 0
    const slots = info.segments.map(([name, count], index) => {
      geometry.addGroup(first, count, index)
      first += count
      // The brow's fine hairs share a colour slot with the ponytail in the source.
      if (info.name === 'Lông mày' && name === 'strand') return materials.fuzz
      return materials[name]
    })
    const targets = Object.entries(info.morphs || {}).map(([id, ref]) => ({
      id, indices: header.read(ref.index), offsets: header.read(ref.delta)
    }))
    return { geometry, slots, targets }
  }

  // One-based Blender time before retiming, shared by the VFX and camera.
  app.phaseAt = (clip, state) => {
    const time = Math.min(clip.frames - 1, state.time * state.fps)
    if (!clip.phase) return time + 1
    const index = Math.floor(time)
    return T.MathUtils.lerp(clip.phase[index], clip.phase[Math.ceil(time)], time - index)
  }

  app.readModel = async (files, update, signal) => {
    const header = await app.unpack(files.map(name => app.profile.folder + name), update, signal)
    if (header.character !== app.profile.name) throw new Error('Sai bộ dữ liệu nhân vật.')
    const materials = await makeMaterials(header)
    const parts = header.objects.map(info => ({ info, ...buildGeometry(header, info, materials) }))
    const clips = header.clips.map(clip => ({
      ...clip,
      values: header.read(clip.values),
      tracks: Object.fromEntries(Object.entries(clip.tracks).map(([name, ref]) => [name, header.read(ref)]))
    }))
    const { bones, fps, face, scale, character, studioBytes, measurements } = header
    const studioFiles = header.studioFiles || ['studio-body.bin', 'studio-gear.bin']
    return { bones, clips, parts, fps, face, materials, scale, character, studioBytes, studioFiles, measurements }
  }
})(window.ThanhVan, window.THREE)
