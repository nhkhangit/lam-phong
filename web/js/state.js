// Tải dữ liệu của nhân vật được chọn. Mỗi người có bộ mẫu mặt riêng trên máy.
;(() => {
  const female = new URLSearchParams(location.search).get('nhan-vat') === 'van-ly'
  const profile = female
    ? { id: 'van-ly', name: 'Vân Ly', outfit: 'Thanh Liên', file: 'VanLy', set: 'ThanhLien', folder: 'van-ly/' }
    : { id: 'lam-phong', name: 'Lâm Phong', outfit: 'Bạch Vũ', file: 'LamPhong', set: 'BachVu', folder: '' }

  document.title = profile.name + ' · ' + profile.outfit + ' 3D | Geometal Games'
  document.querySelector('.identity h1').textContent = profile.name
  const canvas = document.getElementById('viewport')
  canvas.setAttribute('aria-label', canvas.getAttribute('aria-label').replace('Lâm Phong', profile.name))
  const current = document.querySelector('[data-character="' + profile.id + '"]')
  current.setAttribute('aria-current', 'page')
  current.removeAttribute('href')
  if (female) {
    document.querySelector('[data-motion="6"]').remove()
    document.getElementById('pin-label').textContent = 'Trâm sen'
    document.getElementById('earrings-row').hidden = false
  }
  document.getElementById('robe-image').dataset.picture = female ? 'thanh-lien.webp' : 'bach-vu.webp'
  for (const img of document.querySelectorAll('[data-picture]')) {
    img.src = 'data/' + profile.folder + img.dataset.picture
  }
  document.getElementById('robe-label').textContent = profile.outfit
  document.getElementById('source-blend').href =
    'https://games.geometal.store/lam-phong/downloads/v4.0.0/' + profile.file + '-' + profile.set + '.blend'

  window.ThanhVan = {
    profile,
    state: {
      running: true,
      clip: !female && location.hash === '#nhat-chi' ? 6 : 4,
      time: 0,
      duration: 5,
      speed: 1,
      scrubbing: false,
      displayBones: false,
      displayEffects: true,
      night: false,
      editing: false,
      face: {},
      gear: {
        shoulders: true, bracers: true, crown: true, breast: true, robe: true, pendant: true,
        weapon: false, halo: false, gloves: !female, braid: !female, earrings: female
      },
      sides: { shoulders: { L: true, R: true }, bracers: { L: true, R: true } },
      fps: 30,
      invalidated: true
    },
    invalidate() {
      this.state.invalidated = true
    }
  }
})()
