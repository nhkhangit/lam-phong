// Gắn các điểm kéo vào đỉnh lưới. Dùng cùng thông số và lịch sử với các thanh chỉnh.
;((app, T) => {
  const markers = [
    // Vị trí khi nghỉ, thông số ngang, thông số dọc, chiều tăng dọc và thông số khi nhìn nghiêng.
    { at: [0, -169, 1779], x: 'noseWidth', y: 'noseLength', down: true, profile: 'noseTip' },
    { at: [22, -150, 1750], x: 'mouthWidth', y: 'lipArc', profile: 'projection' },
    { at: [0, -139, 1706], x: 'chinWidth', y: 'chinLength', down: true, profile: 'chinProfile' },
    { at: [45, -140, 1815], x: 'eyeWidth', y: 'eyeHeight' },
    { at: [39, -146, 1833], x: 'browLength', y: 'browLevel' },
    { at: [53, -121, 1787], x: 'cheekbones', y: 'cheeks' },
    { at: [49, -91, 1739], x: 'jaw', y: 'faceLength', down: true },
    { at: [-23, -158, 1869], x: 'bangs', y: 'fringe', down: true, single: true }
  ]

  function nearest(points, target, subset) {
    const v = new T.Vector3()
    let best = Infinity
    let vertex = 0
    const length = subset ? subset.length : points.count
    for (let i = 0; i < length; i++) {
      const index = subset ? subset[i] : i
      const distance = v.fromBufferAttribute(points, index).distanceToSquared(target)
      if (distance < best) {
        vertex = index
        best = distance
      }
    }
    return vertex
  }

  app.makeFaceGrips = (model, actor, lens, edit) => {
    const canvas = document.getElementById('viewport')
    const layer = document.getElementById('grips')
    const toggle = document.getElementById('sculpt')
    const readout = document.getElementById('grip-readout')
    const spec = new Map(model.face.fields.map(row => [row.id, row]))
    const body = model.parts.findIndex(part => part.targets.some(t => t.id === 'jaw'))
    const hair = model.parts.findIndex(part => part.targets.some(t => t.id === 'fringe'))
    const grips = []
    const projected = new T.Vector3()
    const aim = new T.Vector3(0, 1.795, .09)
    const cameraDir = new T.Vector3()
    let drag = null
    let enabled = false
    let hovered = null

    function axes(point) {
      const side = Math.sign(cameraDir.x)
      const profile = Math.abs(cameraDir.x) > .7 && point.profile
      return {
        x: profile || point.x,
        y: profile && point.y === 'lipArc' ? 'mouthLevel' : point.y,
        horizontal: profile ? -side : point.sign,
        vertical: point.down ? 1 : -1
      }
    }
    function showValues(pair, values) {
      const describe = name => spec.get(name).label + '  ' + Math.round(values[name] || 0)
      readout.textContent = '↔ ' + describe(pair.x) + '    ↕ ' + describe(pair.y)
      readout.hidden = false
    }
    function end(cancelled) {
      if (!drag) return
      const { button, pointerId } = drag
      drag = null
      layer.classList.remove('pulling')
      document.body.classList.remove('sculpting')
      button.classList.remove('grabbed')
      if (button.hasPointerCapture(pointerId)) button.releasePointerCapture(pointerId)
      readout.hidden = true
      edit.end(cancelled)
    }
    function begin(event, point) {
      if (!enabled || drag || !event.isPrimary || event.button !== 0) return
      event.preventDefault()
      const pair = axes(point)
      const button = point.button
      button.setPointerCapture(event.pointerId)
      const initial = edit.start(spec.get(pair.x).section, pair)
      drag = { button, pointerId: event.pointerId, x: event.clientX, y: event.clientY,
        initial, pair, scale: 100 / Math.min(120, Math.max(54, point.span * .27)) }
      layer.classList.add('pulling')
      document.body.classList.add('sculpting')
      button.classList.add('grabbed')
      showValues(pair, initial)
    }
    function move(event) {
      if (event.pointerId !== drag?.pointerId) return
      const { x, y, scale, initial, pair } = drag
      const value = (field, offset) => T.MathUtils.clamp(Math.round((initial[field] || 0) + offset * scale), -100, 100)
      if (event.clientX === x && event.clientY === y) {
        edit.update(initial)
        showValues(pair, initial)
        return
      }
      const next = { ...initial,
        [pair.x]: value(pair.x, (event.clientX - x) * pair.horizontal),
        [pair.y]: value(pair.y, (event.clientY - y) * pair.vertical) }
      edit.update(next)
      showValues(pair, next)
    }

    function add(item, sign) {
      const index = item.single ? hair : body
      const mesh = actor.meshes[index]
      const subset = item.single ? model.parts[index].targets.find(t => t.id === 'fringe').indices : null
      const target = new T.Vector3(...item.at).multiplyScalar(.001)
      target.x = Math.abs(target.x) * sign
      const vertex = nearest(mesh.geometry.attributes.position, target, subset)
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'face-point'
      button.dataset.field = item.x
      button.dataset.side = String(sign)
      const point = { ...item, mesh, vertex, button, sign }
      button.addEventListener('pointerdown', event => begin(event, point))
      button.addEventListener('pointermove', move)
      button.addEventListener('pointerup', e => { if (drag?.pointerId === e.pointerId) end(false) })
      for (const event of ['pointercancel', 'lostpointercapture']) {
        button.addEventListener(event, e => { if (drag?.pointerId === e.pointerId) end(true) })
      }
      button.addEventListener('pointerenter', () => {
        hovered = point
        if (!drag) showValues(axes(point), app.state.face)
      })
      button.addEventListener('pointerleave', () => {
        if (hovered === point) hovered = null
        if (!drag) readout.hidden = true
      })
      button.addEventListener('click', event => {
        if (!event.detail) edit.select(spec.get(item.x).section)
      })
      layer.append(button)
      grips.push(point)
    }
    for (const item of markers) {
      add(item, item.single ? -1 : 1)
      if (item.at[0] && !item.single) add(item, -1)
    }
    function enable(on) {
      if (!on) end(true)
      enabled = on
      hovered = null
      readout.hidden = true
      layer.hidden = !enabled
      toggle.setAttribute('aria-pressed', String(on))
      lens.sculpt(on)
      app.invalidate()
    }
    toggle.addEventListener('click', () => enable(!enabled))
    window.addEventListener('blur', () => end(true))

    function sync(comparing) {
      if (!enabled) return
      layer.hidden = comparing
      if (comparing) {
        readout.hidden = true
        return
      }
      const camera = lens.camera
      camera.updateMatrixWorld()
      cameraDir.copy(camera.position).sub(aim).normalize()
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      const size = .205 * h * camera.projectionMatrix.elements[5] / (2 * aim.distanceTo(camera.position))
      const diameter = T.MathUtils.clamp(size * .088, 16, 34)
      layer.style.setProperty('--hit', diameter + 'px')
      const used = []
      for (const point of grips) {
        const { button, mesh, sign, at } = point
        point.span = size
        mesh.getVertexPosition(point.vertex, projected)
        projected.applyMatrix4(mesh.matrixWorld).project(camera)
        const x = w * (.5 + .5 * projected.x)
        const y = h * (.5 - .5 * projected.y)
        const farSide = at[0] && sign * cameraDir.x < -.37
        const busy = used.some(p => Math.hypot(x - p.x, y - p.y) < diameter * .77)
        const behind = cameraDir.z < -.1 || projected.z > 1 || projected.z < -1
        button.hidden = drag?.button !== button && (behind || farSide || busy || x < 0 || x > w || y < 0 || y > h)
        if (button.hidden) continue
        used.push({ x, y })
        button.style.transform = 'translate(' + x + 'px,' + y + 'px) translate(-50%,-50%)'
        const pair = axes(point)
        button.setAttribute('aria-label', spec.get(pair.x).label + ', ' + spec.get(pair.y).label)
      }
      if (!drag && hovered?.button.hidden) readout.hidden = true
    }
    return { sync, reset: () => enable(false), cancel: () => end(true), active: () => !!drag }
  }
})(window.ThanhVan, window.THREE)
