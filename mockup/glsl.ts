/** Shared shader pieces: noise and the shadow of the unseen near stand, solved analytically so it can move with the sun. */
export const NOISE = /* glsl */ `
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec2 h22(vec2 p){ float n=h21(p); return vec2(n,h21(p+n+7.1)); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vn(p); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return s; }
`;
export const STAND = /* glsl */ `
uniform vec3 uSun; uniform float uSunOn;
float hitBox(vec3 o, vec3 d, vec3 lo, vec3 hi){ vec3 a=(lo-o)/d,b=(hi-o)/d,m=min(a,b),M=max(a,b); float n=max(max(m.x,m.y),m.z),f=min(min(M.x,M.y),M.z); return (f>max(n,0.02))?1.:0.; }
/** 1 where the sun is blocked by the stands. */
float standShade(vec3 p){
  float s=0.; vec3 d=uSun+vec3(1e-4);
  s=max(s,hitBox(p,d,vec3(-34.,0.,34.),vec3(30.,17.,58.)));
  s=max(s,hitBox(p,d,vec3(-34.,17.,32.),vec3(30.,18.,58.)));
  for(int i=0;i<6;i++){ float x=-31.+float(i)*11.6; s=max(s,hitBox(p,d,vec3(x,18.,33.),vec3(x+.22,21.8,33.22))); s=max(s,hitBox(p,d,vec3(x+.2,20.4,33.),vec3(x+2.6,21.8,33.2))); }
  s=max(s,hitBox(p,d,vec3(36.,0.,36.),vec3(38.,30.,38.))); s=max(s,hitBox(p,d,vec3(33.,30.,36.),vec3(41.,35.,37.)));
  s=max(s,hitBox(p,d,vec3(-90.,0.,-30.),vec3(-56.,15.,30.)));
  s=max(s,hitBox(p,d,vec3(56.,0.,-30.),vec3(90.,15.,30.)));
  return s;
}`;
