// Cảnh Vân Đỉnh. Toàn cảnh nằm sau võ đài và dịch nhẹ theo góc máy.
;((app, T) => {
  function sky(scene) {
    const landscape = new T.TextureLoader().load('data/mountains.png', () => app.invalidate())
    landscape.colorSpace = T.SRGBColorSpace
    const uniforms = {
      vista: { value: landscape },
      aspect: { value: 1 },
      shift: { value: new T.Vector2() },
      portrait: { value: 0 },
      combat: { value: 0 }
    }
    const backdrop = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
      uniforms, depthWrite: false, depthTest: false,
      vertexShader: `
        varying vec2 screenUV;
        void main() {
          screenUV = uv;
          gl_Position = vec4(position.xy, 1., 1.);
        }`,
      fragmentShader: `
        uniform sampler2D vista;
        uniform float aspect, portrait, combat;
        uniform vec2 shift;
        varying vec2 screenUV;
        void main() {
          // Giữ thủy đình bên trái trong khung dọc, dành vùng sương trống cho nhân vật.
          float upright = 1. - smoothstep(.54, 1.38, aspect);
          float span = clamp(aspect * .528, .455, .99);
          float center = mix(.5, .37, upright);
          float altitude = .86 + .17 * portrait;
          vec2 p = vec2(center + (screenUV.x - .5) * span, 1. - (1. - screenUV.y) / altitude) + shift;
          p.x = 1. - abs(mod(p.x, 2.) - 1.);
          vec3 c = texture2D(vista, clamp(p, .0007, .9993), portrait * 2.9).rgb;
          c = mix(c, vec3(.031, .108, .128), .38 * portrait);
          c *= vec3(.72, .843, .89);
          c += vec3(.002, .006, .01);
          c = mix(vec3(.008, .03, .043), c, smoothstep(-.09, .35, p.y));
          c *= mix(vec3(1.), vec3(.29, .38, .53), combat);
          gl_FragColor = vec4(c, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    }))
    backdrop.renderOrder = -10
    backdrop.frustumCulled = false
    backdrop.onBeforeRender = (renderer, scene, camera) => {
      const view = camera.matrixWorld.elements
      const yaw = Math.atan2(view[8], view[10])
      uniforms.shift.value.set(.10 * Math.sin(yaw + .2), (.061 - view[9]) * .15)
      uniforms.aspect.value = camera.aspect
      uniforms.portrait.value = app.state.editing ? 1 : 0
      uniforms.combat.value = app.state.clip < 3 ? 1 : 0
    }
    scene.add(backdrop)
  }

  function stoneFloor(scene) {
    const radius = 2.78
    const rock = new T.MeshStandardMaterial({ color: 0x426068, roughness: 0.45, metalness: 0.1, envMapIntensity: .19 })
    rock.onBeforeCompile = shader => {
      shader.vertexShader = 'varying vec3 stoneLocal;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\nstoneLocal = position;')
      shader.fragmentShader = `
        varying vec3 stoneLocal;
        float randStone(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
          p3 += dot(p3,p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }
        float stoneNoise(vec2 uv) {
          vec2 cell = floor(uv);
          vec2 f = fract(uv);
          f = f*f*(3.-2.*f);
          return mix(mix(randStone(cell),randStone(cell+vec2(1,0)),f.x),
                     mix(randStone(cell+vec2(0,1)),randStone(cell+vec2(1)),f.x),f.y);
        }
        float inlay(float d, float w) {
          return 1.0-smoothstep(w,w+max(fwidth(d),0.0008),abs(d));
        }
      ` + shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        vec2 p = stoneLocal.xy;
        float r = length(p);
        float az = atan(p.y,p.x);
        float grain = stoneNoise(p*108.)*0.13 + stoneNoise(p*47.)*0.21 + stoneNoise(p*11.)*0.21;
        float veins = pow(1.-abs(stoneNoise(p*2.2+grain*0.54)*2.-1.),14.0);
        float brightness = (.42+grain+veins*.13) * mix(1.,.46,smoothstep(.5,4.8,r));
        float joint = inlay(r-1.38,0.005)+inlay(r-1.575,0.005);
        float cuts = inlay(sin(az*12.)*r,0.028)*smoothstep(1.38,1.40,r);
        float tiles = inlay(fract(r*1.38)-.50,.0058)*smoothstep(1.6,1.69,r);
        vec3 slate = diffuseColor.rgb*brightness*(1.-.66*clamp(joint+cuts+tiles,0.,1.));
        float ornament = inlay(r-1.25,.004)+inlay(r-1.277,.0018)+inlay(r-1.335,.0023);
        ornament += inlay(r-1.485+.027*cos(az*24.),.003) + inlay(r-1.485-.027*cos(az*24.),.003);
        float sigil = abs(sin(az*12.))*.052 + abs(r-1.485);
        ornament += inlay(sigil-.041,.0025);
        float rays = abs(r - 1.02) + .075 * abs(sin(az * 12.));
        ornament += inlay(rays - .052, .004) + inlay(r - .96, .0036) + inlay(r - 1.08, .0018);
        ornament += inlay(r - 2.59, .009) + inlay(r - 2.65, .004);
        diffuseColor.rgb = mix(slate, vec3(.58,.33,.107) * brightness, clamp(ornament, 0., .87));
      `).replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        float damp = stoneNoise(p * 2.1 + .56 * grain);
        roughnessFactor = mix(.315,.61,smoothstep(.24,.74,damp+.28*grain));
      `).replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        normal = normalize(normal + .37*vec3(grain-.28, (veins-.12)*.42, grain-.22));
      `).replace('#include <opaque_fragment>', `
        vec3 highlights = reflectedLight.directSpecular + .32 * reflectedLight.indirectSpecular;
        float strength = max(max(highlights.r,highlights.g),highlights.b);
        float polish = .13 + .28 * smoothstep(.33,.50,grain+.06*veins);
        outgoingLight = .91 * totalDiffuse + highlights * polish / (1. + 1.6 * strength)
            + vec3(.021,.023,.025) * grain
            + vec3(.09,.048,.014) * clamp(ornament, 0., .8)
            + vec3(.09,.17,.19) * .36 * smoothstep(1.2, 2.86, r);
        #include <opaque_fragment>
      `)
    }
    const base = new T.Mesh(new T.CircleGeometry(radius, 192), rock)
    base.rotation.x = -Math.PI / 2
    base.position.y = 0
    base.receiveShadow = true
    scene.add(base)
    const masonry = new T.MeshStandardMaterial({ color: 0x152f3a, roughness: .81, envMapIntensity: .16 })
    const rim = new T.Mesh(new T.CylinderGeometry(radius, radius + .02, .24, 192, 1, true), masonry)
    rim.position.y = -.12
    scene.add(rim)
    // Các bậc đá đỡ chân võ đài khi người xem lùi máy hoặc nhìn từ trên xuống.
    for (let i = 0; i < 3; i++) {
      const r = radius + .045 * i
      const step = new T.Mesh(new T.CylinderGeometry(r, r - .035, .145, 144), masonry)
      step.position.y = -.31 - .14 * i
      scene.add(step)
    }
    const foundation = new T.CylinderGeometry(radius - .24, radius + .9, 8, 128, 19, true)
    const wall = foundation.getAttribute('position')
    const colors = []
    for (let j = 0; j < wall.count; j++) {
      const y = wall.getY(j)
      const x = wall.getX(j)
      const z = wall.getZ(j)
      const a = Math.atan2(x, z)
      const fault = .49 * Math.cos(32*a) + .24 * Math.sin(61*a - y) + .18 * Math.sin(17*a+y*2)
      const s = 1 + .069 * fault * T.MathUtils.clamp(4.01-y, 0, 1)
      wall.setXYZ(j, x*s, y, z*s)
      const shade = (.034 + .013*fault) * (.36+.64*Math.exp((y-4)*.71))
      // Khi lùi máy để thấy toàn đường chiêu, vách đá chìm dần trong mây.
      const visibility = 1 - T.MathUtils.smoothstep(4 - y, .12, 1.95)
      colors.push(shade * .49, shade * .72, shade, visibility)
    }
    foundation.setAttribute('color', new T.Float32BufferAttribute(colors, 4))
    foundation.computeVertexNormals()
    const cliff = new T.Mesh(foundation, new T.MeshStandardMaterial({
      vertexColors: true, transparent: true, depthWrite: false, roughness: .91, flatShading: true
    }))
    cliff.position.y = -4.64
    scene.add(cliff)
    const bronze = new T.MeshStandardMaterial({ color: 0x9b7447, roughness: .51, metalness: .73 })
    const trim = new T.Mesh(new T.TorusGeometry(radius + .007, .006, 6, 192), bronze)
    trim.rotation.x = -Math.PI / 2
    trim.position.y = -.065
    scene.add(trim)
  }

  function lighting(renderer, scene) {
    const studio = new T.RoomEnvironment()
    const pmrem = new T.PMREMGenerator(renderer)
    scene.environment = pmrem.fromScene(studio, 0.03).texture
    scene.environmentIntensity = 0.255
    studio.dispose()
    pmrem.dispose()
    scene.add(new T.HemisphereLight(0xdbeaff, 0x73666c, .59))
    function sun(color, intensity, x, y, z) {
      const light = new T.DirectionalLight(color, intensity)
      light.position.set(x,y,z)
      light.target.position.set(0,1,0)
      scene.add(light, light.target)
      return light
    }
    const key = sun(0xffe3c6, 2.66, -3.34, 4.84, 3.38)
    key.castShadow = true
    key.shadow.mapSize.set(2048, 2048)
    Object.assign(key.shadow.camera, { left: -1.61, right: 1.61, top: 1.53, bottom: -1.53, near: 1, far: 10 })
    key.shadow.camera.updateProjectionMatrix()
    key.shadow.normalBias = 0.00127
    key.shadow.bias = -0.000069
    key.shadow.radius = 3.5
    sun(0xa9c8ff, .71, 2.75, 1.31, 2.33)
    sun(0xffcf9b, 4.35, 1.47, 2.65, -3.4)
    sun(0x97cfff, 2.43, -2.61, 2.28, -2.4)
    sun(0xfff3de, .33, -.3, 2.14, 4.89)
  }

  function contactShadow(scene) {
    const geometry = new T.PlaneGeometry(1, 1)
    const spot = new T.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false,
      uniforms: { strength: { value: 0.6 } },
      vertexShader: `
        varying vec2 coords;
        void main(){
          coords = uv - .5;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        varying vec2 coords;
        uniform float strength;
        void main() {
          float a = exp(-dot(coords,coords)*19.)*strength;
          gl_FragColor = vec4(.02,.023,.036,a);
        }`
    })
    const layers = ['Foot.L','Foot.R','Toe.L','Toe.R','Hips'].map(name => {
      const mesh = new T.Mesh(geometry,spot.clone())
      mesh.rotation.x = -Math.PI / 2
      mesh.scale.setScalar(name === 'Hips' ? 1.83 : 0.47)
      scene.add(mesh)
      return { mesh, name }
    })
    const pos = new T.Vector3()
    return anchors => {
      for (const { mesh, name } of layers) {
        anchors.get(name).getWorldPosition(pos)
        mesh.position.set(pos.x, 0.0002, pos.z)
        const rest = name.startsWith('Foot') ? 0.10 : 0.047
        const height = Math.max(0, pos.y - rest)
        mesh.material.uniforms.strength.value = name === 'Hips' ? 0.23 : 0.55 * Math.exp(-height * 12)
      }
    }
  }

  app.makeWorld = renderer => {
    const scene = new T.Scene()
    sky(scene)
    stoneFloor(scene)
    lighting(renderer, scene)
    return { scene, shadow: contactShadow(scene) }
  }
})(window.ThanhVan, window.THREE)
