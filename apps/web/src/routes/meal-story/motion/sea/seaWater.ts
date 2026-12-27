// 바다의 물 — 하늘과 수면, 깊어질수록 어두워지는 물빛, 빛줄기, 수면의 물무늬를 그리는 조각 셰이더 하나(WebGL, 라이브러리 없음).
// WebGL 을 못 쓰는 기기에서는 createWater 가 null 을 주고, 부르는 쪽이 같은 물빛(waterColor)의 그러데이션을 바탕에 깐다.

type Rgb = readonly [number, number, number];

/** 깊이마다의 물빛 — 기준선(2,300)을 지나며 빛이 꺼진다. 셰이더와 그러데이션이 같은 표를 쓴다. */
const STOPS: readonly (readonly [number, Rgb])[] = [
  [0, [0.5, 0.9, 0.87]],
  [190, [0.13, 0.7, 0.78]],
  [760, [0.03, 0.47, 0.67]],
  [1450, [0.02, 0.31, 0.54]],
  [2180, [0.018, 0.2, 0.42]],
  [2460, [0.012, 0.075, 0.215]],
  [3500, [0.006, 0.026, 0.095]],
];

export const waterRgb = (depth: number): Rgb => {
  let out: Rgb = STOPS[0]![1];
  for (let i = 1; i < STOPS.length; i += 1) {
    const [from] = STOPS[i - 1]!;
    const [to, color] = STOPS[i]!;
    const p = Math.min(1, Math.max(0, (depth - from) / (to - from)));
    out = [out[0] + (color[0] - out[0]) * p, out[1] + (color[1] - out[1]) * p, out[2] + (color[2] - out[2]) * p];
  }
  return out;
};

export const waterColor = (depth: number): string => `rgb(${waterRgb(depth).map((v) => Math.round(v * 255)).join(' ')})`;

const num = (v: number): string => (Number.isInteger(v) ? `${v}.` : `${v}`);
const vec = (c: Rgb): string => `vec3(${c.map(num).join(',')})`;
const RAMP = STOPS.slice(1)
  .map(([to, color], i) => `c=mix(c,${vec(color)},clamp((m-${num(STOPS[i]![0])})/${num(to - STOPS[i]![0])},0.,1.));`)
  .join('');

const VERTEX = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
// R 창 크기(px) · T 시간(초) · S 스크롤 · K 깊이 1 의 px · F 수면의 y · L 깊은 곳의 등불(0~1) · D 캔버스 배율 · C 캔버스의 높이(그린 점)
// · O 캔버스가 창 위로 더 나온 만큼(px). p 는 창 안의 자리라, 캔버스가 어디에 놓여도 같은 물이다.
const FRAGMENT = `precision highp float;
uniform vec2 R;uniform float T,S,K,F,L,D,C,O;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);}
float cloud(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*noise(p);p=p*2.03+7.1;a*=.5;}return s;}
vec3 ramp(float m){vec3 c=${vec(STOPS[0]![1])};${RAMP}return c;}
float caustic(vec2 p,float t){vec2 q=mod(p*6.2832,6.2832)-250.,i=q;float c=1.;
 for(int k=0;k<4;k++){float s=t*(1.-3.5/float(k+1));
  i=q+vec2(cos(s-i.x)+sin(s+i.y),sin(s-i.y)+cos(s+i.x));
  c+=1./length(vec2(q.x/(sin(i.x+s)/.005),q.y/(cos(i.y+s)/.005)));}
 c/=4.;c=1.17-pow(c,1.4);return pow(abs(c),8.);}
void main(){
 vec2 p=vec2(gl_FragCoord.x,C-gl_FragCoord.y)/D-vec2(0.,O);
 float line=F-S;
 float w=5.*sin(p.x*.016+T*.9)+3.*sin(p.x*.037-T*1.25)+1.6*sin(p.x*.083+T*2.1);
 float w2=6.*sin(p.x*.012-T*.7+2.)+3.*sin(p.x*.031+T*1.1);
 float d=p.y-line-w,back=p.y-line+11.-w2;
 vec3 c;
 if(d<0.){
  float v=clamp(p.y/max(line,1.),0.,1.);
  c=mix(vec3(.66,.88,.92),vec3(1.,.945,.84),pow(v,1.35));
  vec2 g=(p-vec2(R.x*.5,line-40.))/vec2(max(R.x*.75,280.),240.);
  c+=vec3(.16,.10,.02)*exp(-dot(g,g)*1.8);
  c+=(cloud(vec2(p.x*.006+T*.012,p.y*.016))-.5)*.05;
  if(back>0.)c=mix(c,vec3(.55,.88,.88),.62);
 }else{
  float m=(S+p.y-F)/K;
  c=ramp(m);
  vec2 v=p-vec2(R.x*.64,line-300.);
  float a=atan(v.x,v.y);
  float ray=smoothstep(.38,.92,noise(vec2(a*13.+T*.05,T*.16)))*.62+smoothstep(.42,.95,noise(vec2(a*29.-T*.06,4.+T*.22)))*.42;
  c+=ray*exp(-m/640.)*vec3(.40,.52,.44)*.62;
  if(m<900.)c+=caustic(vec2(p.x,S+p.y)*vec2(.0036,.0052),T*.55+20.)*exp(-m/210.)*vec3(.55,.62,.52)*.55;
  c*=.94+.13*cloud(vec2(p.x*.0032+T*.018,(S+p.y)*.0026-T*.01));
  vec2 lamp=(p-vec2(R.x*.5,R.y*.47))/vec2(max(R.x*.62,300.),R.y*.44);
  c+=L*exp(-dot(lamp,lamp)*1.5)*vec3(.018,.115,.185);
  float edge=smoothstep(.35,1.05,length((p/R-.5)*vec2(1.05,1.15)));
  c*=1.-edge*.42*clamp(m/2300.,0.,1.);
  c=mix(c,vec3(.93,1.,.97),exp(-d*.30)*.85+exp(-d*.045)*.20);
 }
 c+=(hash(gl_FragCoord.xy+fract(T)*61.)-.5)/160.;
 gl_FragColor=vec4(c,1.);
}`;

export interface WaterView {
  /** 창의 크기(px). */
  w: number;
  h: number;
  scroll: number;
  k: number;
  surface: number;
  /** 깊은 곳의 등불(0~1) — 어두워진 뒤 가운데가 은은하게 보이게. */
  lamp: number;
  /** 캔버스가 창 위로 더 나온 만큼(px) — 없으면 캔버스가 곧 창이다. */
  above?: number;
}

export interface Water {
  /** 캔버스의 크기(px) — 창보다 클 수 있다. */
  resize: (w: number, h: number, ratio: number) => void;
  draw: (t: number, view: WaterView) => void;
  dispose: () => void;
}

const compile = (gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null => {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
};

/** 캔버스에 물을 붙인다 — WebGL 이 없거나 셰이더를 못 만들면 null. keep = 그린 것을 남긴다(그림 한 장을 찍을 때). */
export const createWater = (canvas: HTMLCanvasElement, keep = false): Water | null => {
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, preserveDrawingBuffer: keep, powerPreference: 'low-power' });
  const program = gl?.createProgram();
  if (!gl || !program) return null;
  const parts = [compile(gl, gl.VERTEX_SHADER, VERTEX), compile(gl, gl.FRAGMENT_SHADER, FRAGMENT)];
  for (const part of parts) {
    if (!part) return null;
    gl.attachShader(program, part);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  // 화면을 덮는 큰 세모 하나.
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const u = { R: uniform('R'), T: uniform('T'), S: uniform('S'), K: uniform('K'), F: uniform('F'), L: uniform('L'), D: uniform('D'), C: uniform('C'), O: uniform('O') };
  return {
    resize: (w, h, ratio) => {
      canvas.width = Math.max(1, Math.round(w * ratio));
      canvas.height = Math.max(1, Math.round(h * ratio));
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform1f(u.C, canvas.height);
      gl.uniform1f(u.D, ratio);
    },
    draw: (t, view) => {
      gl.uniform2f(u.R, view.w, view.h);
      gl.uniform1f(u.O, view.above ?? 0);
      gl.uniform1f(u.T, t);
      gl.uniform1f(u.S, view.scroll);
      gl.uniform1f(u.K, view.k);
      gl.uniform1f(u.F, view.surface);
      gl.uniform1f(u.L, view.lamp);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose: () => {
      gl.deleteBuffer(buffer);
      for (const part of parts) gl.deleteShader(part);
      gl.deleteProgram(program);
    },
  };
};
