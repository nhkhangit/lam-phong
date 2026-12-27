// Tải lưới dùng cho game trước. Hiệu ứng chỉ cần khi chọn bài võ.
;((app, T) => {
  const canvas = document.getElementById('viewport')
  const loading = document.getElementById('loading')
  const state = app.state

  async function start() {
    const renderer = new T.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' })
    renderer.outputColorSpace = T.SRGBColorSpace
    renderer.toneMapping = T.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.06
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = T.PCFSoftShadowMap
    const world = app.makeWorld(renderer)
    const message = loading.querySelector('output')
    const model = await app.readModel('game', percent => {
      message.textContent = percent === 100 ? 'Đang dựng cảnh…' : 'Đang tải nhân vật · ' + percent + '%'
    })
    const character = app.makeCharacter(model, world.scene)
    const effectStatus = document.getElementById('effect-status')
    let effects
    let pending = false
    let failed = false
    function showEffects(state) {
      if (effects) return effects(state)
      const needed = state.displayEffects && state.clip < 3
      effectStatus.hidden = !needed
      if (!needed) failed = false
      if (pending || failed || !needed) return
      pending = true
      effectStatus.textContent = 'Đang tải hiệu ứng…'
      app.makeEffects(character.root).then(display => {
        effects = display
        effectStatus.hidden = true
        app.invalidate()
      }).catch(error => {
        console.error(error)
        pending = false
        failed = true
        effectStatus.textContent = 'Bật lại hiệu ứng để tải lại'
      })
    }
    const render = app.makeGlow(renderer)
    const lens = app.makeCamera(canvas, document.getElementById('player'))

    let wasPlaying = state.running
    let viewport = ''
    function resolution() {
      // Lấy mẫu dày hơn khi dừng để thấy rõ lọn tóc, đường thêu và vảy rồng.
      wasPlaying = state.running
      const detailed = !state.running
      const width = Math.max(1, canvas.clientWidth)
      const height = Math.max(1, canvas.clientHeight)
      const budget = width < 760 ? (detailed ? 1650000 : 820000) : (detailed ? 3700000 : 2280000)
      const target = detailed ? Math.max(2, window.devicePixelRatio) : window.devicePixelRatio
      const ratio = Math.min(target, detailed ? 2.5 : 1.65, Math.sqrt(budget / (width * height)))
      const dimensions = [width, height, ratio].join('/')
      if (dimensions === viewport) return
      viewport = dimensions
      renderer.setDrawingBufferSize(width, height, ratio)
    }

    let needsResize = true
    function resize() {
      needsResize = true
      app.invalidate()
    }
    lens.frame()
    const showTime = app.bindControls(model, lens, character)
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    observer.observe(document.getElementById('player'))
    observer.observe(document.getElementById('shortcuts'))
    observer.observe(document.getElementById('face-panel'))
    observer.observe(document.getElementById('gear'))

    let last = 0
    function tick(now) {
      const delta = last && loading.hidden ? Math.min((now - last) * 0.001, 0.25) : 0
      last = now
      if (state.running && !state.scrubbing) {
        state.time = (state.time + delta * state.speed) % state.duration
        app.invalidate()
      }
      if (needsResize || wasPlaying !== state.running) {
        resolution()
        lens.frame()
        needsResize = false
      }
      lens.update()
      if (!state.invalidated) return
      state.invalidated = false
      character.applyPose(state)
      showEffects(state)
      world.shadow(character.anchors)
      showTime()
      render(world.scene, lens.camera)
      if (!loading.hidden) loading.hidden = true
    }
    canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault()
      loading.textContent = 'Đang khôi phục cảnh 3D…'
      loading.hidden = false
    })
    document.addEventListener('visibilitychange', () => { last = 0 })
    canvas.addEventListener('webglcontextrestored', () => app.invalidate())
    renderer.setAnimationLoop(tick)
  }

  start().catch(error => {
    console.error(error)
    loading.querySelector('span')?.remove()
    loading.querySelector('output').textContent = 'Không thể mở nhân vật. Hãy kiểm tra mạng và dùng trình duyệt có WebGL 2.'
    const retry = loading.querySelector('button')
    retry.hidden = false
    retry.onclick = () => location.reload()
  })
})(window.ThanhVan, window.THREE)
