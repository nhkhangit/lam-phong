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
    const lights = header.read(info.light)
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
      const b = a + coords.array.length
      const step = info.step
      const lo = info.lo
      for (let j = 0; j < coords.array.length; j++) {
        const value = positions[j + a]
        coords.array[j] = lo[j % 3] + (value + (positions[j + b] - value) * t) * step[j % 3]
      }
      coords.needsUpdate = true
      if (info.solid) geometry.computeVertexNormals()
      for (let axis = 0; axis < 3; axis++) {
        const k = current * 3 + axis
        lamp.position.setComponent(axis, lights[k] + t * (lights[k + 3] - lights[k]))
      }
      intensity.value = ramp(frame, start, full) * (1 - ramp(frame, hold, end))
      lamp.intensity = info.power * intensity.value
    }

    return { mesh, sample, clip: info.clip, start, end }
  }

  app.makeEffects = async root => {
    const header = await app.unpack('moves.bin')
    const effects = new T.Group()
    effects.name = 'Chiêu thức • Thanh Vân'
    root.add(effects)
    const items = header.effects.map(info => spell(header, info, effects))
    const lamps = [0, 1].map(() => {
      const light = new T.PointLight(0x64ffdb, 0, 1.6, 2)
      effects.add(light)
      return light
    })
    // Mọi khung đều xác định trực tiếp từ thời gian. Tua ngược cũng cho đúng vệt cũ.
    return function display(state) {
      const frame = 1 + state.time * header.fps
      let used = 0
      for (const item of items) {
        item.mesh.visible = state.displayEffects && item.clip === state.clip &&
                            frame > item.start && frame < item.end
        if (item.mesh.visible) item.sample(frame, lamps[used++])
      }
      for (let i = used; i < lamps.length; i++) lamps[i].intensity = 0
    }
  }
})(window.ThanhVan, window.THREE)
