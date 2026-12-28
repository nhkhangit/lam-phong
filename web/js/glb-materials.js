// Bake the iris shader and skin tint into standard sRGB textures. No custom
// shader or external image is needed when another application opens the GLB.
;((app) => {
  const linear = Float32Array.from({ length: 256 }, (_, i) => {
    const value = i / 255
    return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4
  })

  function srgb(value) {
    return 255 * (value < .0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - .055)
  }

  function smooth(a, b, x) {
    const u = Math.min(1, Math.max(0, (x - a) / (b - a)))
    return u * u * (3 - 2 * u)
  }

  function skin(pixels, color) {
    const warmth = [.866, .520, .441]
    const lookup = color.map((tone, channel) =>
      Uint8ClampedArray.from(linear, c => srgb(.925 * c * tone + .075 * warmth[channel])))
    for (let i = 0; i < pixels.length; i += 4) {
      for (let c = 0; c < 3; c++) pixels[i + c] = lookup[c][pixels[i + c]]
    }
  }

  function iris({ data, width, height }, tint) {
    // The Blender texture already contains the lid shadow and the iris pattern.
    for (const [cx, cy] of [[.7052, .7032], [.2925, .2942]]) {
      for (let row = Math.floor((1 - cy - .13) * height); row < (1 - cy + .13) * height; row++) {
        const y = 1 - (row + .5) / height - cy
        for (let col = Math.floor((cx - .13) * width); col < (cx + .13) * width; col++) {
          const radius = Math.hypot((col + .5) / width - cx, y)
          if (radius >= .1225) continue
          const edge = smooth(.111, .1225, radius)
          const i = 4 * (row * width + col)
          for (let c = 0; c < 3; c++) {
            data[i + c] = srgb(linear[data[i + c]] * (tint[c] * (1 - edge) + edge))
          }
        }
      }
    }
  }

  async function bake(material) {
    const image = material.map.image
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    context.drawImage(image, 0, 0)
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
    const color = material.color.toArray()
    if (material.name === 'skin') skin(pixels.data, color)
    if (material.name === 'eye') iris(pixels, material.userData.irisTint.toArray())
    context.putImageData(pixels, 0, 0)
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
    canvas.width = canvas.height = 1
    if (!blob) throw new Error('Không ghi được ảnh vật liệu.')
    return new Uint8Array(await blob.arrayBuffer())
  }

  app.glbMaterials = async (writer, parts, signal) => {
    const { doc } = writer
    const ids = new Map()
    for (const material of new Set(parts.flatMap(part => part.slots))) {
      signal.throwIfAborted()
      const color = material.color.clone()
      if (material.name === 'skin') color.setRGB(1, 1, 1)
      if (/^(hair|strand)/.test(material.name)) color.multiplyScalar(1.24)
      const pbr = {
        baseColorFactor: [...color.toArray().map(c => Math.min(1, c)), 1],
        metallicFactor: material.metalness,
        roughnessFactor: material.roughness
      }
      const out = { name: material.name, doubleSided: true, pbrMetallicRoughness: pbr }
      if (material.alphaTest) {
        out.alphaMode = 'MASK'
        out.alphaCutoff = material.alphaTest
      }
      if (material.map) {
        const bufferView = writer.view(await bake(material))
        const source = doc.images.push({ name: material.name, mimeType: 'image/png', bufferView }) - 1
        pbr.baseColorTexture = { index: doc.textures.push({ source }) - 1 }
      }
      const glow = material.emissive.clone().multiplyScalar(material.emissiveIntensity).toArray()
      const peak = Math.max(...glow)
      if (peak > 0) out.emissiveFactor = glow.map(value => value / Math.max(1, peak))
      if (peak > 1) {
        doc.extensionsUsed = ['KHR_materials_emissive_strength']
        out.extensions = { KHR_materials_emissive_strength: { emissiveStrength: peak } }
      }
      ids.set(material, doc.materials.push(out) - 1)
    }
    return ids
  }
})(window.ThanhVan)
