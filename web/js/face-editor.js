// Chỉnh lưới gốc trong tư thế đo. Áp dụng sẽ trả nhân vật về đúng khung đang xem.
;((app, T) => {
  const find = selector => document.querySelector(selector)
  const all = selector => Array.from(document.querySelectorAll(selector))
  const pressed = (item, value) => item.setAttribute('aria-pressed', String(value))
  const create = (type, parent, cls, text) => {
    const item = document.createElement(type)
    if (cls) item.className = cls
    if (text) item.textContent = text
    parent.append(item)
    return item
  }

  function bindPoints(canvas, camera, root, open) {
    // Vị trí theo hệ tọa độ nghỉ của đầu, chiếu lại mỗi lần người dùng xoay máy.
    const points = [
      ['Tóc', 0, -.126, 1.928, .048],
      ['Tóc', .064, -.069, 1.88, .031],
      ['Mày', .032, -.139, 1.83, .010],
      ['Mắt', .032, -.146, 1.814, .018],
      ['Mũi', 0, -.16, 1.783, .018],
      ['Môi', 0, -.149, 1.751, .021],
      ['Khuôn mặt', .045, -.123, 1.771, .032],
      ['Khuôn mặt', 0, -.139, 1.718, .027],
      ['Khuôn mặt', 0, -.138, 1.852, .023]
    ]
    let down
    canvas.addEventListener('pointerdown', event => {
      down = app.state.editing && event.button === 0 && event.isPrimary ? event : null
    })
    canvas.addEventListener('pointercancel', () => { down = null })
    canvas.addEventListener('pointerup', event => {
      const start = down
      down = null
      if (!app.state.editing || !start || start.pointerId !== event.pointerId ||
          Math.hypot(start.clientX - event.clientX, start.clientY - event.clientY) > 4) return
      const box = canvas.getBoundingClientRect()
      const aim = new T.Vector3(0, -.07, 1.815).applyMatrix4(root.matrixWorld)
      const side = camera.position.clone().sub(aim).normalize()
      if (side.z < -.21) return
      let hit = ''
      let best = 1
      for (const [section, x, y, z, radius] of points) {
        for (const sign of x ? [-1, 1] : [0]) {
          if (sign * side.x < -.43) continue
          const point = new T.Vector3(sign * x, y, z).applyMatrix4(root.matrixWorld)
          const size = radius * box.height * camera.projectionMatrix.elements[5] / (2 * point.distanceTo(camera.position))
          point.project(camera)
          const dx = box.left + (.5 + point.x * .5) * box.width - event.clientX
          const dy = box.top + (.5 - point.y * .5) * box.height - event.clientY
          const distance = Math.hypot(dx * (section === 'Mày' ? .47 : .82), dy) / size
          if (distance < best) {
            hit = section
            best = distance
          }
        }
      }
      if (hit) open(hit)
    })
  }

  app.makeEditor = (model, actor, lens, showGear) => {
    const { state } = app
    const { presets, fields } = model.face
    const lib = app.makeLibrary(model.face)
    state.face = lib.active()
    const panel = find('#atelier')
    const history = []
    const future = []
    const groups = new Map()
    const sliders = []
    const swatches = []
    const samples = new Map()
    const saved = new Map()
    const dialog = find('#name-look')
    const nameField = find('#look-input')
    const compare = find('#compare')
    const undo = find('#undo')
    const redo = find('#redo')
    const defaultButton = find('#defaults')
    const file = find('#face-file')
    const chooser = find('#fields')
    let previous
    let selected = 'Mẫu'
    let draft
    let snapshot
    let comparing = false
    let generation = 0

    function notify(message) {
      const notice = find('#notice')
      clearTimeout(notice.timer)
      notice.textContent = message
      notice.hidden = false
      notice.timer = setTimeout(() => { notice.hidden = true }, 3600)
    }
    function select(section) {
      selected = section
      for (const [name, part] of groups) {
        part.element.hidden = name !== section
        pressed(part.tab, name === section)
      }
      chooser.scrollTop = 0
      const tab = groups.get(section).tab
      const bar = tab.parentElement
      if (tab.offsetLeft < bar.scrollLeft || tab.offsetLeft + tab.offsetWidth > bar.scrollLeft + bar.clientWidth) {
        bar.scrollLeft = tab.offsetLeft - bar.clientWidth / 2 + tab.offsetWidth / 2
      }
    }
    function group(name) {
      if (groups.has(name)) return groups.get(name).element
      const tab = create('button', find('#sections'), '', name === 'Khuôn mặt' ? 'Mặt' : name)
      tab.addEventListener('click', () => select(name))
      const element = name === 'Mẫu' ? find('#templates') : create('section', chooser, 'parameters')
      element.setAttribute('aria-label', name)
      groups.set(name, { tab, element })
      return element
    }

    function render() {
      state.face = comparing ? previous.face : draft
      for (const [field, slider, number, reset] of sliders) {
        const value = draft[field.id] || 0
        slider.value = value
        slider.style.setProperty('--value', (value + 100) / 2 + '%')
        number.value = +value.toFixed(2)
        reset.disabled = !value
      }
      for (const [field, buttons, label] of swatches) {
        const index = draft[field.id] || 0
        buttons.forEach((item, i) => pressed(item, index === i))
        label.textContent = field.choices[index].label
      }
      for (const [button, view] of [...saved, ...samples]) pressed(button, lib.matches(draft, view.values))
      undo.disabled = history.length === 0
      redo.disabled = future.length === 0
      defaultButton.disabled = lib.matches(draft, {})
      pressed(compare, comparing)
      compare.querySelector('span').textContent = comparing ? 'Trước khi chỉnh' : 'Giữ để so sánh'
      app.invalidate()
    }
    function commit(values) {
      const before = snapshot || draft
      snapshot = null
      if (!lib.matches(before, values)) {
        history.push(before)
        if (history.length > 128) history.shift()
        future.length = 0
      }
      draft = values
      render()
    }
    function travel(from, to) {
      if (snapshot) commit(draft)
      if (!from.length) return
      to.push(draft)
      draft = from.pop()
      render()
    }
    function slider(field, parent) {
      const row = create('div', parent, 'slider')
      const name = create('label', row, '', field.label)
      const entry = create('input', row, 'number')
      entry.type = 'number'
      entry.setAttribute('aria-label', 'Giá trị ' + field.label.toLowerCase())
      entry.step = 'any'
      const reset = create('button', row, 'clear')
      reset.title = 'Đặt lại ' + field.label.toLowerCase()
      reset.setAttribute('aria-label', reset.title)
      create('i', reset).dataset.lucide = 'rotate-ccw'
      const slider = create('input', row)
      slider.type = 'range'
      slider.id = 'shape-' + field.id
      name.htmlFor = slider.id
      entry.min = slider.min = field.min
      entry.max = slider.max = field.max
      slider.step = 1
      sliders.push([field, slider, entry, reset])
      const clear = () => commit({ ...draft, [field.id]: 0 })
      reset.addEventListener('click', clear)
      slider.addEventListener('dblclick', clear)
      slider.addEventListener('input', () => {
        if (!snapshot) snapshot = draft
        draft = { ...draft, [field.id]: slider.valueAsNumber }
        render()
      })
      const finish = () => { if (snapshot) commit(draft) }
      for (const event of ['change', 'blur', 'pointercancel']) slider.addEventListener(event, finish)
      entry.addEventListener('change', () => {
        const n = entry.valueAsNumber
        if (!Number.isFinite(n)) return render()
        commit({ ...draft, [field.id]: T.MathUtils.clamp(n, field.min, field.max) })
      })
      entry.addEventListener('keydown', e => {
        if (e.key === 'Enter') entry.blur()
      })
    }
    function swatch(field, parent) {
      const row = create('div', parent, 'pigment')
      const heading = create('div', row, 'pigment-name', field.label)
      const chosen = create('span', heading)
      const palette = create('div', row, 'palette')
      const buttons = field.choices.map((choice, i) => {
        const btn = create('button', palette)
        btn.style.setProperty('--dye', '#' + choice.hex)
        btn.title = choice.label
        btn.setAttribute('aria-label', field.label + ' · ' + choice.label)
        btn.addEventListener('click', () => commit({ ...draft, [field.id]: i }))
        return btn
      })
      swatches.push([field, buttons, chosen])
    }
    function loadLooks() {
      const area = find('#custom-looks')
      area.replaceChildren()
      saved.clear()
      for (const look of lib.list()) {
        const row = create('div', area, 'named-look')
        const btn = create('button', row, 'reopen', look.label)
        saved.set(btn, look)
        btn.addEventListener('click', () => commit(look.values))
        const remove = create('button', row, 'remove')
        remove.title = 'Xóa mẫu ' + look.label
        remove.setAttribute('aria-label', remove.title)
        create('i', remove).dataset.lucide = 'trash-2'
        remove.addEventListener('click', () => {
          if (!confirm('Xóa mẫu “' + look.label + '” khỏi danh sách đã lưu?')) return
          lib.remove(look.label)
          loadLooks()
          render()
        })
      }
      Icons.draw()
    }

    group('Mẫu')
    presets.forEach((look, i) => {
      const item = create('button', find('.portraits'), 'preset')
      const image = create('img', item)
      image.alt = ''
      image.src = 'data/' + app.profile.folder + 'mau-' + i + '.webp'
      create('span', item, '', look.label)
      samples.set(item, look)
      item.addEventListener('click', () => commit(look.values))
    })
    for (const spec of fields) {
      const holder = group(spec.section)
      if (spec.choices) swatch(spec, holder)
      else slider(spec, holder)
    }
    for (const [name, part] of groups) {
      if (name === 'Mẫu') continue
      const reset = create('button', part.element, 'reset-part', 'Đặt lại phần này')
      reset.addEventListener('click', () => {
        const copy = { ...draft }
        for (const field of fields) if (field.section === name) delete copy[field.id]
        commit(copy)
      })
    }

    const grips = app.makeFaceGrips(model, actor, lens, {
      select,
      start(section, pair) {
        select(section)
        snapshot = draft
        for (const id of [pair.x, pair.y]) {
          const row = find('#shape-' + id).closest('.slider')
          row.classList.add('engaged')
          row.scrollIntoView({ block: 'nearest' })
        }
        return draft
      },
      update(values) {
        draft = values
        render()
      },
      end(cancel) {
        all('.slider.engaged').forEach(row => row.classList.remove('engaged'))
        commit(cancel ? snapshot : draft)
      }
    })

    function open() {
      if (state.editing) return
      showGear(false)
      find('#notice').hidden = true
      previous = { clip: state.clip, time: state.time, running: state.running, face: state.face,
        displayBones: state.displayBones, gear: state.gear }
      draft = previous.face
      generation++
      snapshot = null
      comparing = false
      history.length = future.length = 0
      Object.assign(state, { editing: true, running: false, clip: 5, time: 0, scrubbing: false,
        displayBones: false, gear: { ...state.gear, weapon: false, halo: false } })
      document.body.classList.add('editing')
      panel.hidden = false
      loadLooks()
      select('Mẫu')
      render()
      lens.enter()
      groups.get('Mẫu').tab.focus({preventScroll:true})
    }

    function close(apply) {
      grips.reset()
      ++generation
      const changed = !lib.matches(previous.face, draft)
      Object.assign(state, previous, { editing: false, face: apply ? draft : previous.face })
      if (apply) {
        const persisted = lib.apply(draft)
        if (!persisted) notify('Đã áp dụng cho phiên này. Xuất JSON để lưu ra máy.')
        else if (changed) notify('Đã áp dụng gương mặt')
      }
      comparing = false
      document.body.classList.remove('editing')
      panel.hidden = true
      lens.leave()
      find('#edit-face').focus({preventScroll:true})
      app.invalidate()
    }
    function comparison(hold) {
      if (state.editing && !grips.active() && comparing !== hold) {
        comparing = hold
        render()
      }
    }
    compare.addEventListener('pointerdown', e => {
      if (e.button !== 0) return
      compare.setPointerCapture(e.pointerId)
      comparison(true)
    })
    for (const event of ['pointerup', 'lostpointercapture', 'pointercancel', 'blur']) {
      compare.addEventListener(event, () => comparison(false))
    }
    window.addEventListener('blur', () => comparison(false))
    compare.addEventListener('keydown', e => {
      if (e.key === ' ' || e.key === 'Enter') comparison(true)
    })
    compare.addEventListener('keyup', () => comparison(false))
    undo.addEventListener('click', () => travel(history, future))
    redo.addEventListener('click', () => travel(future, history))
    defaultButton.addEventListener('click', () => commit({}))
    find('#apply-face').addEventListener('click', () => close(true))
    find('#cancel-face').addEventListener('click', () => close(false))
    find('#edit-face').addEventListener('click', open)
    find('#save-look').addEventListener('click', () => {
      dialog.returnValue = ''
      nameField.value = ''
      nameField.setCustomValidity('')
      dialog.showModal()
      nameField.focus()
    })
    nameField.addEventListener('input', () => nameField.setCustomValidity(''))
    dialog.querySelector('[value="cancel"]').addEventListener('click', () => dialog.close())
    dialog.querySelector('form').addEventListener('submit', event => {
      try {
        const ok = lib.save(nameField.value, draft)
        loadLooks()
        render()
        notify(ok ? 'Đã lưu mẫu riêng trên trình duyệt này.' : 'Đã lưu trong phiên. Xuất JSON để giữ mẫu trên máy.')
      } catch (error) {
        event.preventDefault()
        nameField.setCustomValidity(error.message)
        nameField.reportValidity()
      }
    })
    find('#save-file').addEventListener('click', () => {
      const match = [...saved.values(), ...presets].find(p => lib.matches(p.values, draft))
      lib.download(draft, match?.label)
    })
    find('#load-file').addEventListener('click', () => file.click())
    file.addEventListener('change', async () => {
      const chosen = file.files[0]
      if (!chosen) return
      file.value = ''
      const token = ++generation
      try {
        const data = await lib.upload(chosen)
        if (generation !== token) return
        commit(data.values)
        notify(data.label ? 'Đã nhập ' + data.label : 'Đã nhập mẫu')
      } catch (error) {
        if (generation === token) notify(error.message)
      }
    })
    for (const option of all('[data-az]')) {
      option.addEventListener('click', () => lens.portrait(Number(option.dataset.az)))
    }
    for (const option of all('[data-zoom]')) {
      option.addEventListener('click', () => lens.zoom(Number(option.dataset.zoom)))
    }
    find('#face-reset-view').addEventListener('click', () => lens.portrait(0, true))
    lens.controls.addEventListener('change', () => {
      if (!state.editing) return
      const azimuth = T.MathUtils.radToDeg(lens.controls.getAzimuthalAngle())
      all('[data-az]').forEach(btn => pressed(btn, Math.abs(azimuth - Number(btn.dataset.az)) < 1))
    })
    bindPoints(find('#viewport'), lens.camera, actor.root, select)
    window.addEventListener('keydown', event => {
      if (!state.editing || document.querySelector('dialog[open]')) return
      const key = event.key.toLowerCase()
      if (grips.active()) {
        if (key === 'escape') grips.cancel()
        event.preventDefault()
        return
      }
      if (key === 'escape') close(false)
      else if (event.target.matches('input[type=number]')) return
      else if (event.ctrlKey || event.metaKey) {
        if (key === 'z' && !event.shiftKey) undo.click()
        else if (key === 'y' || key === 'z') redo.click()
        else if (key === 's') find('#save-file').click()
        else return
      } else if (key === 'r') lens.portrait(0, true)
      else return
      event.preventDefault()
    })
    return {
      open,
      sync: () => grips.sync(comparing),
      // Khi nắn mặt, máy quay tạm ẩn vũ khí và pháp luân để thấy rõ khuôn mặt.
      forExport: () => state.editing ? { ...state, ...previous, face: draft } : state
    }
  }
})(window.ThanhVan, window.THREE)
