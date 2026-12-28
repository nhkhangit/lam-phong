// Xoay quanh điểm nhìn thật. Máy bám theo từng chiêu cho tới khi người xem chạm vào cảnh.
;((app, T) => {
  const plan = window.THANH_VAN_CAMERA
  const radians = T.MathUtils.degToRad
  const heightAngle = radians(plan.pitch)
  const slope = fov => 2 * Math.tan(radians(fov) / 2)
  const { state } = app
  app.makeCamera = (canvas, panel, clips) => {
    const camera = new T.PerspectiveCamera(plan.fov, 1, .018, 170)
    const controls = new T.OrbitControls(camera, canvas)
    controls.enableDamping = true
    controls.dampingFactor = .155
    controls.minPolarAngle = .25
    controls.minDistance = .47
    controls.maxDistance = 36
    controls.zoomSpeed = .92
    controls.panSpeed = .82
    controls.target.set(0,1,0)
    const title = document.querySelector('.identity')
    const gear = document.getElementById('gear')
    const shortcuts = document.getElementById('shortcuts')
    const rig = document.querySelector('.rig')
    const studio = document.getElementById('face-panel')
    const angles = document.getElementById('angles')
    const guide = document.getElementById('compare')
    const direction = new T.Vector3()
    let manual = false
    let closeSculpt = false
    let aspect = 1
    let verticalRatio = 1
    let previousFit = 1
    let original

    controls.addEventListener('change', () => app.invalidate())
    controls.addEventListener('start', () => { manual = true })

    function place(az, elevation, distance) {
      const cos = Math.cos(elevation)
      direction.set(Math.sin(az) * cos, Math.sin(elevation), Math.cos(az) * cos)
      camera.position.copy(controls.target).addScaledVector(direction, distance)
    }
    function aim() {
      const { clip } = state
      const current = clips[clip]
      if (current.cast) {
        // Match the side camera. In portrait, keep the hand and both feet on screen.
        const span = state.gear.halo ? 3.06 : 2.12
        const width = T.MathUtils.clamp(aspect * span, 2.06, 3.58)
        const distance = Math.max(span, width / aspect) * verticalRatio / slope(camera.fov)
        controls.maxDistance = Math.max(36, distance * 1.6)
        controls.target.set(width / 2 - .88, state.gear.halo ? 1.11 : .87, 0)
        place(0, radians(1.65), distance)
        return
      }
      const samples = (state.gear.halo ? plan.halo : plan.tracks)[clip]
      const at = T.MathUtils.clamp(app.phaseAt(current, state) - 1, 0, samples.length - 1)
      const i = Math.floor(at)
      const j = Math.min(i + 1, samples.length - 1)
      const read = index => T.MathUtils.lerp(samples[i][index], samples[j][index], at - i)
      const width = T.MathUtils.lerp(read(4), read(5), Math.min(1, aspect * 9 / 16))
      const span = Math.max(read(3), width / aspect)
      const distance = span * verticalRatio / slope(camera.fov)
      controls.maxDistance = Math.max(36, distance * 1.6)
      controls.target.set(read(0), read(2), read(1))
      place(radians(plan.azimuth[clip]), heightAngle, distance)
    }
    function stopInertia() {
      controls.enableDamping = false
      controls.update()
      controls.enableDamping = true
    }
    function frame(reset = false) {
      const width = Math.max(1, canvas.clientWidth)
      const height = Math.max(1, canvas.clientHeight)
      let top = width < 790 ? 64 : 23
      let bottom = panel.offsetHeight ? height - panel.getBoundingClientRect().top + 3 : 8
      let right = 0
      let margin = 0
      let offsetY = 0
      if (state.editing) {
        const box = studio.getBoundingClientRect()
        const horizontal = box.left > width * .32
        right = horizontal ? width - box.left + 5 : 0
        top = Math.max(0, angles.getBoundingClientRect().bottom + 4)
        bottom = height - guide.getBoundingClientRect().top + 4
        if (!horizontal) bottom = Math.max(bottom, height - box.top)
        if (height < 510 && horizontal) { top = 29; bottom = 32 }
      } else {
        if (height <= 455) top = 14
        if (!gear.hidden) {
          const box = gear.getBoundingClientRect()
          if (box.left > width * .34) {
            right = width - box.left + 6
            const header = title.getBoundingClientRect()
            if (header.right + 40 > (width - right) / 2) top = header.bottom + 3
          } else {
            bottom = height - box.top + 8
          }
        } else {
          const box = shortcuts.getBoundingClientRect()
          if (box.left < width / 2) {
            // Hai lối tắt nằm trên dòng thời gian khi dùng màn hình dọc.
            top = Math.max(top, rig.getBoundingClientRect().bottom + 3)
            bottom = height - box.top + 3
            // Bù khoảng trống dưới chân trong tư thế bay.
            if (state.clip === 4) offsetY = Math.min(16, (box.top - top) * .03)
          } else {
            margin = width - box.left + 5
          }
        }
      }
      const usableWidth = Math.max(width * .27, width - right - 2 * margin)
      const usableHeight = Math.max(height * .205, height - top - bottom)
      verticalRatio = height / usableHeight
      aspect = usableWidth / usableHeight
      camera.aspect = width / height
      camera.setViewOffset(width, height, right / 2, (bottom - top) / 2 - offsetY, width, height)
      const fit = verticalRatio * Math.max(1, (state.editing ? .75 : .73) / aspect)
      if (reset) {
        manual = false
        stopInertia()
      }
      if (manual) {
        camera.position.sub(controls.target).multiplyScalar(fit / previousFit).add(controls.target)
      } else if (!state.editing) aim()
      previousFit = fit
      camera.updateProjectionMatrix()
      controls.update()
      app.invalidate()
    }

    function portrait(az=0, reset=false) {
      stopInertia()
      manual = true
      const span = closeSculpt ? .258 : .418
      const distance = reset ? span * previousFit / slope(camera.fov) : controls.getDistance()
      if (closeSculpt) controls.target.set(0, 1.795, .102)
      else controls.target.set(0, 1.825, .073)
      place(radians(az), radians(1.6), distance)
      controls.update()
      app.invalidate()
    }
    function sculpt(active) {
      if (closeSculpt === active) return
      closeSculpt = active
      const az = T.MathUtils.radToDeg(controls.getAzimuthalAngle())
      portrait(Math.abs(az) > 94 ? 0 : az, true)
    }
    function enter() {
      original = { position: camera.position.clone(), target: controls.target.clone(), manual, fit: previousFit }
      manual = false
      camera.fov = 13
      controls.minDistance = .54
      controls.maxDistance = 8
      frame()
      portrait(0, true)
    }
    function leave() {
      stopInertia()
      camera.fov = plan.fov
      controls.minDistance = .47
      controls.maxDistance = 36
      camera.position.copy(original.position)
      controls.target.copy(original.target)
      manual = original.manual
      previousFit = original.fit
      original = null
      frame()
    }
    function zoom(factor) {
      camera.position.sub(controls.target).multiplyScalar(factor).add(controls.target)
      controls.update()
      app.invalidate()
    }
    function update() {
      if (!manual && !state.editing) aim()
      const clearance = (controls.target.y - .043) / Math.max(.04, controls.getDistance())
      controls.maxPolarAngle = Math.PI / 2 + Math.asin(T.MathUtils.clamp(clearance, 0, .91))
      controls.update()
    }
    return { camera, controls, frame, enter, leave, update, portrait, zoom, sculpt }
  }
})(window.ThanhVan, window.THREE)
