// Đọc dữ liệu lưới, ảnh và khung hình đã đóng gói cùng bản xem.
;((app, T) => {
  const types = { B: Uint8Array, H: Uint16Array, I: Uint32Array, h: Int16Array, f: Float32Array }

  app.unpack = async function unpack(file, update, signal) {
    const response = await fetch('data/' + file, { signal })
    if (!response.ok || !response.body) throw new Error('Không tải được ' + file)
    const total = Number(response.headers.get('Content-Length'))
    let loaded = 0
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
    const stream = source.pipeThrough(new DecompressionStream('gzip'))
    const data = await new Response(stream).arrayBuffer()
    const headerSize = new DataView(data).getUint32(0, true)
    const header = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, headerSize)))
    if (header.format !== 1) throw new Error('Sai phiên bản dữ liệu nhân vật.')
    header.read = ([offset, byteCount, type]) => {
      const Type = types[type]
      return new Type(data, 4 + headerSize + offset, byteCount / Type.BYTES_PER_ELEMENT)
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
        material.color.setRGB(1.081 * 1.04, .945 * 1.025, .968 * 1.14)
        material.roughness = 0.58
        material.envMapIntensity = .47
      }
      if (name === 'mouth') {
        material.roughness = .96
        material.envMapIntensity = .05
      }
      if (name === 'eye') {
        material.userData.irisTint = new T.Vector3(.60, .52, .49)
        material.onBeforeCompile = shader => {
          shader.uniforms.irisTint = { value: material.userData.irisTint }
          shader.fragmentShader = 'uniform vec3 irisTint;\n' + shader.fragmentShader.replace('#include <map_fragment>',
            `#include <map_fragment>
             vec3 sampleEye = diffuseColor.rgb;
             vec2 center = vMapUv.y > .5 ? vec2(.7052,.7032) : vec2(.2925,.2942);
             vec2 uvIris = vMapUv - center;
             float radius = length(uvIris);
             float underLid = mix(1.46,.462,smoothstep(-.081,.058,uvIris.y));
             float tone = .009 + .017*smoothstep(0.,.034,radius)
                        + .497*smoothstep(.034,.047,radius)
                        + .192*smoothstep(.047,.061,radius)
                        + .045*smoothstep(.061,.087,radius)
                        - .308*smoothstep(.087,.104,radius)
                        - .313*smoothstep(.104,.114,radius)
                        + .076*smoothstep(.114,.126,radius);
             vec3 pigment = irisTint * underLid * tone * (dot(sampleEye,vec3(1.1,.595,.26))+.015);
             diffuseColor.rgb = mix(pigment,sampleEye,smoothstep(.117,.129,radius));`)
        }
        material.clearcoat = .24
        material.clearcoatRoughness = .11
        material.envMapIntensity = .74
        material.roughness = .229
        material.specularIntensity = .52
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
      if (name.startsWith('hair') || name === 'strand') {
        material.roughness = 0.628
        material.envMapIntensity = .29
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
    if (info.motion) {
      const indices = header.read(info.motion.indices)
      const deltas = header.read(info.motion.deltas)
      const size = geometry.getAttribute('position').count * 3
      const motion = new Float32Array(size)
      const turn = new Float32Array(size)
      for (let i = 0; i < indices.length; i++) {
        for (let j = 0; j < 3; j++) {
          motion[indices[i] * 3 + j] = deltas[i * 6 + j] / 1e6
          turn[indices[i] * 3 + j] = deltas[i * 6 + j + 3] / 16000
        }
      }
      geometry.morphTargetsRelative = true
      geometry.morphAttributes.position = [new T.BufferAttribute(motion, 3)]
      geometry.morphAttributes.normal = [new T.BufferAttribute(turn, 3)]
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
      return materials[name]
    })
    const targets = Object.entries(info.morphs || {}).map(([id, ref]) => ({
      id, indices: header.read(ref.index), offsets: header.read(ref.delta)
    }))
    return { geometry, slots, targets }
  }

  app.readModel = async (level, update, signal) => {
    const header = await app.unpack(level === 'studio' ? 'studio.bin' : 'game.bin', update, signal)
    const materials = await makeMaterials(header)
    const parts = header.objects.map(info => ({ info, ...buildGeometry(header, info, materials) }))
    const clips = header.clips.map(clip => ({
      ...clip,
      values: header.read(clip.values),
      tone: clip.tone && header.read(clip.tone),
      wind: clip.wind && header.read(clip.wind)
    }))
    return { bones: header.bones, clips, parts, fps: header.fps, face: header.face, materials }
  }
})(window.ThanhVan, window.THREE)
