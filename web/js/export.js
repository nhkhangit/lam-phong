// Both entry points use the same snapshot, including the unsaved face in the
// editor and any equipment temporarily hidden by the portrait camera.
;((app) => {
  app.bindExport = (model, actor, editor) => {
    const byId = id => document.getElementById(id)
    const dialog = byId('export-dialog')
    const form = byId('export-form')
    const sword = byId('include-sword')
    const motion = byId('animation-set')
    const status = byId('export-status')
    const submit = byId('download-glb')
    const close = byId('close-export')
    const controls = [...form.elements].filter(element => element !== close)
    const numbers = new Intl.NumberFormat('vi-VN')
    let view
    let resume = false
    let task

    function summarize() {
      view.gear.weapon = sword.checked
      const selected = model.parts.filter(({ info }) => app.hasPart(view, info, motion.value))
      const count = selected.reduce((sum, part) => sum + part.geometry.index.count / 3, 0)
      const studio = selected.reduce((sum, part) => sum + part.info.studioTriangles, 0)
      const dye = view.night ? 'Huyền Kim' : app.profile.outfit
      byId('outfit').textContent = dye + ' · ' + selected.length + ' phần · ' + (app.state.editing ? 'Mặt đang chỉnh' : 'Mặt hiện tại')
      byId('mesh-count').textContent = numbers.format(count) + ' tam giác'
      byId('studio-count').textContent = numbers.format(studio) + ' tam giác · tải thêm ' + Math.ceil(model.studioBytes / 1e6) + ' MB'
      status.replaceChildren()
    }

    function open() {
      if (dialog.open) return
      view = structuredClone(editor.forExport())
      resume = app.state.running
      app.state.running = false
      sword.checked = view.gear.weapon
      motion.querySelector('[value="all"]').textContent = 'Cả ' + model.clips.length + ' bài võ và tư thế'
      motion.querySelector('[value="current"]').textContent = 'Chỉ xuất ' + model.clips[view.clip].name.split('• ').at(-1)
      summarize()
      dialog.showModal()
    }

    function busy(active) {
      for (const element of controls) element.disabled = active
      form.setAttribute('aria-busy', String(active))
    }

    function save(blob, name) {
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = name
      link.textContent = 'Tải lại'
      const mb = (blob.size / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })
      status.replaceChildren('Đã tạo ' + name + ' · ' + mb + ' MB · ', link)
      link.click()
      setTimeout(() => {
        URL.revokeObjectURL(link.href)
        if (status.contains(link)) status.textContent = 'Đã tạo ' + name + ' · ' + mb + ' MB'
      }, 120000)
    }

    async function generate(event) {
      event.preventDefault()
      if (task) return
      task = new AbortController()
      const { signal } = task
      const selection = view
      const quality = form.elements.quality.value
      const mode = motion.value
      const hd = quality === 'studio'
      busy(true)
      status.classList.remove('error')
      async function report(message) {
        signal.throwIfAborted()
        status.textContent = message
        await new Promise(resolve => setTimeout(resolve, 0))
        signal.throwIfAborted()
      }
      try {
        let source = model
        if (hd) {
          await report('Đang tải lưới gốc…')
          source = await app.readModel(model.studioFiles, percent => {
            if (!signal.aborted) status.textContent = 'Đang tải lưới gốc · ' + percent + '%'
          }, signal)
          signal.throwIfAborted()
          app.makeSculpt(source)(selection.face)
          app.applyDye(source, selection.night)
        } else {
          actor.updateFace(selection.face)
        }
        await report('Đang tạo vật liệu…')
        const file = await app.toGLB(source, selection, mode, signal, report)
        signal.throwIfAborted()
        const outfit = selection.night ? 'HuyenKim' : app.profile.set
        save(file, app.profile.file + '-' + outfit + (hd ? '-HD' : '') + '.glb')
      } catch (error) {
        if (signal.aborted) return
        console.error(error)
        status.classList.add('error')
        status.textContent = hd ? 'Chưa tạo được tệp. Hãy thử lại hoặc chọn bản cho game.' :
          'Chưa tạo được tệp. Hãy kiểm tra bộ nhớ rồi thử lại.'
      } finally {
        if (task?.signal === signal) {
          task = null
          busy(false)
        }
      }
    }

    form.addEventListener('change', summarize)
    form.addEventListener('submit', generate)
    close.addEventListener('click', () => dialog.close())
    dialog.addEventListener('close', () => {
      task?.abort()
      task = null
      busy(false)
      app.state.running = resume
      app.invalidate()
    })
    byId('export-model').addEventListener('click', open)
    byId('export-face').addEventListener('click', open)
  }
})(window.ThanhVan)
