//! 브라우저 바인딩. 시뮬레이션은 [`sim`], 그리기는 `render`가 맡는다.

pub mod sim;

#[cfg(target_arch = "wasm32")]
mod render;

#[cfg(target_arch = "wasm32")]
mod bindings {
    use crate::render::Renderer;
    use crate::sim::{Rect, Sim};
    use wasm_bindgen::prelude::*;
    use web_sys::HtmlCanvasElement;

    fn index(i: i32) -> Option<usize> {
        usize::try_from(i).ok()
    }

    #[wasm_bindgen]
    pub struct Engine {
        sim: Sim,
        renderer: Renderer,
        canvas: HtmlCanvasElement,
        segments: Vec<f32>,
        discs: Vec<f32>,
        size: (f32, f32),
        colors: [f32; 9],
    }

    #[wasm_bindgen]
    impl Engine {
        #[wasm_bindgen(constructor)]
        pub fn new(
            canvas: HtmlCanvasElement,
            core: &[u8],
            anchors: &[f32],
            edges: &[u16],
        ) -> Result<Engine, JsError> {
            let sim = Sim::new(core, anchors, edges).map_err(|e| JsError::new(&e.to_string()))?;
            let renderer = Renderer::new(&canvas).map_err(|e| JsError::new(&e))?;
            Ok(Engine {
                sim,
                renderer,
                canvas,
                segments: Vec::new(),
                discs: Vec::new(),
                size: (1.0, 1.0),
                colors: [0.0; 9],
            })
        }

        /// WebGL 컨텍스트가 복구된 뒤 GPU 자원만 다시 만든다. 시뮬레이션 상태는 그대로다.
        pub fn restore(&mut self) -> Result<(), JsError> {
            self.renderer.mark_lost();
            self.renderer = Renderer::new(&self.canvas).map_err(|e| JsError::new(&e))?;
            Ok(())
        }

        /// ink, paper, accent 순서의 RGB (0..1) 아홉 개.
        pub fn set_colors(&mut self, rgb: &[f32]) {
            if rgb.len() == 9 {
                self.colors.copy_from_slice(rgb);
            }
        }

        #[allow(clippy::too_many_arguments)]
        pub fn layout(&mut self, w: f32, h: f32, rx: f32, ry: f32, rw: f32, rh: f32, spacing: f32) {
            let region = Rect {
                x: rx,
                y: ry,
                w: rw,
                h: rh,
            };
            self.size = (w.max(1.0), h.max(1.0));
            self.sim.layout(w, h, region, spacing);
        }

        pub fn set_label(&mut self, i: usize, half_w: f32, h: f32) {
            self.sim.set_label(i, half_w, h);
        }

        /// `dt`초를 진행하고 그린다. `false`면 다음 프레임이 필요 없다.
        pub fn frame(&mut self, dt: f32) -> bool {
            let active = self.sim.frame(dt);
            self.draw();
            active
        }

        pub fn settle(&mut self) {
            self.sim.settle();
            self.draw();
        }

        pub fn draw(&mut self) {
            self.sim.segments(&mut self.segments);
            self.sim.discs(&mut self.discs);
            self.renderer
                .draw(&self.segments, &self.discs, self.size, &self.colors);
        }

        pub fn positions(&self, out: &mut [f32]) {
            self.sim.positions(out);
        }

        pub fn hit(&self, x: f32, y: f32) -> i32 {
            self.sim
                .hit(x, y)
                .and_then(|i| i32::try_from(i).ok())
                .unwrap_or(-1)
        }

        pub fn pointer_move(&mut self, x: f32, y: f32) {
            self.sim.pointer_move(x, y);
        }

        pub fn pointer_leave(&mut self) {
            self.sim.pointer_leave();
        }

        pub fn grab(&mut self, i: i32) {
            if let Some(i) = index(i) {
                self.sim.grab(i);
            }
        }

        pub fn release(&mut self) {
            self.sim.release();
        }

        pub fn set_focus(&mut self, i: i32) {
            self.sim.set_focus(index(i));
        }

        pub fn run(&mut self, path: &[u16]) -> bool {
            self.sim.run(path)
        }

        pub fn reached(&self) -> usize {
            self.sim.reached()
        }

        pub fn filing_count(&self) -> usize {
            self.sim.filing_count()
        }
    }
}

#[cfg(all(target_arch = "wasm32", feature = "bench"))]
mod bench {
    use crate::sim::{Rect, Sim};
    use wasm_bindgen::prelude::*;

    #[wasm_bindgen]
    pub struct BenchSim(Sim);

    #[wasm_bindgen]
    impl BenchSim {
        #[wasm_bindgen(constructor)]
        pub fn new(core: &[u8], anchors: &[f32], edges: &[u16]) -> Result<BenchSim, JsError> {
            Sim::new(core, anchors, edges)
                .map(BenchSim)
                .map_err(|e| JsError::new(&e.to_string()))
        }

        pub fn layout(&mut self, w: f32, h: f32, spacing: f32) {
            let region = Rect {
                x: 0.0,
                y: 0.0,
                w,
                h,
            };
            self.0.layout(w, h, region, spacing);
        }

        pub fn run(&mut self, path: &[u16]) -> bool {
            self.0.run(path)
        }

        pub fn step(&mut self) {
            self.0.step();
        }

        pub fn filing_count(&self) -> usize {
            self.0.filing_count()
        }
    }
}
