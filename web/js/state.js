// Dòng thời gian và diện mạo của cùng một nhân vật.
window.ThanhVan = {
  state: {
    running: true,
    clip: 4,
    time: 0,
    duration: 5,
    speed: 1,
    scrubbing: false,
    displayBones: false,
    displayEffects: true,
    night: false,
    editing: false,
    face: {},
    gear: { shoulders: true, bracers: true, crown: true, breast: true, robe: true, weapon: false, halo: false },
    sides: { shoulders: { L: true, R: true }, bracers: { L: true, R: true } },
    fps: 30,
    invalidated: true
  },
  invalidate() {
    this.state.invalidated = true
  }
}
