//! WebGL2 렌더러. 창과 커튼은 화면을 덮는 사각형 하나, 빛 먼지는 인스턴싱 한 번으로 그린다.

use crate::sim::{COLS, MOTE_FLOATS, ROWS};
use wasm_bindgen::{JsCast, JsValue};
use web_sys::{
    HtmlCanvasElement, WebGl2RenderingContext as Gl, WebGlBuffer, WebGlProgram, WebGlTexture,
    WebGlUniformLocation, WebGlVertexArrayObject,
};

const WINDOW_VS: &str = r"#version 300 es
out vec2 v_uv;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  v_uv = vec2(c.x, 1.0 - c.y);
  gl_Position = vec4(c * 2.0 - 1.0, 0.0, 1.0);
}";

const WINDOW_FS: &str = r"#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_cloth;
uniform vec3 u_color[7];
uniform vec2 u_size;
out vec4 o;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float cloth(vec2 p) {
  vec2 grid = vec2(textureSize(u_cloth, 0));
  return texture(u_cloth, (clamp(p, 0.0, 1.0) * (grid - 1.0) + 0.5) / grid).r;
}
float band(float d, float w, float soft) { return 1.0 - smoothstep(w, w + soft, abs(d)); }

void main() {
  vec2 uv = v_uv;
  float aspect = u_size.x / u_size.y;

  // 창밖: 초점이 나간 정원
  vec3 col = mix(u_color[0], u_color[1], smoothstep(0.05, 0.8, uv.y));
  vec2 g = vec2(uv.x * aspect, uv.y);
  float far = noise(g * 3.1 + 4.0) * 0.65 + noise(g * 6.3 + 9.0) * 0.35;
  float near = noise(g * 4.7 + 21.0) * 0.6 + noise(g * 9.0 + 2.0) * 0.4;
  float low = smoothstep(0.25, 1.0, uv.y);
  col = mix(col, u_color[2], 0.45 * smoothstep(0.50, 0.80, far * 0.62 + low * 0.5));
  col = mix(col, u_color[2], 0.68 * smoothstep(0.60, 0.95, near * 0.62 + low * 0.55 + abs(uv.x - 0.45) * 0.16));
  float sun = exp(-dot((uv - vec2(0.80, 0.30)) * vec2(1.0, 1.3), (uv - vec2(0.80, 0.30)) * vec2(1.0, 1.3)) * 7.0);
  col = mix(col, u_color[4], 0.55 * sun);

  // 창살
  float across = min(abs(uv.x - 0.5), abs(abs(uv.x - 0.5) - 0.315));
  float bars = max(band(across, 0.0062, 0.003), band(uv.y - 0.36, 0.0045, 0.002));
  bars = max(bars, band(uv.y - 0.69, 0.0045, 0.002));
  vec3 pane = mix(col, u_color[3], bars);
  // 천 뒤로는 창살이 번져 보인다.
  float blur = max(band(across, 0.003, 0.030), max(band(uv.y - 0.36, 0.002, 0.022), band(uv.y - 0.69, 0.002, 0.022)));

  // 커튼
  float h = cloth(uv);
  float e = 0.014;
  float slope = (cloth(uv + vec2(e, 0.0)) - cloth(uv - vec2(e, 0.0))) / (2.0 * e);
  float hang = uv.y;
  float q = uv.x - h * (0.10 + 0.05 * hang);
  // 봉 쪽은 촘촘하게 모이고 아래로 갈수록 느슨하게 퍼진다.
  float wander = 0.010 * sin(q * 21.0 + 0.6) + 0.006 * sin(q * 47.0 + 2.0) + 0.006 * hang * sin(q * 13.0 + uv.y * 2.4);
  float phase = (q + wander) * 62.0;
  float fold = 0.5 + 0.5 * cos(phase);
  float fine = 0.5 + 0.5 * cos(phase * 2.7 + 1.3 + uv.y * 1.2);
  float gather = mix(1.0, 0.72, hang);
  float relief = mix(fold, fine, 0.16 + 0.24 * (1.0 - hang));
  float lit = clamp(0.52 + (relief - 0.5) * gather + slope * 0.16, 0.0, 1.0);
  vec3 through = mix(u_color[4], col, 0.30);
  vec3 linen = mix(u_color[5], through, 0.18 + 0.82 * lit);
  linen = mix(linen, u_color[3], 0.13 * blur);
  float weave = hash(floor(uv * u_size * vec2(0.9, 1.4))) - 0.5;
  linen += weave * 0.012;
  linen = mix(linen, u_color[5], 0.45 * band(uv.y - 0.955, 0.0012, 0.0016));

  float edge = 0.71 - 0.035 * sin(uv.y * 2.7 + 0.4) + 0.045 * uv.y + h * 0.16;
  float px = 1.5 / u_size.x;
  float covers = 1.0 - smoothstep(edge - px, edge + px, uv.x);
  float hem = 0.982 + 0.006 * cos(phase) - h * 0.03;
  covers *= 1.0 - smoothstep(hem - 0.002, hem + 0.002, uv.y);
  float shadow = exp(-max(uv.x - edge, 0.0) * 26.0) * 0.20;
  pane = mix(pane, u_color[3], shadow);
  linen = mix(linen, u_color[5], 0.5 * exp(-abs(uv.x - edge) * 90.0));
  float sheer = 0.90 + 0.08 * (1.0 - lit);
  vec3 c = mix(pane, linen, covers * sheer);

  // 벽 두께가 만드는 옅은 그늘
  float reveal = smoothstep(0.0, 0.10, uv.x) * smoothstep(0.0, 0.07, 1.0 - uv.x);
  c = mix(mix(c, u_color[3], 0.20), c, reveal);
  // 넓은 그러데이션에 띠가 생기지 않게 한다.
  c += (hash(gl_FragCoord.xy) - 0.5) / 160.0;
  o = vec4(c, 1.0);
}";

const MOTE_VS: &str = r"#version 300 es
layout(location=0) in vec4 a_mote;
uniform vec2 u_size;
out vec2 v_p;
out float v_light;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  v_p = c;
  v_light = a_mote.w;
  vec2 p = a_mote.xy + c * a_mote.z * 1.8 / u_size;
  gl_Position = vec4(p * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
}";

const MOTE_FS: &str = r"#version 300 es
precision highp float;
in vec2 v_p;
in float v_light;
uniform vec3 u_color[7];
out vec4 o;
void main() {
  float a = exp(-dot(v_p, v_p) * 4.5) * smoothstep(1.0, 0.7, length(v_p)) * v_light * 0.8;
  o = vec4(u_color[6] * a, a);
}";

struct Pass {
    program: WebGlProgram,
    size: Option<WebGlUniformLocation>,
    colors: Option<WebGlUniformLocation>,
}

pub struct Renderer {
    gl: Gl,
    canvas: HtmlCanvasElement,
    window: Pass,
    motes: Pass,
    empty: WebGlVertexArrayObject,
    vao: WebGlVertexArrayObject,
    buffer: WebGlBuffer,
    cloth: WebGlTexture,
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
    fn new(gl: &Gl, vs: &str, fs: &str) -> Result<Self, String> {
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
        Ok(Self {
            size: gl.get_uniform_location(&program, "u_size"),
            colors: gl.get_uniform_location(&program, "u_color"),
            program,
        })
    }

    fn bind(&self, gl: &Gl, size: (f32, f32), colors: &[f32; 21]) {
        gl.use_program(Some(&self.program));
        gl.uniform2f(self.size.as_ref(), size.0, size.1);
        gl.uniform3fv_with_f32_array(self.colors.as_ref(), colors);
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
        let window = Pass::new(&gl, WINDOW_VS, WINDOW_FS)?;
        let motes = Pass::new(&gl, MOTE_VS, MOTE_FS)?;

        let empty = gl.create_vertex_array().ok_or("cannot create vao")?;
        let vao = gl.create_vertex_array().ok_or("cannot create vao")?;
        let buffer = gl.create_buffer().ok_or("cannot create buffer")?;
        gl.bind_vertex_array(Some(&vao));
        gl.bind_buffer(Gl::ARRAY_BUFFER, Some(&buffer));
        gl.enable_vertex_attrib_array(0);
        gl.vertex_attrib_pointer_with_i32(0, MOTE_FLOATS as i32, Gl::FLOAT, false, 0, 0);
        gl.vertex_attrib_divisor(0, 1);
        gl.bind_vertex_array(None);

        // R16F는 WebGL2 기본 기능만으로 선형 보간이 된다. R32F는 확장이 필요하다.
        let cloth = gl.create_texture().ok_or("cannot create texture")?;
        gl.bind_texture(Gl::TEXTURE_2D, Some(&cloth));
        gl.tex_storage_2d(Gl::TEXTURE_2D, 1, Gl::R16F, COLS as i32, ROWS as i32);
        for (name, value) in [
            (Gl::TEXTURE_MIN_FILTER, Gl::LINEAR),
            (Gl::TEXTURE_MAG_FILTER, Gl::LINEAR),
            (Gl::TEXTURE_WRAP_S, Gl::CLAMP_TO_EDGE),
            (Gl::TEXTURE_WRAP_T, Gl::CLAMP_TO_EDGE),
        ] {
            gl.tex_parameteri(Gl::TEXTURE_2D, name, value as i32);
        }
        gl.enable(Gl::BLEND);
        gl.blend_func(Gl::ONE, Gl::ONE_MINUS_SRC_ALPHA);
        gl.clear_color(0.0, 0.0, 0.0, 0.0);
        Ok(Self {
            gl,
            canvas: canvas.clone(),
            window,
            motes,
            empty,
            vao,
            buffer,
            cloth,
            lost: false,
        })
    }

    pub fn mark_lost(&mut self) {
        self.lost = true;
    }

    pub fn draw(&self, cloth: Option<&[f32]>, motes: &[f32], size: (f32, f32), colors: &[f32; 21]) {
        let gl = &self.gl;
        gl.viewport(
            0,
            0,
            self.canvas.width() as i32,
            self.canvas.height() as i32,
        );
        gl.clear(Gl::COLOR_BUFFER_BIT);

        if let Some(cloth) = cloth {
            self.window.bind(gl, size, colors);
            gl.bind_vertex_array(Some(&self.empty));
            gl.bind_texture(Gl::TEXTURE_2D, Some(&self.cloth));
            // SAFETY: view는 wasm 메모리를 복사 없이 가리킨다. 다음 줄에서 GL이 바로 복사해 가고,
            // 그 사이에 Rust 할당이 없으므로 메모리가 커지거나 옮겨져 view가 무효가 될 일이 없다.
            let view = unsafe { js_sys::Float32Array::view(cloth) };
            let uploaded = gl
                .tex_sub_image_2d_with_i32_and_i32_and_u32_and_type_and_opt_array_buffer_view(
                    Gl::TEXTURE_2D,
                    0,
                    0,
                    0,
                    COLS as i32,
                    ROWS as i32,
                    Gl::RED,
                    Gl::FLOAT,
                    Some(&view),
                );
            if uploaded.is_ok() {
                gl.draw_arrays(Gl::TRIANGLE_STRIP, 0, 4);
            }
        }

        if !motes.is_empty() {
            self.motes.bind(gl, size, colors);
            gl.bind_vertex_array(Some(&self.vao));
            gl.bind_buffer(Gl::ARRAY_BUFFER, Some(&self.buffer));
            // SAFETY: 위와 같다.
            let view = unsafe { js_sys::Float32Array::view(motes) };
            gl.buffer_data_with_array_buffer_view(Gl::ARRAY_BUFFER, &view, Gl::STREAM_DRAW);
            let count = (motes.len() / MOTE_FLOATS) as i32;
            gl.draw_arrays_instanced(Gl::TRIANGLE_STRIP, 0, 4, count);
        }
        gl.bind_vertex_array(None);
    }
}

impl Drop for Renderer {
    fn drop(&mut self) {
        if self.lost {
            return;
        }
        let gl = &self.gl;
        gl.delete_program(Some(&self.window.program));
        gl.delete_program(Some(&self.motes.program));
        gl.delete_vertex_array(Some(&self.empty));
        gl.delete_vertex_array(Some(&self.vao));
        gl.delete_buffer(Some(&self.buffer));
        gl.delete_texture(Some(&self.cloth));
    }
}
