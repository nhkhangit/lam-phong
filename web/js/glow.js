// Giữ ánh sáng vượt trắng trong bộ đệm cho tới lúc ghép vầng sáng và chuyển sang sRGB.
;((app, T) => {
  const vertex = `
    varying vec2 st;
    void main() {
      st = position.xy * .5 + .5;
      gl_Position = vec4(position.xy, 0., 1.);
    }`
  const extract = `
    uniform sampler2D source;
    uniform vec2 stepUV;
    varying vec2 st;
    vec3 bright(vec2 offset) {
      vec3 c = texture2D(source, st + offset * stepUV).rgb;
      float peak = max(c.g, max(c.r,c.b));
      return min(c, vec3(12.0)) * smoothstep(.81, 1.82, peak);
    }
    void main() {
      vec3 glow = bright(vec2(-1.,-1.)) + bright(vec2(-1.,1.)) +
                  bright(vec2(1.,-1.)) + bright(vec2(1.,1.));
      gl_FragColor = vec4((glow + 2.0 * bright(vec2(0.))) / 6.0, 1.);
    }`
  const blur = `
    uniform sampler2D source;
    uniform vec2 stepUV;
    varying vec2 st;
    void main() {
      vec3 s = texture2D(source, st).rgb * .227027;
      vec2 a = stepUV * 1.384615;
      vec2 b = stepUV * 3.230769;
      s += (texture2D(source, st+a).rgb+texture2D(source, st-a).rgb)*.316216;
      s += (texture2D(source, st+b).rgb+texture2D(source, st-b).rgb)*.07027;
      gl_FragColor = vec4(s, 1.);
    }`
  const combine = `
    uniform sampler2D source;
    uniform sampler2D nearGlow;
    uniform sampler2D farGlow;
    uniform sampler2D eyeDepth;
    uniform vec2 stepUV;
    uniform vec4 lens;
    varying vec2 st;
    float metres(vec2 uv) {
      float d = texture2D(eyeDepth,uv).x;
      if (lens.w == 0.) return mix(lens.x,lens.y,d);
      return lens.x / (1. - d*(1. - lens.x/lens.y));
    }
    // Opposed samples cancel the slope of a smooth, tilted surface.
    float horizon(vec2 uv, float z, float radius) {
      float rise = z - metres(uv);
      return rise * inversesqrt(rise*rise + radius*radius) *
             (1. - smoothstep(.046,.152,abs(rise)));
    }
    float ambient(float z) {
      float scale = (lens.w > 0. ? z : 1.) * lens.z;
      float spread = clamp(.061 / scale, 3., 48.);
      float occlusion = 0.;
      vec2 dir = vec2(.94,.342);
      mat2 turn = mat2(-.7374,.6755,-.6755,-.7374);
      for (int j = 0; j < 9; j++) {
        float span = (float(j)+.5)/9.;
        float r = 1.38 + span*span*spread;
        vec2 delta = dir*stepUV*r;
        float pair = horizon(st+delta,z,scale*r) + horizon(st-delta,z,scale*r);
        occlusion += clamp(pair-.094,0.,1.4);
        dir = turn*dir;
      }
      float portrait = 1. - smoothstep(.48,1.48, scale / stepUV.y);
      return 1. - min(.54, occlusion*.123) * (1. - .58*portrait);
    }
    void main() {
      // Resolve fine silhouettes in a compact neighbourhood. A perceptual
      // average prevents a bright sky from washing out individual dark hairs.
      vec2 d = stepUV * vec2(.69, .32);
      vec2 e = vec2(-d.y, d.x);
      vec3 center = texture2D(source, st).rgb;
      vec3 points = sqrt(max(vec3(0.), texture2D(source, st+d).rgb))
                  + sqrt(max(vec3(0.), texture2D(source, st-d).rgb))
                  + sqrt(max(vec3(0.), texture2D(source, st+e).rgb))
                  + sqrt(max(vec3(0.), texture2D(source, st-e).rgb));
      vec3 filtered = mix(sqrt(max(vec3(0.),center)), .25*points, .75);
      vec3 base = filtered * filtered;
      vec3 a = texture2D(nearGlow,st).rgb;
      vec3 b = texture2D(farGlow,st).rgb;
      float z = metres(st);
      if (z < min(20., lens.y*.985)) base *= ambient(z);
      gl_FragColor = vec4(base + .135 * a + .173 * b, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`

  app.makeGlow = renderer => {
    if (!renderer.extensions.has('EXT_color_buffer_float')) {
      return (scene, camera) => renderer.render(scene, camera)
    }
    const gl = renderer.getContext()
    const samples = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)
    const multisample = Array.from(samples || []).find(count => count <= 4) || 0
    const target = (depthBuffer = false) => new T.WebGLRenderTarget(1, 1, {
      type: T.HalfFloatType, depthBuffer,
      samples: depthBuffer ? multisample : 0
    })
    const frame = target(true)
    frame.depthTexture = new T.DepthTexture(1, 1, T.UnsignedIntType)
    const buffer = target()
    const small = [target(), target()]
    const broad = [target(), target()]
    const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 2)
    const panel = new T.Mesh(new T.PlaneGeometry(2, 2), null)
    panel.frustumCulled = false
    const scene = new T.Scene()
    scene.add(panel)
    function filter(fragmentShader) {
      return new T.ShaderMaterial({
        uniforms: {
          source: { value: null }, stepUV: { value: new T.Vector2() },
          nearGlow: { value: small[1].texture }, farGlow: { value: broad[1].texture }
        },
        vertexShader: vertex, fragmentShader, depthTest: false, depthWrite: false
      })
    }
    const isolate = filter(extract)
    const soften = filter(blur)
    const finish = filter(combine)
    finish.uniforms.eyeDepth = { value: frame.depthTexture }
    finish.uniforms.lens = { value: new T.Vector4() }
    const size = new T.Vector2()
    function run(shader, input, output, x = 0, y = 0) {
      shader.uniforms.source.value = input.texture
      shader.uniforms.stepUV.value.set(x, y)
      panel.material = shader
      renderer.setRenderTarget(output)
      renderer.render(scene, camera)
    }
    function feather(input, targets) {
      const [x, y] = targets
      run(soften, input, x, 1.23 / x.width, 0)
      run(soften, x, y, 0, 1.23 / y.height)
    }
    return (world, lens, reduced) => {
      const frameSamples = reduced ? 0 : multisample
      if (frame.samples !== frameSamples) {
        frame.dispose()
        frame.samples = frameSamples
      }
      renderer.getDrawingBufferSize(size)
      if (size.x !== frame.width || size.y !== frame.height) {
        frame.setSize(size.x, size.y)
        for (const layer of [buffer, ...small]) {
          layer.setSize(Math.ceil(size.x / 3), Math.ceil(size.y / 3))
        }
        for (const layer of broad) {
          layer.setSize(Math.ceil(size.x / 11), Math.ceil(size.y / 11))
        }
      }
      renderer.setRenderTarget(frame)
      renderer.render(world, lens)
      run(isolate, frame, buffer, 1 / size.x, 1 / size.y)
      feather(buffer, small)
      feather(small[1], broad)
      const pitch = 2 / (lens.projectionMatrix.elements[5] * size.y)
      finish.uniforms.lens.value.set(lens.near, lens.far, pitch, lens.isPerspectiveCamera ? 1 : 0)
      run(finish, frame, null, 1 / size.x, 1 / size.y)
    }
  }
})(window.ThanhVan, window.THREE)
