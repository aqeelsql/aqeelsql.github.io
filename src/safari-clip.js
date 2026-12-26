/* Safari, and every browser on an iPhone or iPad, plays a transparent WebM on a solid background.
   They get hero-stacked.mp4 instead: the picture in the top half, its transparency in grey in the
   bottom half. This draws the two together on a canvas, one video frame at a time. */

/** True for Safari's engine, whichever browser it is in. */
export const needsStackedClip = 'GestureEvent' in window;

const VERTEX = `
attribute vec2 at;
varying vec2 uv;
void main() { uv = at * 0.5 + 0.5; gl_Position = vec4(at, 0.0, 1.0); }`;

const FRAGMENT = `
precision mediump float;
uniform sampler2D film;
varying vec2 uv;
void main() {
  float y = clamp(uv.y, 0.002, 0.998) * 0.5;        // stay clear of the seam between the halves
  vec3 color = texture2D(film, vec2(uv.x, y + 0.5)).rgb;
  float alpha = smoothstep(0.03, 0.97, texture2D(film, vec2(uv.x, y)).g);
  gl_FragColor = vec4(color * alpha, alpha);
}`;

/** Returns draw(), which paints the video's current frame, or null where WebGL is missing. */
export function stackedPainter(canvas, video) {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(program, 'at');
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
  for (const size of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, size, gl.LINEAR);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  return () => {
    if (video.readyState < 2) return false;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return true;
  };
}
