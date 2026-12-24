//! WebGL2 렌더러. 인스턴싱으로 드로우콜 두 번(선분, 원)에 끝낸다.

use crate::sim::{DISC_FLOATS, SEGMENT_FLOATS};
use wasm_bindgen::{JsCast, JsValue};
use web_sys::{
    HtmlCanvasElement, WebGl2RenderingContext as Gl, WebGlBuffer, WebGlProgram,
    WebGlUniformLocation, WebGlVertexArrayObject,
};

const SEGMENT_VS: &str = r"#version 300 es
layout(location=0) in vec4 a_ends;
layout(location=1) in vec3 a_look;
uniform vec2 u_size;
uniform float u_px;
out vec2 v_uv;
out vec2 v_half;
out vec2 v_look;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec2 d = a_ends.zw - a_ends.xy;
  float len = max(length(d), 1e-4);
  vec2 t = d / len;
  vec2 n = vec2(-t.y, t.x);
  float pad = u_px;
  v_half = vec2(len * 0.5, a_look.x * 0.5);
  v_uv = (c * 2.0 - 1.0) * (v_half + pad);
  vec2 p = (a_ends.xy + a_ends.zw) * 0.5 + t * v_uv.x + n * v_uv.y;
  v_look = a_look.yz;
  gl_Position = vec4(p / u_size * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
}";

const SEGMENT_FS: &str = r"#version 300 es
precision highp float;
in vec2 v_uv;
in vec2 v_half;
in vec2 v_look;
uniform vec3 u_ink;
uniform vec3 u_accent;
uniform float u_px;
out vec4 o;
void main() {
  vec2 q = smoothstep(vec2(u_px), vec2(-u_px), abs(v_uv) - v_half);
  float a = q.x * q.y * v_look.x;
  o = vec4(mix(u_ink, u_accent, v_look.y) * a, a);
}";

const DISC_VS: &str = r"#version 300 es
layout(location=0) in vec4 a_disc;
layout(location=1) in vec2 a_look;
uniform vec2 u_size;
out vec2 v_p;
flat out vec4 v_disc;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  float reach = a_disc.z * 3.2 + 2.0;
  v_p = c * reach;
  v_disc = vec4(a_disc.z, a_disc.w, a_look);
  vec2 p = a_disc.xy + v_p;
  gl_Position = vec4(p / u_size * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
}";

const DISC_FS: &str = r"#version 300 es
precision highp float;
in vec2 v_p;
flat in vec4 v_disc;
uniform vec3 u_ink;
uniform vec3 u_paper;
uniform vec3 u_accent;
uniform float u_px;
out vec4 o;
vec4 over(vec4 top, vec4 under) { return top + under * (1.0 - top.a); }
void main() {
  float r = v_disc.x, style = v_disc.y, heat = v_disc.z, on = v_disc.w;
  float d = length(v_p);
  float body = smoothstep(u_px, -u_px, d - r);
  vec3 hot = mix(u_ink, u_accent, heat);
  vec4 c = vec4(0.0);
  float glow = heat * exp(-max(d - r, 0.0) / (r * 0.75)) * 0.32 * smoothstep(3.2, 2.0, d / r);
  c = vec4(u_accent * glow, glow);
  if (style > 1.5) {
    c = over(vec4(u_accent * body, body), c);
  } else {
    float w = style < 0.5 ? 2.0 : 1.6;
    float ring = smoothstep(u_px, -u_px, abs(d - r + w * 0.5) - w * 0.5);
    float fill = style < 0.5 ? r * 0.46 : r * 0.30 * heat;
    float dotc = smoothstep(u_px, -u_px, d - fill) * step(0.5, fill);
    c = over(vec4(u_paper * body, body), c);
    c = over(vec4(hot * ring, ring), c);
    c = over(vec4(hot * dotc, dotc), c);
  }
  float halo = on * smoothstep(u_px, -u_px, abs(d - r - 5.0) - 0.75);
  c = over(vec4(u_accent * halo, halo), c);
  o = c;
}";

struct Pass {
    program: WebGlProgram,
    vao: WebGlVertexArrayObject,
    buffer: WebGlBuffer,
    size: Option<WebGlUniformLocation>,
    px: Option<WebGlUniformLocation>,
    ink: Option<WebGlUniformLocation>,
    paper: Option<WebGlUniformLocation>,
    accent: Option<WebGlUniformLocation>,
    floats: usize,
}

pub struct Renderer {
    gl: Gl,
    canvas: HtmlCanvasElement,
    segments: Pass,
    discs: Pass,
    /// 컨텍스트가 사라지면서 GPU 자원도 이미 없어졌는지
    lost: bool,
}

fn shader(gl: &Gl, kind: u32, source: &str) -> Result<web_sys::WebGlShader, String> {
    let s = gl.create_shader(kind).ok_or("cannot create shader")?;
    gl.shader_source(&s, source);
    gl.compile_shader(&s);
    if gl.get_shader_parameter(&s, Gl::COMPILE_STATUS).is_truthy() {
        Ok(s)
    } else {
        Err(gl
            .get_shader_info_log(&s)
            .unwrap_or_else(|| "shader compile failed".into()))
    }
}

impl Pass {
    /// 속성 두 개짜리 인스턴스 버퍼. 앞의 네 칸이 0번, 나머지가 1번 속성이다.
    fn new(gl: &Gl, vs: &str, fs: &str, floats: usize) -> Result<Self, String> {
        let program = gl.create_program().ok_or("cannot create program")?;
        let (vs, fs) = (
            shader(gl, Gl::VERTEX_SHADER, vs)?,
            shader(gl, Gl::FRAGMENT_SHADER, fs)?,
        );
        gl.attach_shader(&program, &vs);
        gl.attach_shader(&program, &fs);
        gl.link_program(&program);
        gl.delete_shader(Some(&vs));
        gl.delete_shader(Some(&fs));
        if !gl
            .get_program_parameter(&program, Gl::LINK_STATUS)
            .is_truthy()
        {
            return Err(gl
                .get_program_info_log(&program)
                .unwrap_or_else(|| "program link failed".into()));
        }
        let vao = gl.create_vertex_array().ok_or("cannot create vao")?;
        let buffer = gl.create_buffer().ok_or("cannot create buffer")?;
        gl.bind_vertex_array(Some(&vao));
        gl.bind_buffer(Gl::ARRAY_BUFFER, Some(&buffer));
        let stride = (floats * 4) as i32;
        for (loc, n, offset) in [(0, 4, 0), (1, floats as i32 - 4, 16)] {
            gl.enable_vertex_attrib_array(loc);
            gl.vertex_attrib_pointer_with_i32(loc, n, Gl::FLOAT, false, stride, offset);
            gl.vertex_attrib_divisor(loc, 1);
        }
        gl.bind_vertex_array(None);
        let u = |name: &str| gl.get_uniform_location(&program, name);
        Ok(Self {
            size: u("u_size"),
            px: u("u_px"),
            ink: u("u_ink"),
            paper: u("u_paper"),
            accent: u("u_accent"),
            program,
            vao,
            buffer,
            floats,
        })
    }

    fn draw(&self, gl: &Gl, data: &[f32], size: (f32, f32), px: f32, colors: &[f32; 9]) {
        if data.is_empty() {
            return;
        }
        gl.use_program(Some(&self.program));
        gl.uniform2f(self.size.as_ref(), size.0, size.1);
        gl.uniform1f(self.px.as_ref(), px);
        gl.uniform3f(self.ink.as_ref(), colors[0], colors[1], colors[2]);
        gl.uniform3f(self.paper.as_ref(), colors[3], colors[4], colors[5]);
        gl.uniform3f(self.accent.as_ref(), colors[6], colors[7], colors[8]);
        gl.bind_vertex_array(Some(&self.vao));
        gl.bind_buffer(Gl::ARRAY_BUFFER, Some(&self.buffer));
        // SAFETY: view는 wasm 메모리를 복사 없이 가리킨다. 다음 줄에서 GL이 바로 복사해 가고,
        // 그 사이에 Rust 할당이 없으므로 메모리가 커지거나 옮겨져 view가 무효가 될 일이 없다.
        let view = unsafe { js_sys::Float32Array::view(data) };
        gl.buffer_data_with_array_buffer_view(Gl::ARRAY_BUFFER, &view, Gl::STREAM_DRAW);
        let count = (data.len() / self.floats) as i32;
        gl.draw_arrays_instanced(Gl::TRIANGLE_STRIP, 0, 4, count);
        gl.bind_vertex_array(None);
    }

    fn free(&self, gl: &Gl) {
        gl.delete_program(Some(&self.program));
        gl.delete_vertex_array(Some(&self.vao));
        gl.delete_buffer(Some(&self.buffer));
    }
}

impl Renderer {
    pub fn new(canvas: &HtmlCanvasElement) -> Result<Self, String> {
        let options = js_sys::Object::new();
        for (key, value) in [
            ("alpha", JsValue::TRUE),
            ("antialias", JsValue::FALSE),
            ("depth", JsValue::FALSE),
            ("premultipliedAlpha", JsValue::TRUE),
            ("powerPreference", JsValue::from_str("low-power")),
        ] {
            js_sys::Reflect::set(&options, &key.into(), &value)
                .map_err(|_| "cannot set context options")?;
        }
        let gl = canvas
            .get_context_with_context_options("webgl2", &options)
            .ok()
            .flatten()
            .and_then(|c| c.dyn_into::<Gl>().ok())
            .ok_or("WebGL2 is not available")?;
        let segments = Pass::new(&gl, SEGMENT_VS, SEGMENT_FS, SEGMENT_FLOATS)?;
        let discs = Pass::new(&gl, DISC_VS, DISC_FS, DISC_FLOATS)?;
        gl.enable(Gl::BLEND);
        gl.blend_func(Gl::ONE, Gl::ONE_MINUS_SRC_ALPHA);
        gl.clear_color(0.0, 0.0, 0.0, 0.0);
        Ok(Self {
            gl,
            canvas: canvas.clone(),
            segments,
            discs,
            lost: false,
        })
    }

    pub fn mark_lost(&mut self) {
        self.lost = true;
    }

    pub fn draw(&self, segments: &[f32], discs: &[f32], size: (f32, f32), colors: &[f32; 9]) {
        let gl = &self.gl;
        let (w, h) = (self.canvas.width(), self.canvas.height());
        gl.viewport(0, 0, w as i32, h as i32);
        gl.clear(Gl::COLOR_BUFFER_BIT);
        // 물리 픽셀의 절반. 셰이더의 안티에일리어싱 폭으로 쓴다.
        let px = 0.5 * size.0 / w.max(1) as f32;
        self.segments.draw(gl, segments, size, px, colors);
        self.discs.draw(gl, discs, size, px, colors);
    }
}

impl Drop for Renderer {
    fn drop(&mut self) {
        if self.lost {
            return;
        }
        self.segments.free(&self.gl);
        self.discs.free(&self.gl);
    }
}
