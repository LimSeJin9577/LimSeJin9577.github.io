//! 브라우저 바인딩. 시뮬레이션은 [`sim`], 그리기는 `render`가 맡는다.

pub mod sim;

#[cfg(target_arch = "wasm32")]
mod render;

#[cfg(target_arch = "wasm32")]
mod bindings {
    use crate::render::Renderer;
    use crate::sim::Room;
    use wasm_bindgen::prelude::*;
    use web_sys::HtmlCanvasElement;

    #[wasm_bindgen]
    pub struct Engine {
        room: Room,
        renderer: Renderer,
        canvas: HtmlCanvasElement,
        motes: Vec<f32>,
        size: (f32, f32),
        colors: [f32; 21],
        /// 사진 위에 얹을 때는 창과 커튼을 빼고 빛 먼지만 그린다.
        motes_only: bool,
    }

    #[wasm_bindgen]
    impl Engine {
        #[wasm_bindgen(constructor)]
        pub fn new(canvas: HtmlCanvasElement, motes_only: bool) -> Result<Engine, JsError> {
            let renderer = Renderer::new(&canvas).map_err(|e| JsError::new(&e))?;
            Ok(Engine {
                room: Room::new(),
                renderer,
                canvas,
                motes: Vec::new(),
                size: (1.0, 1.0),
                colors: [0.0; 21],
                motes_only,
            })
        }

        /// WebGL 컨텍스트가 복구된 뒤 GPU 자원만 다시 만든다. 시뮬레이션 상태는 그대로다.
        pub fn restore(&mut self) -> Result<(), JsError> {
            self.renderer.mark_lost();
            self.renderer = Renderer::new(&self.canvas).map_err(|e| JsError::new(&e))?;
            Ok(())
        }

        /// 하늘 위, 하늘 아래, 나뭇잎, 창틀, 천의 밝은 쪽, 천의 그늘, 먼지 순서의 RGB (0..1).
        pub fn set_colors(&mut self, rgb: &[f32]) {
            if rgb.len() == self.colors.len() {
                self.colors.copy_from_slice(rgb);
            }
        }

        pub fn layout(&mut self, w: f32, h: f32) {
            self.size = (w.max(1.0), h.max(1.0));
        }

        /// `dt`초를 진행하고 그린다. `false`면 다음 프레임이 필요 없다.
        pub fn frame(&mut self, dt: f32) -> bool {
            let active = self.room.frame(dt);
            self.draw();
            active
        }

        pub fn draw(&mut self) {
            self.room.motes(&mut self.motes);
            let cloth = (!self.motes_only).then(|| self.room.cloth());
            self.renderer
                .draw(cloth, &self.motes, self.size, &self.colors);
        }

        pub fn breeze(&mut self, strength: f32) {
            self.room.breeze(strength);
        }

        pub fn hush(&mut self) {
            self.room.hush();
        }

        pub fn brush(&mut self, u: f32, w: f32, du: f32, dw: f32) {
            self.room.brush(u, w, du, dw);
        }
    }
}

#[cfg(all(target_arch = "wasm32", feature = "bench"))]
mod bench {
    use crate::sim::Room;
    use wasm_bindgen::prelude::*;

    #[wasm_bindgen]
    #[derive(Default)]
    pub struct BenchRoom(Room);

    #[wasm_bindgen]
    impl BenchRoom {
        #[wasm_bindgen(constructor)]
        pub fn new() -> BenchRoom {
            BenchRoom::default()
        }

        pub fn breeze(&mut self, strength: f32) {
            self.0.breeze(strength);
        }

        pub fn step(&mut self) {
            self.0.step();
        }
    }
}
