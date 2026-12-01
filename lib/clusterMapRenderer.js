import { perspective, lookAt, multiply, transformPoint, orbitEye } from './mat4';
// WebGL2 renderer for the cluster map scene built by lib/clusterMap.js. Browser only; it
// knows nothing about React or MongoDB. It draws on demand: a frame loop runs only while
// the view auto-rotates, every other change draws a single frame.

const FOV = Math.PI / 4;
// `zoom` scales the distance at which the whole scene just fits the canvas.
const DEFAULT_VIEW = {yaw: 0.6, pitch: 0.35, zoom: 1};
const ZOOM_RANGE = [0.25, 4];
const PITCH_LIMIT = Math.PI / 2 - 0.05;
const AUTO_ROTATE_SPEED = 0.15; // radians per second
const MAX_PIXEL_RATIO = 2;
const MIN_PICK_RADIUS = 6; // CSS pixels
const SPHERE_ROWS = 18, SPHERE_COLUMNS = 32;
const POINT_FLOATS = 9; // position(3) color(3) size shape index
const LINE_FLOATS = 7; // position(3) color(4)

const POINT_VERTEX = `#version 300 es
in vec3 aPosition;
in vec3 aColor;
in float aSize;
in float aShape;
in float aIndex;
uniform mat4 uViewProjection;
uniform float uPixelsPerUnit;
uniform float uMaxPointSize;
uniform float uHover;
out vec3 vColor;
flat out float vShape;
void main() {
    vec4 clip = uViewProjection * vec4(aPosition, 1.0);
    gl_Position = clip;
    float grow = abs(aIndex - uHover) < 0.5 ? 1.5 : 1.0;
    gl_PointSize = clamp(2.0 * aSize * grow * uPixelsPerUnit / clip.w, 3.0, uMaxPointSize);
    vColor = aColor;
    vShape = aShape;
}`;

// Shapes: 0 hit (shaded disc), 1 centroid (ring around a white center),
// 2 result (square), 3 hit that is also a result (disc inside a ring).
const POINT_FRAGMENT = `#version 300 es
precision highp float;
in vec3 vColor;
flat in float vShape;
out vec4 outColor;
float inside(float d, float edge, float aa) { return 1.0 - smoothstep(edge - aa, edge, d); }
void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r = length(p);
    float aa = max(fwidth(r), 0.02);
    vec3 outline = vColor * 0.55;
    vec3 color = vColor;
    float alpha;
    if (vShape < 0.5) {
        alpha = inside(r, 1.0, aa);
        color = mix(vColor * (0.82 + 0.18 * sqrt(max(0.0, 1.0 - r * r))), outline, 1.0 - inside(r, 0.78, aa));
    } else if (vShape < 1.5) {
        alpha = inside(r, 1.0, aa);
        color = mix(vec3(1.0), vColor, 1.0 - inside(r, 0.42, aa));
        color = mix(color, outline, 1.0 - inside(r, 0.84, aa));
    } else if (vShape < 2.5) {
        float m = max(abs(p.x), abs(p.y));
        float maa = max(fwidth(m), 0.02);
        alpha = inside(m, 0.82, maa);
        color = mix(vColor, outline, 1.0 - inside(m, 0.62, maa));
    } else {
        alpha = inside(r, 1.0, aa) - inside(r, 0.8, aa) + inside(r, 0.6, aa);
        color = mix(vColor, outline, 1.0 - inside(r, 0.8, aa));
    }
    if (alpha < 0.02) discard;
    outColor = vec4(color, alpha);
}`;

// A unit sphere stretched onto an ellipsoid's semi-axes (the columns of uAxes); uNormals
// is the inverse transpose of uAxes.
const ELLIPSOID_VERTEX = `#version 300 es
in vec3 aPosition;
uniform mat4 uViewProjection;
uniform vec3 uCenter;
uniform mat3 uAxes;
uniform mat3 uNormals;
out vec3 vNormal;
out vec3 vWorld;
void main() {
    vWorld = uCenter + uAxes * aPosition;
    vNormal = uNormals * aPosition;
    gl_Position = uViewProjection * vec4(vWorld, 1.0);
}`;

// Translucent bubble: nearly clear where it faces the camera, brighter towards its rim.
const ELLIPSOID_FRAGMENT = `#version 300 es
precision highp float;
in vec3 vNormal;
in vec3 vWorld;
uniform vec3 uEye;
uniform vec3 uColor;
uniform float uAlpha;
out vec4 outColor;
void main() {
    float facing = abs(dot(normalize(vNormal), normalize(uEye - vWorld)));
    float rim = pow(1.0 - facing, 2.0);
    outColor = vec4(mix(uColor, vec3(1.0), 0.25 * (1.0 - rim)), min(uAlpha * (0.4 + 1.6 * rim), 0.6));
}`;

const LINE_VERTEX = `#version 300 es
in vec3 aPosition;
in vec4 aColor;
uniform mat4 uViewProjection;
out vec4 vColor;
void main() {
    vColor = aColor;
    gl_Position = uViewProjection * vec4(aPosition, 1.0);
}`;

const LINE_FRAGMENT = `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 outColor;
void main() { outColor = vColor; }`;

function compile(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(shader);
        gl.deleteShader(shader);
        throw new Error(`Cluster map shader failed to compile: ${log}`);
    }
    return shader;
}

function program(gl, vertexSource, fragmentSource) {
    const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
    const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
    const result = gl.createProgram();
    gl.attachShader(result, vertex);
    gl.attachShader(result, fragment);
    gl.linkProgram(result);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(result, gl.LINK_STATUS)) {
        throw new Error(`Cluster map shader failed to link: ${gl.getProgramInfoLog(result)}`);
    }
    const uniforms = {};
    for (let i = 0; i < gl.getProgramParameter(result, gl.ACTIVE_UNIFORMS); i += 1) {
        const name = gl.getActiveUniform(result, i).name;
        uniforms[name] = gl.getUniformLocation(result, name);
    }
    return {program: result, uniforms};
}

// Binds interleaved float attributes ([name, size] in order) of the bound buffer to `prog`.
function attributes(gl, prog, layout) {
    const stride = layout.reduce((acc, [, size]) => acc + size, 0) * 4;
    let offset = 0;
    layout.forEach(([name, size]) => {
        const location = gl.getAttribLocation(prog, name);
        if (location >= 0) {
            gl.enableVertexAttribArray(location);
            gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset);
        }
        offset += size * 4;
    });
}

function sphereMesh() {
    const positions = [];
    for (let row = 0; row <= SPHERE_ROWS; row += 1) {
        const theta = (row / SPHERE_ROWS) * Math.PI;
        for (let column = 0; column <= SPHERE_COLUMNS; column += 1) {
            const phi = (column / SPHERE_COLUMNS) * 2 * Math.PI;
            positions.push(Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi));
        }
    }
    const indices = [];
    for (let row = 0; row < SPHERE_ROWS; row += 1) {
        for (let column = 0; column < SPHERE_COLUMNS; column += 1) {
            const a = row * (SPHERE_COLUMNS + 1) + column, b = a + SPHERE_COLUMNS + 1;
            indices.push(a, b, a + 1, b, b + 1, a + 1);
        }
    }
    return {positions: new Float32Array(positions), indices: new Uint16Array(indices)};
}

const length3 = v => Math.hypot(v[0], v[1], v[2]);

// Radius around the origin that holds every point and ellipsoid of the scene.
function sceneExtent(scene) {
    const points = scene.points.map(p => length3(p.position) + p.size);
    const ellipsoids = scene.ellipsoids.map(e => length3(e.center) + Math.max(...e.axes.map(length3)));
    return Math.max(0.1, ...points, ...ellipsoids);
}

// Column-major mat3 uniforms for an ellipsoid. A left-handed set of axes is flipped to
// right-handed (same surface) so face culling still tells its far side from its near side.
function ellipsoidUniforms({center, axes, color, alpha}) {
    const [a, b, c] = axes;
    const cross = [b[1] * c[2] - b[2] * c[1], b[2] * c[0] - b[0] * c[2], b[0] * c[1] - b[1] * c[0]];
    const determinant = a[0] * cross[0] + a[1] * cross[1] + a[2] * cross[2];
    const columns = determinant < 0 ? [a, b, c.map(x => -x)] : [a, b, c];
    const [x, y, z] = columns;
    const volume = Math.abs(determinant) || 1e-12;
    // Inverse transpose: its columns are the cross products of the other two axes over the determinant.
    const normals = [
        [y[1] * z[2] - y[2] * z[1], y[2] * z[0] - y[0] * z[2], y[0] * z[1] - y[1] * z[0]],
        [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]],
        [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]]
    ].map(column => column.map(v => v / volume));
    return {center, color, alpha, axes: new Float32Array(columns.flat()), normals: new Float32Array(normals.flat())};
}

class ClusterMapRenderer {
    // Throws when the browser has no WebGL2.
    constructor(canvas, {autoRotate = true} = {}) {
        this.canvas = canvas;
        this.gl = canvas.getContext('webgl2', {antialias: true, alpha: false});
        if (!this.gl) {
            throw new Error('WebGL2 is not available');
        }
        this.view = {...DEFAULT_VIEW};
        this.autoRotate = autoRotate;
        this.scene = null;
        this.ellipsoidUniforms = [];
        this.extent = 1;
        this.hover = -1;
        this.size = {width: canvas.clientWidth || 1, height: canvas.clientHeight || 1, ratio: 1};
        this.frame = null;
        this.lastTime = null;
        this.lost = false;
        this.onContextLost = (event) => {
            event.preventDefault();
            this.lost = true;
            this.cancelFrame();
        };
        this.onContextRestored = () => {
            this.lost = false;
            this.init();
            if (this.scene) this.upload(this.scene);
            this.requestRender();
        };
        canvas.addEventListener('webglcontextlost', this.onContextLost);
        canvas.addEventListener('webglcontextrestored', this.onContextRestored);
        this.init();
    }

    init() {
        const gl = this.gl;
        this.points = program(gl, POINT_VERTEX, POINT_FRAGMENT);
        this.ellipsoids = program(gl, ELLIPSOID_VERTEX, ELLIPSOID_FRAGMENT);
        this.lines = program(gl, LINE_VERTEX, LINE_FRAGMENT);
        this.maxPointSize = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1];

        this.pointBuffer = gl.createBuffer();
        this.pointVao = gl.createVertexArray();
        gl.bindVertexArray(this.pointVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.pointBuffer);
        attributes(gl, this.points.program, [['aPosition', 3], ['aColor', 3], ['aSize', 1], ['aShape', 1], ['aIndex', 1]]);

        this.lineBuffer = gl.createBuffer();
        this.lineVao = gl.createVertexArray();
        gl.bindVertexArray(this.lineVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuffer);
        attributes(gl, this.lines.program, [['aPosition', 3], ['aColor', 4]]);

        const mesh = sphereMesh();
        this.sphereIndexCount = mesh.indices.length;
        this.sphereBuffer = gl.createBuffer();
        this.sphereIndexBuffer = gl.createBuffer();
        this.sphereVao = gl.createVertexArray();
        gl.bindVertexArray(this.sphereVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.sphereBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, mesh.positions, gl.STATIC_DRAW);
        attributes(gl, this.ellipsoids.program, [['aPosition', 3]]);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.sphereIndexBuffer);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
        gl.bindVertexArray(null);

        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LEQUAL);
        this.applySize();
    }

    upload(scene) {
        const gl = this.gl;
        const points = new Float32Array(scene.points.length * POINT_FLOATS);
        scene.points.forEach((p, i) => points.set([...p.position, ...p.color, p.size, p.shape, i], i * POINT_FLOATS));
        gl.bindBuffer(gl.ARRAY_BUFFER, this.pointBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);

        const lines = new Float32Array(scene.links.length * 2 * LINE_FLOATS);
        scene.links.forEach((link, i) => {
            lines.set([...link.from, ...link.color, link.alpha], i * 2 * LINE_FLOATS);
            lines.set([...link.to, ...link.color, link.alpha], (i * 2 + 1) * LINE_FLOATS);
        });
        gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, lines, gl.STATIC_DRAW);
    }

    setScene(scene) {
        this.scene = scene;
        this.ellipsoidUniforms = scene.ellipsoids.map(ellipsoidUniforms);
        this.extent = sceneExtent(scene);
        this.hover = -1;
        if (!this.lost) this.upload(scene);
        this.requestRender();
    }

    // Size of the canvas in CSS pixels.
    resize(width, height) {
        this.size = {width: Math.max(width, 1), height: Math.max(height, 1), ratio: Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO)};
        if (!this.lost) this.applySize();
        this.requestRender();
    }

    applySize() {
        const {width, height, ratio} = this.size;
        this.canvas.width = Math.round(width * ratio);
        this.canvas.height = Math.round(height * ratio);
        this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }

    rotate(deltaYaw, deltaPitch) {
        this.view.yaw += deltaYaw;
        this.view.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.view.pitch + deltaPitch));
        this.requestRender();
    }

    zoom(factor) {
        this.view.zoom = Math.max(ZOOM_RANGE[0], Math.min(ZOOM_RANGE[1], this.view.zoom * factor));
        this.requestRender();
    }

    resetView() {
        this.view = {...DEFAULT_VIEW};
        this.requestRender();
    }

    setAutoRotate(on) {
        this.autoRotate = on;
        this.lastTime = null;
        this.requestRender();
    }

    setHover(index) {
        if (index !== this.hover) {
            this.hover = index;
            this.requestRender();
        }
    }

    // Distance at which a sphere of the scene's extent just fits the narrower field of view.
    fitDistance() {
        const halfAngle = Math.min(FOV / 2, Math.atan(Math.tan(FOV / 2) * this.size.width / this.size.height));
        return this.extent / Math.sin(halfAngle);
    }

    eye() {
        return orbitEye([0, 0, 0], this.fitDistance() * this.view.zoom, this.view.yaw, this.view.pitch);
    }

    viewProjection() {
        const aspect = this.size.width / this.size.height;
        return multiply(perspective(FOV, aspect, 0.05, 50), lookAt(this.eye(), [0, 0, 0], [0, 1, 0]));
    }

    // Index of the scene point under (x, y) in CSS pixels from the canvas corner, or -1.
    pick(x, y) {
        if (!this.scene) return -1;
        const matrix = this.viewProjection();
        const pixelsPerUnit = this.size.height / Math.tan(FOV / 2) / 2;
        let best = -1, bestDepth = Infinity;
        this.scene.points.forEach((point, i) => {
            const [cx, cy, cz, w] = transformPoint(matrix, point.position);
            if (w <= 0) return;
            const sx = (cx / w + 1) / 2 * this.size.width;
            const sy = (1 - cy / w) / 2 * this.size.height;
            const radius = Math.max(point.size * pixelsPerUnit / w, MIN_PICK_RADIUS);
            if (Math.hypot(sx - x, sy - y) <= radius && cz / w < bestDepth) {
                best = i;
                bestDepth = cz / w;
            }
        });
        return best;
    }

    requestRender() {
        if (this.frame === null && !this.lost) {
            this.frame = requestAnimationFrame(time => {
                this.frame = null;
                if (this.autoRotate) {
                    if (this.lastTime !== null) this.view.yaw += AUTO_ROTATE_SPEED * (time - this.lastTime) / 1000;
                    this.lastTime = time;
                }
                this.draw();
                if (this.autoRotate) this.requestRender();
            });
        }
    }

    cancelFrame() {
        if (this.frame !== null) {
            cancelAnimationFrame(this.frame);
            this.frame = null;
        }
    }

    draw() {
        const gl = this.gl;
        if (this.lost || gl.isContextLost()) return;
        gl.clearColor(1, 1, 1, 1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        if (!this.scene) return;
        const matrix = this.viewProjection();
        const eye = this.eye();

        gl.depthMask(true);
        gl.useProgram(this.points.program);
        gl.uniformMatrix4fv(this.points.uniforms.uViewProjection, false, matrix);
        gl.uniform1f(this.points.uniforms.uPixelsPerUnit, this.canvas.height / Math.tan(FOV / 2) / 2);
        gl.uniform1f(this.points.uniforms.uMaxPointSize, this.maxPointSize);
        gl.uniform1f(this.points.uniforms.uHover, this.hover);
        gl.bindVertexArray(this.pointVao);
        gl.drawArrays(gl.POINTS, 0, this.scene.points.length);

        gl.depthMask(false);
        if (this.scene.links.length > 0) {
            gl.useProgram(this.lines.program);
            gl.uniformMatrix4fv(this.lines.uniforms.uViewProjection, false, matrix);
            gl.bindVertexArray(this.lineVao);
            gl.drawArrays(gl.LINES, 0, this.scene.links.length * 2);
        }

        // Back to front, and each ellipsoid's far side before its near side.
        const distanceToEye = c => Math.hypot(c[0] - eye[0], c[1] - eye[1], c[2] - eye[2]);
        const ellipsoids = [...this.ellipsoidUniforms].sort((a, b) => distanceToEye(b.center) - distanceToEye(a.center));
        const uniforms = this.ellipsoids.uniforms;
        gl.useProgram(this.ellipsoids.program);
        gl.uniformMatrix4fv(uniforms.uViewProjection, false, matrix);
        gl.uniform3fv(uniforms.uEye, eye);
        gl.bindVertexArray(this.sphereVao);
        gl.enable(gl.CULL_FACE);
        ellipsoids.forEach(ellipsoid => {
            gl.uniform3fv(uniforms.uCenter, ellipsoid.center);
            gl.uniformMatrix3fv(uniforms.uAxes, false, ellipsoid.axes);
            gl.uniformMatrix3fv(uniforms.uNormals, false, ellipsoid.normals);
            gl.uniform3fv(uniforms.uColor, ellipsoid.color);
            gl.uniform1f(uniforms.uAlpha, ellipsoid.alpha);
            [gl.FRONT, gl.BACK].forEach(face => {
                gl.cullFace(face);
                gl.drawElements(gl.TRIANGLES, this.sphereIndexCount, gl.UNSIGNED_SHORT, 0);
            });
        });
        gl.disable(gl.CULL_FACE);
        gl.bindVertexArray(null);
        gl.depthMask(true);
    }

    // `releaseContext` frees the canvas's WebGL context right away instead of at garbage
    // collection; a released canvas can't be drawn on again.
    dispose({releaseContext = true} = {}) {
        this.cancelFrame();
        this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
        this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
        const gl = this.gl;
        if (!gl.isContextLost()) {
            [this.pointBuffer, this.lineBuffer, this.sphereBuffer, this.sphereIndexBuffer].forEach(b => gl.deleteBuffer(b));
            [this.pointVao, this.lineVao, this.sphereVao].forEach(v => gl.deleteVertexArray(v));
            [this.points, this.ellipsoids, this.lines].forEach(p => gl.deleteProgram(p.program));
            if (releaseContext) gl.getExtension('WEBGL_lose_context')?.loseContext();
        }
    }
}

export default ClusterMapRenderer;
