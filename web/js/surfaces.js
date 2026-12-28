// Bề mặt theo vị trí lúc may. Thớ vải, vết xước và lỗ chân lông đi theo da và xương.
;((app, T) => {
  const grain = `
    varying vec3 restPoint;
    float hash31(vec3 p) {
      p = fract(p * vec3(.1031,.1030,.0973));
      p += dot(p, p.yxz + 33.33);
      return fract((p.x + p.y) * p.z);
    }
    float grainAt(vec3 p) {
      vec3 i = floor(p);
      vec3 f = fract(p);
      f = f * f * (3. - 2. * f);
      vec2 e = vec2(0., 1.);
      return mix(
        mix(mix(hash31(i), hash31(i + e.yxx), f.x),
            mix(hash31(i + e.xyx), hash31(i + e.yyx), f.x), f.y),
        mix(mix(hash31(i + e.xxy), hash31(i + e.yxy), f.x),
            mix(hash31(i + e.xyy), hash31(i + e.yyy), f.x), f.y), f.z);
    }
    float sampleGrain(float frequency) {
      vec3 p = restPoint * frequency;
      float spread = max(length(dFdx(p)), length(dFdy(p)));
      return (grainAt(p) - .5) * (1. - smoothstep(1.1, 3.6, spread));
    }
  `

  const surfaces = {
    skin: `
      float pores = sampleGrain(1560.);
      float detail = sampleGrain(427.);
      float flush = sampleGrain(37.);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.866,.520,.441), .075);
      diffuseColor.rgb *= 1. + vec3(.058,.067,.065)*flush + .038*pores + .032*detail;
      float relief = .000018*pores + .000027*detail;
    `,
    hair: `
      float phase = uvFibre.x + .010 * sin(11. * uvFibre.y + uvFibre.x * 5.4);
      float scale = min(1., 1./max(1., fwidth(phase)*84.));
      float line = (.58 * sin(phase*157.0796) + .33 * sin(phase*295.31) + .17 * sin(phase*483.805)) * scale;
      float lightHair = smoothstep(.076, .52, dot(diffuseColor.rgb, vec3(.213,.715,.072)));
      diffuseColor.rgb *= mix(1.68, .75, lightHair) * (1. + .47*line);
      float relief = .000016*line;
      // The longitudinal tangent stays aligned with the lock as it moves.
      vec3 along = dFdx(vViewPosition) * dFdy(uvFibre.x) - dFdy(vViewPosition) * dFdx(uvFibre.x);
      along *= inversesqrt(max(dot(along, along), 1.e-20));
    `,
    silk: `
      vec3 p = restPoint;
      float fiber = sampleGrain(523.);
      float ground = sampleGrain(127.);
      float u = dot(p, vec3(24.,15.6,0.));
      float v = dot(p, vec3(.63,-1.75,24.));
      vec2 phase = vec2(u+v, u-v);
      float band = smoothstep(.77,.96, max(cos(6.283185*phase.x),cos(6.283185*phase.y)));
      float embroidery = band*(.43+.57*pow(abs(cos(3.1415926*(v-u))),2.)) *
                         (1. - smoothstep(.08,.57,length(fwidth(phase))));
      diffuseColor.rgb *= 1. + .17*embroidery + .32*fiber + .122*ground;
      float relief = .00017*fiber + .00023*ground + .00013*embroidery;
    `,
    garment: `
      float fiber = sampleGrain(419.);
      float ground = sampleGrain(84.);
      diffuseColor.rgb *= 1. + .37*fiber + .144*ground;
      float relief = .000185*fiber + .00021*ground;
    `,
    bronze: `
      float scratch = sampleGrain(429.) + .53*sampleGrain(242.);
      float patina = sampleGrain(63.) + .32*sampleGrain(17.);
      diffuseColor.rgb *= 1. + .29*scratch + vec3(.43,.32,.25)*patina;
      float relief = .000082*scratch + .000130*patina;
    `,
    hide: `
      float grain = sampleGrain(355.);
      float mottling = sampleGrain(53.);
      diffuseColor.rgb *= 1. + .24*grain + .283*mottling;
      float relief = .00028*grain + .0003*mottling;
    `
  }

  function materialType(key) {
    if (key.startsWith('hair') || key === 'strand' || key === 'gossamer') return 'hair'
    if (key === 'skin') return 'skin'
    if (key === 'browline' || key === 'fuzz') return 'brow'
    if (['moonSilk','pearlSilk','silverSilk','mistSilk','silkInk','satinInk','knotSilk','river','silvery','celadon'].includes(key)) return 'silk'
    if (['wovenInk','dark','crimson','pressed','braid','braidLight'].includes(key)) return 'garment'
    if (['leather','welt','boot','wrap','bootInk','inkLeather'].includes(key)) return 'hide'
    if (['brass','gold','iron','oxid','lightgold','craneGold','goldLip','quill','purl','wheat'].includes(key)) return 'bronze'
  }

  app.finishSurface = (name, material) => {
    const type = materialType(name)
    if (!type) return
    if (type === 'brow') {
      material.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `
          #include <lights_fragment_end>
          reflectedLight.directSpecular *= .14;
          reflectedLight.indirectSpecular *= .15;`)
      }
      return
    }
    material.customProgramCacheKey = () => type
    material.onBeforeCompile = shader => {
      if (type === 'skin') {
        shader.vertexShader = 'attribute float crease;attribute float gloss;varying float contact;varying float silkGloss;\n' +
          shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nsilkGloss=gloss;contact=crease;')
        shader.fragmentShader = 'varying float contact;varying float silkGloss;\n' +
          shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
            #include <roughnessmap_fragment>
            roughnessFactor = mix(roughnessFactor,.415,silkGloss);`)
      }
      shader.vertexShader = 'varying vec2 uvFibre;varying vec3 restPoint;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\nrestPoint=position;uvFibre=uv;')
      shader.fragmentShader = "varying vec2 uvFibre;\n" + grain + shader.fragmentShader.replace(
        '#include <color_fragment>', '#include <color_fragment>\n' + surfaces[type]
      ).replace('#include <lights_fragment_end>', `
        #include <lights_fragment_end>
        ${type === 'skin' ? `
          // Soft forward scatter on curved areas of bare skin.
          vec3 transmitted = diffuseColor.rgb * vec3(.91,.794,.778);
          reflectedLight.directDiffuse = .61 * reflectedLight.directDiffuse + .43 * transmitted;
          reflectedLight.directSpecular *= .23 + .32 * silkGloss;
          reflectedLight.indirectSpecular *= .37 + .29 * silkGloss;
          float shadow = smoothstep(.10, .918, contact);
          reflectedLight.directSpecular *= 1. - .996 * shadow;
          reflectedLight.indirectSpecular *= 1. - .99 * shadow;
          reflectedLight.directDiffuse *= 1. - .67 * shadow;
          reflectedLight.indirectDiffuse *= 1. - .49 * shadow;` : ''}
        ${type === 'hair' ? `
          vec3 softbox = normalize(vec3(-.48, .67, .57));
          vec3 halfLight = normalize(normalize(vViewPosition) + softbox);
          float fibreAngle = dot(along, halfLight);
          float band = exp(-7. * fibreAngle * fibreAngle);
          float lightness = max(0., dot(normal, softbox)*.67 + .33);
          float sheen = (.014 + .047 * band) * lightness * (.96 + .31*line);
          reflectedLight.directSpecular *= .41;
          reflectedLight.indirectSpecular *= .78;
          reflectedLight.indirectSpecular += vec3(1.,.871,.77) * sheen;
          reflectedLight.indirectDiffuse += diffuseColor.rgb * mix(.32, .07, lightHair);` : ''}
      `).replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
        vec3 vx = cross(dy, normal), vy = cross(normal, dx);
        float volume = dot(dx, vx);
        vec3 gradient = sign(volume) * (dFdx(relief)*vx + dFdy(relief)*vy);
        normal = normalize(normal - gradient / max(abs(volume),1.e-10));
      `)
    }
  }
})(window.ThanhVan, window.THREE)
