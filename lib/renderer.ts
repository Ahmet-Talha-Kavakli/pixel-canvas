// WebGL renderer for the pixel canvas.
//
// The board is one 256x256 texture sampled with NEAREST, drawn on a single quad.
// A changed pixel is uploaded on its own with texSubImage2D, so placements stay
// cheap however busy the board gets.

import { CANVAS_WIDTH, CANVAS_HEIGHT, PALETTE, EMPTY, EMPTY_RGB } from './protocol';

// Palette hex values as RGB
const PALETTE_RGB: [number, number, number][] = PALETTE.map((hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
});

function colorRGB(c: number): [number, number, number] {
  if (c === EMPTY) return EMPTY_RGB;
  return PALETTE_RGB[c] ?? EMPTY_RGB;
}

const VERT = `
attribute vec2 a_pos;
varying vec2 v_uv;
uniform vec2 u_translate;   // pan in screen px
uniform float u_scale;      // screen px per canvas pixel
uniform vec2 u_resolution;  // backing store size in px
uniform vec2 u_grid;        // canvas size in pixels
void main() {
  // a_pos is a unit quad, scaled to the board and then moved by the camera
  vec2 worldPx = a_pos * u_grid * u_scale + u_translate;
  vec2 clip = (worldPx / u_resolution) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  v_uv = a_pos;
}`;

const FRAG = `
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_tex;
uniform float u_scale;
uniform vec2 u_grid;
uniform float u_showGrid;
void main() {
  vec4 col = texture2D(u_tex, v_uv);
  // Thin cell borders, only when zoomed in
  if (u_showGrid > 0.5) {
    vec2 cell = v_uv * u_grid;
    vec2 df = fwidth(cell);
    vec2 g = fract(cell);
    float lineX = step(g.x, df.x * 0.7);
    float lineY = step(g.y, df.y * 0.7);
    float gridLine = clamp(lineX + lineY, 0.0, 1.0);
    col.rgb = mix(col.rgb, vec3(1.0), gridLine * 0.06);
  }
  gl_FragColor = col;
}`;

export interface Camera {
  x: number; // pan in screen px
  y: number;
  scale: number; // screen px per canvas pixel
}

export class PixelRenderer {
  private gl: WebGLRenderingContext;
  private program: WebGLProgram;
  private texture: WebGLTexture;
  private buffer: WebGLBuffer;
  private rgba: Uint8Array; // CANVAS_WIDTH*CANVAS_HEIGHT*4
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private dpr = 1;
  cam: Camera = { x: 0, y: 0, scale: 4 };
  private dirty = true;
  private preview?: OffscreenCanvas;
  private hasGridExt = false;
  // Confirmed colors, used to restore a pixel when its preview is removed
  private base = new Uint8Array(CANVAS_WIDTH * CANVAS_HEIGHT).fill(255);
  // Preview pixels that are not sent yet: board index -> color
  private ghosts = new Map<number, number>();

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl', {
      antialias: false,
      preserveDrawingBuffer: false,
    });
    if (!gl) throw new Error('WebGL is not supported');
    this.gl = gl;
    this.hasGridExt = !!gl.getExtension('OES_standard_derivatives');

    this.program = this.buildProgram();
    gl.useProgram(this.program);

    // quad (0,0)-(1,1)
    this.buffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      0, 0, 1, 0, 0, 1,
      0, 1, 1, 0, 1, 1,
    ]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(this.program, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    for (const u of ['u_translate', 'u_scale', 'u_resolution', 'u_grid', 'u_tex', 'u_showGrid']) {
      this.uniforms[u] = gl.getUniformLocation(this.program, u);
    }

    // texture
    this.rgba = new Uint8Array(CANVAS_WIDTH * CANVAS_HEIGHT * 4);
    this.texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, CANVAS_WIDTH, CANVAS_HEIGHT, 0,
      gl.RGBA, gl.UNSIGNED_BYTE, this.rgba);
  }

  private buildProgram(): WebGLProgram {
    const gl = this.gl;
    const frag = this.hasGridExt ? '#extension GL_OES_standard_derivatives : enable\n' + FRAG : FRAG.replace(/fwidth\([^)]*\)/g, 'vec2(0.01)');
    const vs = this.compile(gl.VERTEX_SHADER, VERT);
    const fs = this.compile(gl.FRAGMENT_SHADER, frag);
    const p = gl.createProgram()!;
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error('Shader link failed: ' + gl.getProgramInfoLog(p));
    }
    return p;
  }

  private compile(type: number, src: string): WebGLShader {
    const gl = this.gl;
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      throw new Error('Shader compile failed: ' + gl.getShaderInfoLog(s));
    }
    return s;
  }

  // Replace the whole board
  setBoard(indices: Uint8Array) {
    for (let i = 0; i < CANVAS_WIDTH * CANVAS_HEIGHT; i++) {
      const c = indices[i] ?? EMPTY;
      this.base[i] = c;
      const [r, g, b] = colorRGB(c);
      this.rgba[i * 4] = r;
      this.rgba[i * 4 + 1] = g;
      this.rgba[i * 4 + 2] = b;
      this.rgba[i * 4 + 3] = 255;
    }
    // Draw the previews back on top
    for (const [idx, c] of this.ghosts) this.paintGhostRGBA(idx, c);
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, CANVAS_WIDTH, CANVAS_HEIGHT, 0,
      gl.RGBA, gl.UNSIGNED_BYTE, this.rgba);
    this.dirty = true;
  }

  private uploadPixel(x: number, y: number, r: number, g: number, b: number) {
    const i = (y * CANVAS_WIDTH + x) * 4;
    this.rgba[i] = r; this.rgba[i + 1] = g; this.rgba[i + 2] = b; this.rgba[i + 3] = 255;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE,
      new Uint8Array([r, g, b, 255]));
    this.dirty = true;
  }

  // Apply a confirmed pixel from the server
  setPixel(x: number, y: number, colorIndex: number) {
    if (x < 0 || x >= CANVAS_WIDTH || y < 0 || y >= CANVAS_HEIGHT) return;
    const idx = y * CANVAS_WIDTH + x;
    this.base[idx] = colorIndex;
    if (!this.ghosts.has(idx)) {
      const [r, g, b] = colorRGB(colorIndex);
      this.uploadPixel(x, y, r, g, b);
    }
  }

  // Previews use a lighter version of the color
  private paintGhostRGBA(idx: number, c: number) {
    const [r, g, b] = colorRGB(c);
    this.rgba[idx * 4] = Math.min(255, r * 0.8 + 60);
    this.rgba[idx * 4 + 1] = Math.min(255, g * 0.8 + 60);
    this.rgba[idx * 4 + 2] = Math.min(255, b * 0.8 + 60);
    this.rgba[idx * 4 + 3] = 255;
  }

  addGhost(x: number, y: number, colorIndex: number) {
    if (x < 0 || x >= CANVAS_WIDTH || y < 0 || y >= CANVAS_HEIGHT) return;
    const idx = y * CANVAS_WIDTH + x;
    this.ghosts.set(idx, colorIndex);
    const [r, g, b] = colorRGB(colorIndex);
    this.uploadPixel(x, y, Math.min(255, r * 0.8 + 60), Math.min(255, g * 0.8 + 60), Math.min(255, b * 0.8 + 60));
  }

  removeGhost(x: number, y: number) {
    if (x < 0 || x >= CANVAS_WIDTH || y < 0 || y >= CANVAS_HEIGHT) return;
    const idx = y * CANVAS_WIDTH + x;
    if (!this.ghosts.delete(idx)) return;
    const [r, g, b] = colorRGB(this.base[idx]);
    this.uploadPixel(x, y, r, g, b);
  }

  hasGhost(x: number, y: number): boolean {
    return this.ghosts.has(y * CANVAS_WIDTH + x);
  }

  // Confirmed color at a pixel, or -1 when nobody painted it
  colorAt(x: number, y: number): number {
    if (x < 0 || x >= CANVAS_WIDTH || y < 0 || y >= CANVAS_HEIGHT) return -1;
    const c = this.base[y * CANVAS_WIDTH + x];
    return c === EMPTY ? -1 : c;
  }

  // Draw a small copy of the board, used by the minimap
  drawPreview(ctx: CanvasRenderingContext2D, size: number) {
    this.preview ??= new OffscreenCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const image = new ImageData(new Uint8ClampedArray(this.rgba), CANVAS_WIDTH, CANVAS_HEIGHT);
    this.preview.getContext('2d')!.putImageData(image, 0, 0);
    ctx.drawImage(this.preview, 0, 0, size, size);
  }

  get ghostCount(): number { return this.ghosts.size; }

  ghostList(): { x: number; y: number; c: number }[] {
    const out: { x: number; y: number; c: number }[] = [];
    for (const [idx, c] of this.ghosts) {
      out.push({ x: idx % CANVAS_WIDTH, y: Math.floor(idx / CANVAS_WIDTH), c });
    }
    return out;
  }

  clearGhosts() {
    for (const [idx] of this.ghosts) {
      const [r, g, b] = colorRGB(this.base[idx]);
      this.uploadPixel(idx % CANVAS_WIDTH, Math.floor(idx / CANVAS_WIDTH), r, g, b);
    }
    this.ghosts.clear();
  }

  resize(): boolean {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = this.canvas.clientWidth;
    const cssH = this.canvas.clientHeight;
    if (cssW === 0 || cssH === 0) return false; // layout is not ready yet
    const w = Math.round(cssW * this.dpr);
    const h = Math.round(cssH * this.dpr);
    if (this.canvas.width === w && this.canvas.height === h) return true;
    this.canvas.width = w;
    this.canvas.height = h;
    this.gl.viewport(0, 0, w, h);
    this.dirty = true;
    return true;
  }

  // Fit the board on screen
  center() {
    const cssW = this.canvas.clientWidth;
    const cssH = this.canvas.clientHeight;
    const scale = Math.max(1, Math.floor(Math.min(cssW, cssH) / CANVAS_WIDTH * 0.85));
    this.cam.scale = scale;
    this.cam.x = (cssW - CANVAS_WIDTH * scale) / 2;
    this.cam.y = (cssH - CANVAS_HEIGHT * scale) / 2;
    this.dirty = true;
  }

  screenToPixel(sx: number, sy: number): { x: number; y: number } {
    const px = (sx - this.cam.x) / this.cam.scale;
    const py = (sy - this.cam.y) / this.cam.scale;
    return { x: Math.floor(px), y: Math.floor(py) };
  }

  // Zoom while keeping the point under the cursor in place
  zoomAt(sx: number, sy: number, factor: number) {
    const newScale = Math.min(64, Math.max(0.5, this.cam.scale * factor));
    const wx = (sx - this.cam.x) / this.cam.scale;
    const wy = (sy - this.cam.y) / this.cam.scale;
    this.cam.scale = newScale;
    this.cam.x = sx - wx * newScale;
    this.cam.y = sy - wy * newScale;
    this.dirty = true;
  }

  pan(dx: number, dy: number) {
    this.cam.x += dx;
    this.cam.y += dy;
    this.dirty = true;
  }

  get canPlace(): boolean {
    return this.cam.scale >= 6;
  }

  centerPixel(): { x: number; y: number } {
    return this.screenToPixel(this.canvas.clientWidth / 2, this.canvas.clientHeight / 2);
  }

  get scale(): number { return this.cam.scale; }

  get domCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  zoomCenter(factor: number) {
    const r = this.canvas.getBoundingClientRect();
    this.zoomAt(r.width / 2, r.height / 2, factor);
  }

  markDirty() { this.dirty = true; }

  private centeredOnce = false;

  render() {
    const ok = this.resize();
    if (ok && !this.centeredOnce) {
      this.center();
      this.centeredOnce = true;
    }
    if (!this.dirty) return;
    this.dirty = false;
    const gl = this.gl;
    // Slightly darker than the board so its edge stays visible
    gl.clearColor(0.039, 0.043, 0.051, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    const loc = gl.getAttribLocation(this.program, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.uniform1i(this.uniforms.u_tex, 0);
    gl.uniform2f(this.uniforms.u_translate, this.cam.x * this.dpr, this.cam.y * this.dpr);
    gl.uniform1f(this.uniforms.u_scale, this.cam.scale * this.dpr);
    gl.uniform2f(this.uniforms.u_resolution, this.canvas.width, this.canvas.height);
    gl.uniform2f(this.uniforms.u_grid, CANVAS_WIDTH, CANVAS_HEIGHT);
    gl.uniform1f(this.uniforms.u_showGrid, this.cam.scale >= 8 && this.hasGridExt ? 1 : 0);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
}
