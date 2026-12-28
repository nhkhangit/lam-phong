// Từng vệt khí dùng tọa độ của bộ xương và nhịp khung của Action gốc.
;((app, T) => {
  function material(solid, intensity) {
    const shader = new T.ShaderMaterial({
      side: T.DoubleSide,
      transparent: true,
      depthWrite: solid,
      blending: solid ? T.NormalBlending : T.AdditiveBlending,
      uniforms: { weight: intensity },
      defines: solid ? { SCALE: 1 } : {},
      vertexShader: `
        attribute vec4 pigment;
        varying vec4 ink;
        varying vec3 normalAtPoint;
        void main() {
          ink = pigment;
          #ifdef SCALE
            normalAtPoint = normalize(normalMatrix * normal);
          #endif
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        varying vec4 ink;
        varying vec3 normalAtPoint;
        uniform float weight;
        void main() {
          vec3 radiance = ink.rgb;
          float opacity = weight * ink.a;
          #ifdef SCALE
            vec3 n = normalize(normalAtPoint);
            float rim = pow(1.0 - min(abs(n.z),1.), 2.2);
            radiance *= .46 + .38 * max(dot(n,normalize(vec3(-.4,.8,.53))),0.);
            radiance += rim * vec3(.051,.187,.129);
          #else
            opacity *= .32;
          #endif
          gl_FragColor = vec4(radiance,opacity);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    })
    shader.forceSinglePass = !solid
    return shader
  }

  function ramp(t, start, end) {
    const x = Math.min(1, Math.max(0, (t - start) / (end - start)))
    return x * x * (3 - 2 * x)
  }

  function spell(header, info, parent) {
    const positions = header.read(info.points)
    const lights = info.light && header.read(info.light)
    const opacity = info.opacity && header.read(info.opacity)
    const power = opacity && lights && header.read(info.power)
    const geometry = new T.BufferGeometry()
    const coords = new T.BufferAttribute(new Float32Array(info.count * 3), 3)
    coords.setUsage(T.DynamicDrawUsage)
    geometry.setAttribute('position', coords)
    geometry.setAttribute('pigment', new T.BufferAttribute(header.read(info.colors), 4))
    geometry.setIndex(new T.BufferAttribute(header.read(info.indices), 1))
    const intensity = { value: 0 }
    const surfaces = []
    if (info.solid > 0) {
      geometry.addGroup(0, info.solid, surfaces.length)
      surfaces.push(material(true, intensity))
    }
    geometry.addGroup(info.solid, geometry.index.count - info.solid, surfaces.length)
    surfaces.push(material(false, intensity))
    const mesh = new T.Mesh(geometry, surfaces)
    mesh.name = info.name
    mesh.visible = false
    mesh.frustumCulled = false
    mesh.renderOrder = 10
    parent.add(mesh)
    const [start, full, hold, end] = info.times

    function sample(frame, lamp) {
      const f = frame - start
      const current = Math.floor(f)
      const t = f - current
      const a = current * coords.array.length
      const b = Math.min(a + coords.array.length, positions.length - coords.array.length)
      const step = info.step
      const lo = info.lo
      for (let j = 0; j < coords.array.length; j++) {
        const value = positions[j + a]
        coords.array[j] = lo[j % 3] + (value + (positions[j + b] - value) * t) * step[j % 3]
      }
      coords.needsUpdate = true
      if (info.solid) geometry.computeVertexNormals()
      const next = Math.min(current + 1, end - start)
      intensity.value = opacity ? T.MathUtils.lerp(opacity[current], opacity[next], t) :
        ramp(frame, start, full) * (1 - ramp(frame, hold, end))
      if (!lights) return
      for (let axis = 0; axis < 3; axis++) {
        lamp.position.setComponent(axis, T.MathUtils.lerp(lights[current * 3 + axis], lights[next * 3 + axis], t))
      }
      lamp.intensity = power ? T.MathUtils.lerp(power[current], power[next], t) : info.power * intensity.value
    }

    return { mesh, sample, clip: info.clip, start, end, lights }
  }

  app.makeEffects = (root, status) => {
    const group = new T.Group()
    group.name = 'Chiêu thức • Thanh Vân'
    root.add(group)
    const items = []
    const packs = new Map()
    const lamps = [0, 1].map(() => {
      const light = new T.PointLight(0x64ffdb, 0, 1.6, 2)
      group.add(light)
      return light
    })

    async function load(file) {
      packs.set(file, 'loading')
      try {
        const header = await app.unpack(file)
        items.push(...header.effects.map(info => spell(header, info, group)))
        packs.set(file, 'ready')
      } catch (error) {
        console.error(error)
        packs.set(file, 'failed')
      }
      app.invalidate()
    }

    return function display(state, frame) {
      const cast = state.clip === 6
      const file = cast ? 'nhat-chi.bin' : 'moves.bin'
      const needed = state.displayEffects && (cast || state.clip < 3)
      if (!state.displayEffects && packs.get(file) === 'failed') packs.delete(file)
      if (needed && !packs.has(file)) load(file)
      status.hidden = !needed || packs.get(file) === 'ready'
      if (!status.hidden) {
        const message = packs.get(file) === 'failed' ? 'Bật lại hiệu ứng để tải lại' : 'Đang tải hiệu ứng…'
        if (status.textContent !== message) status.textContent = message
      }
      let used = 0
      for (const item of items) {
        item.mesh.visible = needed && item.clip === state.clip && frame >= item.start && frame <= item.end
        if (!item.mesh.visible) continue
        const lamp = item.lights ? lamps[used++] : null
        if (lamp) lamp.color.setHex(cast ? 0xffb948 : 0x64ffdb)
        item.sample(frame, lamp)
      }
      for (let i = used; i < lamps.length; i++) lamps[i].intensity = 0
    }
  }
})(window.ThanhVan, window.THREE)
