// Sân tập trên đỉnh núi. Nền xa dùng toàn cảnh cuốn quanh trục đứng.
;((app, T) => {
  function sky(scene) {
    const panorama = new T.TextureLoader().load('data/mountains.png', () => app.invalidate())
    panorama.colorSpace = T.SRGBColorSpace
    // Giữ cùng độ nét tại chỗ nối, kể cả khi tọa độ ngang trở về 0.
    panorama.generateMipmaps = false
    panorama.minFilter = T.LinearFilter
    const dome = new T.Mesh(new T.SphereGeometry(78, 80, 48), new T.ShaderMaterial({
      uniforms: { panorama: { value: panorama } },
      side: T.BackSide, depthWrite: false,
      vertexShader: `
        varying vec3 direction;
        void main() {
          direction = position;
          vec4 projected = projectionMatrix * vec4(mat3(viewMatrix) * direction, 1.0);
          gl_Position = projected.xyww;
        }`,
      fragmentShader: `
        uniform sampler2D panorama;
        varying vec3 direction;
        void main() {
          vec3 ray = normalize(direction);
          float h = asin(clamp(ray.y, -1.0, 1.0));
          float az = atan(ray.x, -ray.z);
          float v = 0.54 + h * 1.67;
          // Chồng nhẹ hai mép ảnh ở mỗi góc phần tư để nối các dãy núi.
          float u = fract(0.815 + az * 0.63661977) * 0.89;
          float y = clamp(v, 0.002, 0.998);
          vec3 mountains = texture2D(panorama, vec2(u, y)).rgb;
          vec3 previous = texture2D(panorama, vec2(u + 0.89, y)).rgb;
          mountains = mix(previous, mountains, smoothstep(0.002, 0.108, u));
          vec3 color = mix(mountains, vec3(0.028,0.060,0.091), smoothstep(0.9,1.38,v));
          color = mix(color, vec3(0.037,0.064,0.08), 1.0-smoothstep(-0.1,0.18,v));
          color = pow(max(color,vec3(0.)), vec3(1.38)) * vec3(.182,.243,.353);
          color *= mix(.66,1.04,smoothstep(-.06,.72,v));
          float dusk = smoothstep(.50,.98,v) * (.67+.33*sin(9.0*az));
          color += vec3(.156,.059,.027) * dusk * mountains.r;
          color += vec3(.0025,.006,.013);
          gl_FragColor = vec4(color,1.);
          #include <colorspace_fragment>
        }`
    }))
    dome.renderOrder = -10
    dome.frustumCulled = false
    scene.add(dome)
  }

  function stoneFloor(scene) {
    const rock = new T.MeshStandardMaterial({ color: 0x314051, roughness: 0.45, metalness: 0.1, envMapIntensity: .085 })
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
        diffuseColor.rgb = mix(slate,vec3(.209,.116,.047)*brightness,clamp(ornament,0.,.87));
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
        outgoingLight = .79 * totalDiffuse + highlights * polish / (1. + 1.6 * strength);
        #include <opaque_fragment>
      `)
    }
    const base = new T.Mesh(new T.CircleGeometry(5.55, 180), rock)
    base.rotation.x = -Math.PI / 2
    base.position.y = 0
    base.receiveShadow = true
    scene.add(base)
    const masonry = new T.MeshStandardMaterial({ color: 0x263247, roughness: .86, envMapIntensity: .16 })
    const rim = new T.Mesh(new T.CylinderGeometry(5.55, 5.48, 0.2, 180, 1, true), masonry)
    rim.position.y = -0.1
    scene.add(rim)
    // Bậc đá và sườn núi vẫn nằm dưới chân võ đài khi lùi máy ở màn hình dọc.
    for (let i = 0; i < 3; i++) {
      const r = 5.75 + .24 * i
      const step = new T.Mesh(new T.CylinderGeometry(r, r + .02, .202, 144), masonry)
      step.position.y = -.298 - .2 * i
      scene.add(step)
    }
    const foundation = new T.CylinderGeometry(6.04, 8.35, 8, 128, 19, true)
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
      colors.push(shade*.49,shade*.72,shade)
    }
    foundation.setAttribute('color', new T.Float32BufferAttribute(colors,3))
    foundation.computeVertexNormals()
    const cliff = new T.Mesh(foundation, new T.MeshStandardMaterial({ vertexColors: true, roughness: .91, flatShading: true }))
    cliff.position.y = -4.78
    scene.add(cliff)
    const bronze = new T.MeshStandardMaterial({ color: 0x9b7447, roughness: 0.51, metalness: 0.73 })
    for (const r of [4.82, 4.88, 5.38]) {
      const trim = new T.Mesh(new T.TorusGeometry(r, 0.004, 6, 180), bronze)
      trim.rotation.x = Math.PI / 2
      trim.position.y = -.001
      scene.add(trim)
    }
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
    sun(0xffcf9b, 3.6, 1.47, 2.65, -3.4)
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
