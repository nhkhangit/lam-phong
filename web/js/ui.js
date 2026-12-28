// Phát và tua từng bài tập, chọn trang bị và trở về từ bàn chỉnh mặt.
;((app) => {
  const find = selector => document.querySelector(selector)
  const all = selector => Array.from(document.querySelectorAll(selector))
  const pressed = (button, value) => button.setAttribute('aria-pressed', String(value))
  const moves = [
    [[1,'Thủ thế'],[13,'Đấm trái'],[24,'Đấm phải'],[35,'Đòn thấp'],[47,'Về thủ'],
     [58,'Móc lên'],[78,'Móc ngang'],[92,'Thu tay'],[100,'Tụ khí'],[114,'Long Quyền'],[139,'Thu quyền']],
    [[1,'Thủ thế'],[16,'Co gối'],[21,'Đá cao'],[32,'Hạ chân'],[46,'Đổi trụ'],
     [52,'Xoay hông'],[63,'Phong Cước'],[84,'Về thủ'],[90,'Đá thẳng'],
     [101,'Thu gối'],[105,'Đá liên hoàn'],[118,'Hạ chân'],[131,'Hạ tấn']],
    [[1,'Khởi kiếm'],[13,'Nắm chuôi'],[21,'Rút kiếm'],[39,'Vung lên'],
     [55,'Trảm Nguyệt'],[71,'Quét ngược'],[86,'Đâm thẳng'],[102,'Thu kiếm'],
     [109,'Xoay về vỏ'],[120,'Đón mũi kiếm'],[130,'Tra kiếm'],[144,'Về thế']],
    [[1,'Dáng đứng'],[26,'Đảo mắt'],[64,'Chuyển trụ'],[121,'Về thế']],
    [[1,'Kết ấn'],[35,'Ngự phong'],[75,'Chuyển hướng'],[122,'Hạ mình']],
    [],
    [[1,'Thủ chỉ'],[11,'Tụ khí'],[24,'Kim quang'],[42,'Kiếm hiện'],[58,'Nén lực'],
     [65,'Phá Không'],[71,'Dư chấn'],[83,'Thu khí'],[111,'Định thế']]
  ]
  const signature = [
    { name: 'Long Quyền', frame: 124 }, { name: 'Phong Cước', frame: 68 },
    { name: 'Trảm Nguyệt', frame: 63 }, null, null, null, { name: 'Phá Không', frame: 65 }
  ]
  function icon(button, symbol, title, key) {
    const glyph = document.createElement('i')
    glyph.dataset.lucide = symbol
    button.replaceChildren(glyph)
    button.title = title + ' (' + key + ')'
    button.setAttribute('aria-label', title)
    Icons.draw()
  }

  app.bindControls = (model, lens, actor) => {
    const state = app.state
    const timeline = find('#progress')
    const clock = find('#clock')
    const player = find('#playback')
    const settings = find('#gear')
    const fullscreen = find('#full')
    const motions = all('[data-motion]')
    const list = find('#show-gear')
    const shortcuts = find('#shortcuts')
    const faceButton = find('#edit-face')
    const closeGear = find('#hide-gear')
    const duration = find('#duration')
    const effect = find('#effects')
    const rig = find('#bones')
    const special = find('#signature')
    const phase = find('#phase')
    const speeds = [1, .5, .25, 1.5, 2]
    const speed = find('#speed')
    const groups = all('[data-group]')
    const armor = all('[data-piece]')
    const colors = all('[data-color]')
    const { height_mm: height, head_mm: head } = model.measurements
    const heads = (height / head).toLocaleString('vi-VN', { maximumFractionDigits: 2 })
    moves[5] = [[1, height / 10 + ' cm · ' + heads + ' đầu']]
    const length = () => {
      const clip = model.clips[state.clip]
      return clip.cast ? clip.frames : clip.frames - 1
    }
    const frame = () => Math.min(length(), 1 + Math.floor(state.time * model.fps + 1e-6))
    let lastFrame = -1
    let swordEquipped = false

    function toggleGear(open) {
      if (open === !settings.hidden) return
      // Giữ lối vào trình chỉnh mặt khi bảng trang bị thay thế hai ảnh lối tắt.
      const restoreFocus = settings.contains(document.activeElement)
      document.body.classList.toggle('choosing', open)
      settings.hidden = !open
      shortcuts.hidden = open
      list.setAttribute('aria-expanded', String(open))
      if (open) {
        find('#notice').hidden = true
        closeGear.before(faceButton)
        closeGear.focus({ preventScroll: true })
      } else {
        shortcuts.prepend(faceButton)
        if (restoreFocus) list.focus({ preventScroll: true })
      }
      lens.frame()
    }
    function equipment() {
      state.gear.weapon = state.clip === 2 || swordEquipped
      for (const input of groups) {
        const slot = input.dataset.group
        input.checked = state.gear[slot]
        input.disabled = slot === 'weapon' && state.clip === 2
        if (slot === 'braid') {
          const left = state.clip !== 6 || app.profile.id === 'van-ly'
          input.disabled = !state.sides.bracers[left ? 'L' : 'R']
          input.checked = !input.disabled && state.gear.braid
          input.parentElement.title = left ? 'Đi cùng giáp tay trái' : 'Đi cùng giáp tay phải'
        }
        if (slot === 'weapon') input.parentElement.title = input.disabled ? 'Kiếm được trang bị trong Kiếm pháp.' : ''
      }
      for (const btn of armor) {
        const { piece, side } = btn.dataset
        pressed(btn, state.gear[piece] && state.sides[piece][side])
      }
      for (const button of colors) pressed(button, (button.dataset.color === 'night') === state.night)
      app.invalidate()
    }

    function play(on) {
      if (state.clip === 5) on = false
      state.running = on
      if (!on) scrub(frame())
      icon(player, on ? 'pause' : 'play', on ? 'Tạm dừng' : 'Phát tiếp', 'Space')
      app.invalidate()
    }
    function choose(index) {
      state.clip = index
      state.time = 0
      state.duration = length() / model.fps
      lastFrame = -1
      timeline.max = String(length())
      duration.textContent = ' / ' + timeline.max
      const key = signature[index]
      special.hidden = effect.hidden = !key
      find('.scrub').hidden = index === 5
      if (key) {
        special.querySelector('span').textContent = key.name
        special.title = 'Dừng ở ' + key.name + ' · F' + key.frame + ' (T)'
        special.setAttribute('aria-label', special.title)
      }
      for (const button of motions) pressed(button, Number(button.dataset.motion) === index)
      equipment()
      play(index !== 5)
      lens.frame(true)
    }
    function scrub(target) {
      state.time = (Math.min(length(), Math.max(1, target)) - 1) / model.fps
      app.invalidate()
    }
    function step(delta) {
      if (state.clip === 5) return
      if (state.running) play(false)
      scrub((frame() - 1 + delta + length()) % length() + 1)
    }
    function displayTime() {
      if (state.editing) return
      const current = frame()
      if (lastFrame === current) return
      lastFrame = current
      timeline.value = current
      timeline.style.setProperty('--value', (current - 1) / (length() - 1) * 100 + '%')
      clock.textContent = String(current).padStart(3, '0')
      const label = moves[state.clip].filter(row => row[0] <= current).at(-1)[1]
      if (phase.textContent !== label) phase.textContent = label
    }

    for (const input of groups) {
      input.addEventListener('change', () => {
        const piece = input.dataset.group
        if (piece === 'weapon') swordEquipped = input.checked
        state.gear[piece] = input.checked
        if (state.sides[piece]) state.sides[piece] = { L: input.checked, R: input.checked }
        equipment()
        if (piece === 'halo') lens.frame(true)
      })
    }
    for (const button of armor) {
      button.addEventListener('click', () => {
        const { piece, side } = button.dataset
        const pair = state.sides[piece]
        pair[side] = !pair[side]
        state.gear[piece] = pair.L || pair.R
        equipment()
      })
    }
    for (const button of colors) {
      button.addEventListener('click', () => {
        state.night = button.dataset.color === 'night'
        equipment()
      })
    }
    rig.addEventListener('change', () => {
      state.displayBones = rig.checked
      app.invalidate()
    })
    effect.addEventListener('click', () => {
      state.displayEffects = !state.displayEffects
      pressed(effect, state.displayEffects)
      app.invalidate()
    })
    list.addEventListener('click', () => toggleGear(settings.hidden))
    closeGear.addEventListener('click', () => toggleGear(false))
    for (const button of motions) button.addEventListener('click', () => choose(Number(button.dataset.motion)))
    player.addEventListener('click', () => play(!state.running))
    find('#back').addEventListener('click', () => step(-1))
    find('#next').addEventListener('click', () => step(1))
    special.addEventListener('click', () => {
      if (!signature[state.clip]) return
      play(false)
      scrub(signature[state.clip].frame)
      toggleGear(false)
      lens.frame(true)
    })
    speed.addEventListener('click', () => {
      state.speed = speeds[(speeds.indexOf(state.speed) + 1) % speeds.length]
      speed.textContent = String(state.speed).replace('.', ',') + '×'
      speed.setAttribute('aria-label', 'Tốc độ phát ' + speed.textContent)
      app.invalidate()
    })
    timeline.addEventListener('pointerdown', () => { state.scrubbing = true })
    function release() {
      if (!state.scrubbing) return
      state.scrubbing = false
      app.invalidate()
    }
    window.addEventListener('pointerup', release)
    window.addEventListener('pointercancel', release)
    window.addEventListener('blur', release)
    timeline.addEventListener('input', () => scrub(timeline.valueAsNumber))
    find('#reset').addEventListener('click', () => lens.frame(true))
    if (!document.fullscreenEnabled) fullscreen.hidden = true
    fullscreen.addEventListener('click', async () => {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    })
    document.addEventListener('fullscreenchange', () => {
      const full = Boolean(document.fullscreenElement)
      icon(fullscreen, full ? 'minimize' : 'expand', full ? 'Thoát toàn màn hình' : 'Toàn màn hình', 'F')
    })

    let tabFocus = false
    window.addEventListener('pointerdown', () => { tabFocus = false }, true)
    window.addEventListener('keydown', event => {
      if (state.editing || document.querySelector('dialog[open]') || event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return
      const key = event.key.toLowerCase()
      if (key === 'tab') { tabFocus = true; return }
      if (key === ' ' && tabFocus && event.target.matches('button,input[type=checkbox]')) return
      if (key === ' ' && event.repeat) { event.preventDefault(); return }
      if (/^[1-7]$/.test(key) && Number(key) <= model.clips.length) choose(Number(key) - 1)
      else if (key === ' ') play(!state.running)
      else if (key === 'r') lens.frame(true)
      else if (key === 'f' && !fullscreen.hidden) fullscreen.click()
      else if (key === 'c') faceButton.click()
      else if (key === 'b') rig.click()
      else if (key === 'v') effect.click()
      else if (key === 'g') list.click()
      else if (key === 't') special.click()
      else if (key === 'escape') toggleGear(false)
      else if (key === 'arrowleft' || key === 'arrowright') step(key === 'arrowright' ? 1 : -1)
      else return
      event.preventDefault()
    })
    const editor = app.makeEditor(model, actor, lens, toggleGear)
    app.bindExport(model, actor, editor)
    state.fps = model.fps
    choose(state.clip)
    if (location.hash === '#chinh-mat') editor.open()
    return () => {
      if (state.editing) editor.sync()
      else displayTime()
    }
  }
})(window.ThanhVan)
