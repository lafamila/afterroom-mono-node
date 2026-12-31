import { allocated } from './resources.mjs'
import { TextLayer } from './surfaces.mjs'
import { playerMaterial, zones } from './player.mjs'
import { waist } from './gestures.mjs'

// An 18 m tutorial hall can contain 36 ceiling panels plus prop lights.
export const lightCapacity = 48

// The shell is subdivided for per-vertex light evaluation. This keeps a room
// with many lights inexpensive on mobile GPUs and avoids shadow-map passes.
const vertex = `#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 color;
layout(location=3) in vec3 tex;

uniform vec3 eye;
uniform mat3 view;
uniform vec2 lens;
uniform vec4 pose;
uniform float roll;
uniform vec2 warning; // red light intensity, view roll in radians
uniform vec3 state; // scale, carry mode (-1: stowed note), active lamp/phone
uniform vec3 joints[8];  // hip/knee pairs then shoulder/elbow pairs
uniform vec2 gait[4];
uniform mat3 torso, head, leftArm, rightArm;
uniform bool attached;
uniform vec3 dyes[${zones.metal - 1}];
uniform int count;
uniform vec4 lamps[${lightCapacity}];
uniform vec3 hues[${lightCapacity}];
uniform float time;

out vec2 uv;
out vec3 actorNormal;
out vec3 actorView;
out vec3 cloth;
out vec2 paintUv;
out vec3 albedo;
out vec3 light;
out float depth;
flat out int layer;

void bend(inout vec3 pos, inout vec3 n, vec3 pivot, float angle) {
  mat2 turn = mat2(cos(angle), sin(angle), -sin(angle), cos(angle));
  pos.yz = pivot.yz + turn * (pos.yz - pivot.yz);
  n.yz = turn * n.yz;
}

void main() {
  vec3 local = position;
  vec3 n = normal;
  layer = int(tex.z);
  albedo = color;
  if (layer == ${playerMaterial}) {
    int zone = int(tex.x);
    int limb = int(tex.y) - 1;
    if (limb == 4) {
      vec3 neck = vec3(0.,1.495,.022);
      local = neck + head * (local - neck);
      n = head * n;
    } else if (limb >= 0) {
      // Rotate the distal segment first. Feather only a narrow band around
      // the joint, leaving boots and gloves rigid.
      vec3 hinge = joints[2*limb + 1];
      float weight = 1. - smoothstep(hinge.y - .048, hinge.y + .048, position.y);
      // The rigid knee shell and its fasteners rotate as one assembly.
      if (limb < 2 && zone == ${zones.straps} && abs(position.y - hinge.y) < .1) weight = .5;
      bend(local, n, hinge, gait[limb].y * weight);
      vec3 root = joints[2*limb];
      bend(local, n, root, gait[limb].x);
      if (limb >= 2) {
        mat3 shoulder = limb == 2 ? leftArm : rightArm;
        local = root + shoulder * (local - root);
        n = shoulder * n;
      }
    }
    if (limb < 0 || limb >= 2) {
      float weight = limb < 0 ? smoothstep(.885,1.09,position.y) : 1.;
      vec3 waist = vec3(0.,${waist},0.);
      local = mix(local, waist + torso * (local - waist), weight);
      n = mix(n, torso * n, weight);
    }
    if (zone > 0 && zone < ${zones.metal}) {
      vec3 dye = dyes[zone-1];
      if (dye.r >= 0.) albedo = dye * (.42 + .76 * max(color.r,max(color.g,color.b)));
    }
  }
  if (attached) {
    local = torso * local;
    n = torso * n;
  }
  if (state.y > 1.5) {
    local.yz = mat2(.7648, .6442, -.6442, .7648) * local.yz;
  }
  if (state.z > .5 && tex.x == 1. && tex.z == -1.) {
    // Blender marks the receiver separately from the fixed cradle.
    local.x += sin(time * 68.) * .012;
    local.y += abs(sin(time * 46.)) * .015;
    local.z += cos(time * 58.) * .005;
  }
  float c = cos(pose.w), s = sin(pose.w);
  mat3 rotation = mat3(c,0,-s, 0,1,0, s,0,c);
  if (roll != 0.) {
    mat2 turn = mat2(cos(roll), sin(roll), -sin(roll), cos(roll));
    local.xy = turn * local.xy;
    n.xy = turn * n.xy;
  }
  if (state.y < -.5) {
    mat2 lean = mat2(.36236, .93204, -.93204, .36236);
    local.yz = lean * local.yz;
    n.yz = lean * n.yz;
  }
  n = rotation * n;
  vec3 world = rotation * (local * state.x) + pose.xyz;
  vec3 p = view * (world - eye);
  if (state.y > .5) {
    // A hand model is expressed directly in eye space, independent of pitch.
    p = vec3(world.xy, -world.z);
    world = eye + transpose(view) * p;
    n = transpose(view) * vec3(n.xy, -n.z);
  }
  if (state.y < .5 && warning.y != 0.) {
    float rc = cos(warning.y), rs = sin(warning.y);
    p.xy = mat2(rc, rs, -rs, rc) * p.xy;
  }
  gl_Position = vec4(p.xy * lens, p.z * 1.0012 - .05003, p.z);
  depth = p.z;
  actorNormal = n;
  actorView = eye - world;
  cloth = position;
  paintUv = normal.y > .5 ? world.xz : vec2(world.x + world.z, world.y);
  uv = tex.xy;
  light = mix(vec3(.245, .23, .205), vec3(.31, .095, .078), warning.x) + .052 * n.y;
  for (int i = 0; i < count; i++) {
    vec3 l = lamps[i].xyz - world;
    float d2 = dot(l,l);
    float facing = max(0., dot(n,l) * inversesqrt(.001 + d2));
    float falloff = 1. / (1. + d2 * (.395 + d2 * .0058));
    light += hues[i] * lamps[i].w * (.04 + 1.08 * facing) * falloff;
  }
  if (state.z > 0.0 && local.y > 1.323 && local.y < 1.718) {
    light += vec3(.69,.49,.17);
  }
  if (state.y > .5) light = max(light,vec3(.86,.77,.68));
  if (layer >= ${TextLayer.board}) light = max(light, vec3(.87,.83,.76));
  if (layer >= ${TextLayer.names}) light = vec3(1.0);
  if (layer == -6) albedo = mix(albedo, vec3(1.2, .08, .05), warning.x);
  if (layer == -4 && normal.y > .9) albedo *= mix(vec3(1.), vec3(1.8, .16, .12), warning.x);
}`

const fragment = `#version 300 es
precision highp float;
precision highp sampler2DArray;
uniform sampler2DArray tiles;
uniform sampler2DArray textAtlas;
uniform vec2 resolution;
uniform float time;

in vec2 uv;
in vec3 actorNormal;
in vec3 actorView;
in vec3 cloth;
in vec2 paintUv;
in vec3 albedo;
in vec3 light;
in float depth;
flat in int layer;
out vec4 finalColor;

void main() {
  vec2 screen = gl_FragCoord.xy / resolution - .5;
  vec3 color = albedo;
  float opacity = 1.;
  vec2 radial = uv * 2. - 1.;
  if (layer == ${playerMaterial}) {
    int zone = int(uv.x + .5);
    vec3 n = normalize(actorNormal), v = normalize(actorView);
    float rim = pow(1. - clamp(dot(n,v),0.,1.), 3.);
    vec3 reflected = reflect(-v,n);
    color *= light;
    if (zone == ${zones.visor}) {
      // A dark curved face shield picks up the ceiling and a narrow
      // fluorescent reflection which tracks the viewer, not the mesh.
      float sky = smoothstep(-.05,.7,reflected.y);
      float strip = 1. - smoothstep(.025,.065,abs(reflected.y - .53));
      strip *= 1. - smoothstep(.44,.82,abs(reflected.x));
      color = color*.83 + vec3(.10,.14,.15)*sky + vec3(.20,.29,.31)*rim
              + vec3(.53,.52,.39)*strip;
    } else if (zone == ${zones.mask} || zone == ${zones.gloves} || zone == ${zones.boots} || zone == ${zones.metal}) {
      float shine = pow(max(0.,dot(reflected,normalize(vec3(-.32,1.,.22)))), 22.);
      color += (zone == ${zones.metal} ? .31 : .092) * vec3(.94,.88,.72) * (shine + .5*rim);
    } else {
      // Keep fine canvas fibres tied to the garment and soften at distance.
      vec2 weave = vec2(cloth.x + cloth.z, cloth.y) * 660.;
      float fade = 1. - smoothstep(.7,3.1,max(fwidth(weave.x),fwidth(weave.y)));
      color *= 1. + .048 * fade * sin(weave.x) * sin(weave.y);
      color += vec3(.05,.042,.03)*rim;
    }
    color /= max(1., max(color.r,max(color.g,color.b))*.77 + .31);
  } else if (layer == -8) {
    // A capsule gives rounded joins. Anchor the overspray to the surface so
    // grains do not shimmer when the camera moves.
    vec2 tangent = albedo.xy;
    float distance = length(uv - tangent * clamp(dot(uv,tangent), 0., albedo.z));
    vec3 cell = fract(floor(paintUv.xyx * 285.) * vec3(.1031,.11369,.13787));
    cell += dot(cell, cell.yzx + 19.19);
    float grain = fract((cell.x + cell.y) * cell.z);
    float feather = max(.003, fwidth(distance));
    float radius = .041 + .016 * (grain - .5);
    opacity = 1. - smoothstep(radius-feather, radius+feather, distance);
    opacity += (1. - opacity) * smoothstep(.72,.95,grain) * (1. - smoothstep(.04,.071,distance)) * .86;
    color = vec3(.93,.021,.016) * (.86 + .14 * grain) * clamp(light,vec3(.47),vec3(1.02));
  } else if (layer == -3) {
    // Contact shadow and a broader ambient penumbra.
    float r2 = dot(radial,radial);
    finalColor = vec4(.025,.018,.009, .46*exp(-3.7*r2) + .38*exp(-12.*r2));
    return;
  } else if (layer == -4) {
    finalColor = vec4(color, exp(-4.2 * dot(radial,radial)));
    return;
  } else if (layer == -5) {
    float dist = uv.y;
    float cutoff = abs(radial.x - (.21 - .73 * dist)) / (.104 + .78 * dist);
    finalColor = vec4(color, (1. - smoothstep(.25,1.,cutoff)) * pow(1. - dist, 1.32));
    return;
  } else if (layer == -7) {
    // A broad, soft spill extends from the full width of the threshold.
    float span = mix(.44, 1., uv.y);
    float width = 1. - smoothstep(span * .64, span, abs(radial.x));
    finalColor = vec4(color, width * .89 * pow(1. - uv.y, 2.4));
    return;
  } else if (layer == -6) {
    float ridges = .91 + .09 * sin(uv.y * 19.) + .021 * sin(uv.x * 270.);
    float jitter = .982 + .018 * sin(71. * time);
    color = mix(albedo, vec3(1.), .3) * 1.18 * ridges * jitter;
  } else if (layer != -2) {
    if (layer >= ${TextLayer.board}) {
      vec2 coordinates = uv;
      if (layer >= ${TextLayer.names}) coordinates.y = .5 + (uv.y - .5) * (layer >= ${TextLayer.emotes} ? .375 : .2);
      vec4 label = texture(textAtlas,vec3(coordinates,float(layer - ${TextLayer.board})));
      color *= label.rgb;
      opacity = label.a;
      if (opacity < .01) discard;
    } else if (layer >= 0) {
      color *= texture(tiles,vec3(uv,float(layer))).rgb;
    }
    color *= light;
    float peak = max(color.r, max(color.g, color.b));
    if (peak > .81 && layer < ${TextLayer.board}) color *= (.81 + .19 * (1. - exp((.81 - peak) * 5.26))) / peak;
  }
  color = mix(color, vec3(.36,.31,.19), min(.36, depth * depth * .0018));
  float grain = fract(52.982 * fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
  color *= 1. - .54 * dot(screen,screen);
  color += (grain - .5) * .022;
  finalColor = vec4(color, opacity);
}`

export function program(gl) {
  const result = allocated(gl.createProgram())
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = allocated(gl.createShader(type))
      try {
        gl.shaderSource(shader, source)
        gl.compileShader(shader)
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
          throw new Error('WebGL shader: ' + gl.getShaderInfoLog(shader))
        gl.attachShader(result, shader)
      } finally {
        gl.deleteShader(shader)
      }
    }
    gl.linkProgram(result)
    if (!gl.getProgramParameter(result, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(result))
    gl.useProgram(result)
  } catch (error) {
    gl.deleteProgram(result)
    throw error
  }
  const locations = {}
  for (const key of ['eye', 'view', 'lens', 'pose', 'roll', 'warning', 'state', 'joints', 'gait', 'torso', 'head', 'leftArm', 'rightArm', 'attached', 'dyes', 'count', 'lamps', 'hues', 'time', 'tiles', 'textAtlas', 'resolution']) {
    locations[key] = gl.getUniformLocation(result, key)
  }
  gl.uniform1i(locations.tiles, 0)
  gl.uniform1i(locations.textAtlas, 1)
  return { locations, dispose() { gl.useProgram(null); gl.deleteProgram(result) } }
}

export function upload(gl, mesh) {
  const vao = allocated(gl.createVertexArray())
  let vertices, indices
  try {
    vertices = allocated(gl.createBuffer())
    indices = allocated(gl.createBuffer())
  } catch (error) {
    if (vertices) gl.deleteBuffer(vertices)
    gl.deleteVertexArray(vao)
    throw error
  }
  const count = mesh.indices.length
  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices)
  gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices instanceof Float32Array ? mesh.vertices : new Float32Array(mesh.vertices), gl.STATIC_DRAW)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(mesh.indices), gl.STATIC_DRAW)
  for (let i = 0; i < 4; i++) {
    gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 48, i * 12)
  }
  return {
    draw(indexCount = count, start = 0) {
      gl.bindVertexArray(vao)
      gl.drawElements(gl.TRIANGLES, indexCount, gl.UNSIGNED_INT, start * 4)
    },
    dispose() {
      gl.deleteVertexArray(vao)
      gl.deleteBuffer(vertices)
      gl.deleteBuffer(indices)
    },
  }
}
