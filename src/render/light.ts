import * as THREE from 'three';

/** Shared shader pieces: noise, and the sun with the shadow that the stadium throws on everything. */
export const NOISE = /* glsl */ `
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec2 h22(vec2 p){ float n=h21(p); return vec2(n,h21(p+n+7.1)); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vn(p); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return s; }
float q3(float v){ return floor(clamp(v,0.,1.)*3.999)/3.; }
`;

/**
 * The stand behind the camera is never drawn, but its shadow is what gives the pitch depth. It is
 * solved per pixel by following the ray to the sun, so it can slide across the field all match long
 * at no cost in shadow maps, and falls on players as well as on grass.
 */
export const SHADE = /* glsl */ `
uniform vec3 uSun, uShade, uWarm, uHaze, uKey; uniform float uGrey, uHazeK, uFrost;
float hitBox(vec3 o, vec3 d, vec3 lo, vec3 hi){ vec3 a=(lo-o)/d,b=(hi-o)/d,m=min(a,b),M=max(a,b); float n=max(max(m.x,m.y),m.z); return step(.02,n)*step(n,min(min(M.x,M.y),M.z)); } // a point inside a box is not shaded by it
float standShade(vec3 p){
  vec3 d=uSun+vec3(1e-4);
  float s=hitBox(p,d,vec3(-38.,0.,33.),vec3(32.,17.5,58.));
  // Masts and flags along the edge of the roof: one repeated drawing on a vertical plane.
  vec3 q=p+d*((33.-p.z)/d.z); float u=mod(q.x+35.,14.), on=step(-38.,q.x)*step(q.x,32.);
  s=max(s,on*step(u,.22)*step(q.y,21.8)*step(17.,q.y)); s=max(s,on*step(.2,u)*step(u,2.6)*step(20.4,q.y)*step(q.y,21.8));
  s=max(s,hitBox(p,d,vec3(38.,0.,36.),vec3(39.4,29.,37.4))); s=max(s,hitBox(p,d,vec3(35.,29.,36.),vec3(42.5,33.5,37.)));
  s=max(s,hitBox(p,d,vec3(-90.,0.,-30.),vec3(-49.,12.7,28.))); s=max(s,hitBox(p,d,vec3(49.,0.,-30.),vec3(90.,12.7,28.)));
  return s*(1.-uGrey); // no sun, no shadow of the stand
}`;

export const sky = { top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, low: { value: new THREE.Color() }, cloudL: { value: new THREE.Color() }, cloudD: { value: new THREE.Color() }, cover: { value: 0.5 } };
/** Uniforms of `SHADE`, shared by every material. */
export const sun = { uSun: { value: new THREE.Vector3(0.4, 0.6, 0.6).normalize() }, uShade: { value: new THREE.Color() }, uWarm: { value: new THREE.Color() }, uHaze: { value: new THREE.Color() }, uRim: { value: new THREE.Color() },
  uGrey: { value: 0 }, uKey: { value: new THREE.Vector3(0, 1, 0) }, uHazeK: { value: 0.35 }, uFrost: { value: 0 } }; // overcast 0..1; where light comes from, straight above under the clouds; snow lying on roofs and boards

const lin = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b);
const NOON = { shade: new THREE.Color(0x8591d6), warm: lin(1.10, 1.03, 0.88), haze: new THREE.Color(0xbfe4ff), rim: new THREE.Color(0xfff0c0), top: new THREE.Color(0x1f6fd8), mid: new THREE.Color(0x62b4f4), low: new THREE.Color(0xd3f0ff), cloudL: new THREE.Color(0xffffff), cloudD: new THREE.Color(0x9fbfe8) };
const DUSK = { shade: new THREE.Color(0x8a80d2), warm: lin(1.22, 0.96, 0.68), haze: new THREE.Color(0xffc890), rim: new THREE.Color(0xffc070), top: new THREE.Color(0x3a5fc0), mid: new THREE.Color(0xf0a878), low: new THREE.Color(0xffdf9e), cloudL: new THREE.Color(0xffe2b0), cloudD: new THREE.Color(0xc07a98) };

// Under the clouds the two tones stay, closer together: what was sunlight is now light from above.
const RAIN = { shade: new THREE.Color(0x9fafca), warm: lin(0.54, 0.64, 0.80), haze: new THREE.Color(0x8fa3b8), rim: new THREE.Color(0xdcecff), top: new THREE.Color(0x3c4a62), mid: new THREE.Color(0x6a7d96), low: new THREE.Color(0xa9b9c8), cloudL: new THREE.Color(0x8d9cb2), cloudD: new THREE.Color(0x46546c) };
const SNOW = { shade: new THREE.Color(0xb4c3e2), warm: lin(0.72, 0.80, 0.98), haze: new THREE.Color(0xdce8f5), rim: new THREE.Color(0xffffff), top: new THREE.Color(0x7d92b8), mid: new THREE.Color(0xb4c6de), low: new THREE.Color(0xe9f1fa), cloudL: new THREE.Color(0xe6edf7), cloudD: new THREE.Color(0x9fb1cd) };
const ABOVE = new THREE.Vector3(0.12, 1, 0.1).normalize();

/** An afternoon in one match: `u` goes from 0 at kick-off to 1 at the final whistle. */
export function setSun(u: number, rain = 0, snow = 0) {
  const w = u * u * (3 - 2 * u); // colours turn late, the sun moves all the time
  sun.uSun.value.set(0.5 - 1.12 * u, 0.62 - 0.27 * u, 0.58 + 0.06 * u).normalize();
  sun.uShade.value.copy(NOON.shade).lerp(DUSK.shade, w); sun.uWarm.value.copy(NOON.warm).lerp(DUSK.warm, w);
  sun.uHaze.value.copy(NOON.haze).lerp(DUSK.haze, w); sun.uRim.value.copy(NOON.rim).lerp(DUSK.rim, w);
  for (const k of ['top', 'mid', 'low', 'cloudL', 'cloudD'] as const) sky[k].value.copy(NOON[k]).lerp(DUSK[k], w);
  const grey = Math.max(rain, snow), P = snow > rain ? SNOW : RAIN;
  if (grey > 0) {
    sun.uShade.value.lerp(P.shade, grey); sun.uWarm.value.lerp(P.warm, grey); sun.uHaze.value.lerp(P.haze, grey); sun.uRim.value.lerp(P.rim, grey);
    for (const k of ['top', 'mid', 'low', 'cloudL', 'cloudD'] as const) sky[k].value.lerp(P[k], grey);
  }
  sun.uGrey.value = grey; sun.uFrost.value = snow; sun.uHazeK.value = 0.35 + 0.4 * grey; sky.cover.value = 0.5 + 0.35 * grey;
  sun.uKey.value.copy(sun.uSun.value).lerp(ABOVE, grey).normalize();
}
setSun(0);
