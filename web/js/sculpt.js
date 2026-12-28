// Các khóa hình trong Blender được áp lên lưới nghỉ trước khi xương làm biến dạng.
;((app, T) => {
  function facialMesh({ geometry, targets }) {
    const position = geometry.getAttribute('position')
    const source = geometry.getAttribute('normal')
    const start = Math.min(...targets.map(t => t.indices[0])) * 3
    const end = (Math.max(...targets.map(t => t.indices.at(-1))) + 1) * 3
    const basis = position.array.slice(start, end)
    const normal = new T.BufferAttribute(Float32Array.from(source.array, n => n / 32767), 3)
    const basisNormals = normal.array.slice(start, end)
    position.setUsage(T.DynamicDrawUsage)
    normal.setUsage(T.DynamicDrawUsage)
    geometry.setAttribute('normal', normal)

    function update(buffer) {
      buffer.clearUpdateRanges()
      buffer.addUpdateRange(start, end - start)
      buffer.needsUpdate = true
    }
    return (values, previous) => {
      if (!targets.some(t => values[t.id] !== previous[t.id])) return
      const points = position.array
      const normals = normal.array
      points.set(basis, start)
      normals.set(basisNormals, start)
      for (const { id, indices, offsets } of targets) {
        const weight = (values[id] || 0) / 100
        if (!weight) continue
        const distance = weight / 1e6
        const rotation = weight / 16000
        for (let i = 0; i < indices.length; i++) {
          const at = indices[i] * 3
          const k = i * 6
          for (let axis = 0; axis < 3; axis++) {
            points[at + axis] += offsets[k + axis] * distance
            normals[at + axis] += offsets[k + axis + 3] * rotation
          }
        }
      }
      // The vertex shader normalizes the blended normals after skinning.
      update(position)
      update(normal)
    }
  }

  function tintControls({ face, materials }) {
    const palette = Object.fromEntries(face.fields.filter(f => f.choices).map(f => [f.id, f.choices]))
    const tones = { strand: .56, hair: 1, hair2: 1.63, hair3: 2.51, gossamer: 2.9, browline: .71, fuzz: .86 }
    return values => {
      const [r, g, b] = palette.skinTone[values.skinTone || 0].rgb
      const [r0, g0, b0] = palette.skinTone[0].rgb
      materials.skin.color.setRGB(r / r0, g / g0, b / b0)
      const iris = palette.iris[values.iris || 0].rgb
      materials.eye.userData.irisTint.fromArray(iris.map((value, i) => value / palette.iris[0].rgb[i]))
      const hair = palette.hairTone[values.hairTone || 0].rgb
      for (const [name, factor] of Object.entries(tones)) {
        const material = materials[name]
        if (!material) continue
        material.color.setRGB(...hair).multiplyScalar(factor)
        if (name === 'browline' || name === 'fuzz') {
          const color = material.color
          color.setRGB(Math.min(color.r, .077), Math.min(color.g, .073), Math.min(color.b, .093))
        }
      }
    }
  }

  app.makeSculpt = model => {
    if (!model.face) return () => {}
    const meshes = model.parts.filter(part => part.targets.length).map(facialMesh)
    const recolor = tintControls(model)
    const defaults = {}
    let previous = {}
    let current
    return (values = defaults) => {
      if (values === current) return
      for (const deform of meshes) deform(values, previous)
      recolor(values)
      current = values
      previous = { ...values }
    }
  }
})(window.ThanhVan, window.THREE)
