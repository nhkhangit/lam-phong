// Cấu trúc xương, skinning và phép nội suy tư thế dùng cùng không gian nghỉ với Blender.
;((app, T) => {
  function makeSkeleton(group, rest) {
    const bones = rest.map(info => {
      const bone = new T.Bone()
      bone.name = info.name
      bone.position.fromArray(info.p)
      bone.quaternion.fromArray(info.q)
      return bone
    })
    rest.forEach((info, i) => {
      const parent = info.parent < 0 ? group : bones[info.parent]
      parent.add(bones[i])
    })
    group.updateMatrixWorld(true)
    return new T.Skeleton(bones)
  }

  function skeletonOverlay(group, rest, bones) {
    const overlay = new T.Group()
    overlay.name = 'Khung xương'
    group.add(overlay)
    const arrows = new T.OctahedronGeometry(1, 0)
    arrows.rotateX(Math.PI / 2)
    const jointGeometry = new T.SphereGeometry(1, 8, 6)
    function highlight(color) {
      return new T.MeshBasicMaterial({
        color, depthTest: false, depthWrite: false, transparent: true, opacity: 0.94, toneMapped: false
      })
    }
    const trunk = highlight(0xffde94)
    const left = highlight(0x75e7ea)
    const right = highlight(0xf9a984)
    const accessory = highlight(0xc5acff)
    const pivot = highlight(0xfaf7dc)
    function slotForBone(name) {
      if (/^(Sword|Sheath)/.test(name)) return 'weapon'
      if (/^(Halo|Sigil|Mandala)/.test(name)) return 'halo'
      if (name.startsWith('Pendant')) return 'pendant'
      if (/^(Gown|Mantle|Train|Tabard|Apron|Skirt)/.test(name)) return 'robe'
      if (name.startsWith('Pauldron')) return 'shoulders'
    }
    function boneColor(name) {
      if (slotForBone(name) || /^(Hair|Ponytail)/.test(name)) return accessory
      if (name.endsWith('.L')) return left
      if (name.endsWith('.R')) return right
      return trunk
    }
    const links = []
    bones.forEach((bone, i) => {
      const info = rest[i]
      if (info.name === 'Root') return
      const radius = Math.min(0.016, info.length * 0.102)
      const boneBody = new T.Mesh(arrows, boneColor(info.name))
      boneBody.scale.set(radius, info.length / 2, radius)
      boneBody.renderOrder = 30
      overlay.add(boneBody)
      const joint = new T.Mesh(jointGeometry, pivot)
      joint.scale.setScalar(Math.min(0.011, 0.8 * radius))
      joint.renderOrder = 31
      overlay.add(joint)
      links.push({ bone, boneBody, joint, length: info.length, slot: slotForBone(info.name) })
    })
    const local = new T.Matrix4()
    const inverse = new T.Matrix4()
    const direction = new T.Vector3()
    return (state, visible) => {
      overlay.visible = state.displayBones
      if (!overlay.visible) return
      inverse.copy(group.matrixWorld).invert()
      for (const { bone, boneBody, joint, length, slot } of links) {
        boneBody.visible = joint.visible = visible(slot, bone.name)
        if (!boneBody.visible) continue
        local.multiplyMatrices(inverse, bone.matrixWorld)
        joint.position.setFromMatrixPosition(local)
        boneBody.quaternion.setFromRotationMatrix(local)
        direction.set(0, length / 2, 0).applyQuaternion(boneBody.quaternion)
        boneBody.position.copy(joint.position).add(direction)
      }
    }
  }

  function visible(state, slot, side) {
    return (state.gear[slot] ?? true) && (state.sides[slot]?.[side] ?? true)
  }

  app.hasPart = (state, info, mode = 'current') => {
    // The right pauldron, wrist cord and trailing ribbon change with the seventh action.
    const casting = mode === 'current' && state.clip === 6
    if (mode !== 'all' && info.cast !== undefined && info.cast !== casting) return false
    return info.slots.every(key => {
      const [slot, side] = key.split('.')
      return visible(state, slot, side)
    })
  }

  app.applyDye = (model, night) => {
    for (const material of Object.values(model.materials)) {
      const shades = material.userData
      if (shades.day) material.color.copy(night ? shades.night : shades.day)
    }
  }

  app.makeCharacter = (model, scene) => {
    const root = new T.Group()
    root.name = model.character
    const skeleton = makeSkeleton(root, model.bones)
    const meshes = model.parts.map(({ info, geometry, slots }) => {
      const mesh = new T.SkinnedMesh(geometry, slots)
      mesh.bind(skeleton, new T.Matrix4())
      mesh.name = info.name
      mesh.castShadow = !['Lông mi', 'Lông mày'].includes(mesh.name)
      mesh.receiveShadow = true
      mesh.frustumCulled = false
      root.add(mesh)
      return mesh
    })
    let activeDye = false
    const updateFace = app.makeSculpt(model)
    const overlay = skeletonOverlay(root, model.bones, skeleton.bones)
    root.rotation.x = -Math.PI / 2
    scene.add(root)
    const motions = model.parts.flatMap(({ info }, i) =>
      (info.motions || []).map(({ track }, index) => ({ mesh: meshes[i], track, index }))
    )
    const stride = skeleton.bones.length * 7
    const q = new T.Quaternion()
    const v = new T.Vector3()
    function applyPose(state) {
      updateFace(state.face)
      if (!!state.night !== activeDye) {
        activeDye = !!state.night
        app.applyDye(model, activeDye)
      }
      const clip = model.clips[state.clip]
      const sample = Math.min(clip.frames - 1, state.time * model.fps)
      const frame = Math.floor(sample)
      const next = Math.min(clip.frames - 1, frame + 1)
      const mix = sample - frame
      for (const { mesh, track, index } of motions) {
        const values = clip.tracks[track]
        mesh.morphTargetInfluences[index] = T.MathUtils.lerp(values[frame], values[next], mix)
      }
      const data = clip.values
      for (let b = 0; b < skeleton.bones.length; b++) {
        const bone = skeleton.bones[b]
        const a = stride * frame + b * 7
        const c = stride * next + b * 7
        bone.position.fromArray(data, a).lerp(v.fromArray(data, c), mix)
        bone.quaternion.fromArray(data, a + 3).slerp(q.fromArray(data, c + 3), mix)
      }
      for (const [i, mesh] of meshes.entries()) mesh.visible = app.hasPart(state, model.parts[i].info)
      root.updateMatrixWorld(true)
      overlay(state, (slot, name) => visible(state, slot, name.slice(-1)))
    }
    const anchors = new Map(skeleton.bones.map(bone => [bone.name, bone]))
    return { root, meshes, anchors, applyPose, updateFace }
  }
})(window.ThanhVan, window.THREE)
