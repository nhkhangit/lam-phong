// Tệp mẫu chỉ chứa tên, giá trị số và phiên bản định dạng.
;((app) => {
  app.makeLibrary = ({ version, presets, fields }) => {
    const memory = new Map()
    const controls = new Map(fields.map(field => [field.id, field]))
    const prefix = app.profile.id === 'lam-phong' ? version : version + '.' + app.profile.id
    const storageKey = prefix + '.looks'
    const activeKey = prefix + '.applied'

    function decode(data) {
      if (!data || data.version !== version || !data.values || Array.isArray(data.values) ||
          typeof data.values !== 'object') throw Error('Tệp không đúng định dạng mẫu mặt ' + app.profile.name + '.')
      const clean = {}
      for (const [id, value] of Object.entries(data.values)) {
        const field = controls.get(id)
        if (!field || !Number.isFinite(value) || value < field.min || value > field.max ||
            (field.choices && !Number.isInteger(value))) throw Error('Mẫu có thông số không hợp lệ.')
        if (value !== 0) clean[id] = value
      }
      const label = typeof data.label === 'string' ? data.label.trim().slice(0, 38) : ''
      return { version, label, values: clean }
    }
    function read(key) {
      if (memory.has(key)) return memory.get(key)
      try { return JSON.parse(localStorage.getItem(key)) }
      catch { return null }
    }
    function write(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value))
        memory.delete(key)
        return true
      } catch {
        memory.set(key, value)
        return false
      }
    }
    function list() {
      const rows = read(storageKey)
      if (!Array.isArray(rows)) return []
      const result = []
      for (const row of rows) {
        try { result.push(decode(row)) }
        catch { /* Bỏ qua mẫu cũ bị lỗi, vẫn giữ các mẫu hợp lệ. */ }
      }
      return result
    }
    function active() {
      try { return decode(read(activeKey)).values }
      catch { return {} }
    }
    function save(label, values) {
      const looks = list()
      const name = label.trim().normalize('NFC')
      if (!name) throw Error('Hãy đặt tên cho mẫu.')
      const existing = [...looks, ...presets].some(row => row.label.localeCompare(name, 'vi', {sensitivity: 'accent'}) === 0)
      if (existing) throw Error('Tên mẫu đã dùng. Hãy chọn tên khác.')
      return write(storageKey, [decode({ version, label: name, values }), ...looks])
    }
    function remove(label) {
      return write(storageKey, list().filter(row => row.label !== label))
    }
    function apply(values) {
      return write(activeKey, decode({ version, values }))
    }
    function download(values, label) {
      const record = decode({ version, label, values })
      const stream = new Blob([JSON.stringify(record, null, 2)], { type: 'application/json' })
      const link = document.createElement('a')
      link.href = URL.createObjectURL(stream)
      link.download = app.profile.file + '-' + (record.label || 'Khuon-mat').replace(/[^\p{L}0-9-]+/gu, '-') + '.json'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 15000)
    }
    async function upload(file) {
      if (file.size > 65536) throw Error('Hãy chọn tệp mẫu JSON dưới 64 KB.')
      let data
      try { data = JSON.parse((await file.text()).replace(/^\uFEFF/, '')) }
      catch { throw Error('Không thể đọc tệp JSON này.') }
      return decode(data)
    }
    const matches = (a, b) => fields.every(f => (a[f.id] || 0) === (b[f.id] || 0))
    return { list, active, save, apply, remove, upload, download, matches }
  }
})(window.ThanhVan)
