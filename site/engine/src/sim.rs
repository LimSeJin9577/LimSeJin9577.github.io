//! 창가의 커튼과 빛 먼지. 플랫폼 의존성이 없어서 네이티브에서 그대로 테스트한다.
//!
//! 커튼은 높이장 하나다. 윗단은 봉에 고정되고, 나머지는 감쇠가 있는 파동 방정식을 따른다.
//! 좌표는 가로 u, 세로 w 모두 0..1 (왼쪽 위가 원점), 시간은 초.

pub const COLS: usize = 96;
pub const ROWS: usize = 40;
pub const MOTES: usize = 90;
pub const MOTE_FLOATS: usize = 4; // u, w, 크기(CSS px), 밝기

const STEP: f32 = 1.0 / 60.0;
const MAX_STEPS_PER_FRAME: u32 = 4;
const GUST_SECONDS: f32 = 11.0;
/// 이보다 작은 움직임은 눈에 보이지 않는다. 여기서 멈추고 쉰다.
const STILL: f32 = 0.0012;

#[derive(Clone, Copy, Debug)]
struct Mote {
    u: f32,
    w: f32,
    size: f32,
    /// 저마다 다르게 떠다니도록 하는 위상
    phase: f32,
    pace: f32,
}

pub struct Room {
    h: Vec<f32>,
    v: Vec<f32>,
    motes: Vec<Mote>,
    time: f32,
    /// 남은 바람 시간. 0이면 바람이 없다.
    gust: f32,
    strength: f32,
    /// 공기가 얼마나 움직이고 있는지 (0..1). 먼지는 공기가 움직일 때만 떠오른다.
    air: f32,
    accumulator: f32,
    motion: f32,
}

impl Default for Room {
    fn default() -> Self {
        Self::new()
    }
}

/// 매번 같은 그림이 나와야 테스트할 수 있어서 난수 대신 결정적 수열을 쓴다.
fn scatter(i: usize, salt: f32) -> f32 {
    ((i as f32 + 1.0) * salt).fract()
}

fn smoothstep(t: f32) -> f32 {
    let t = t.clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

impl Room {
    pub fn new() -> Self {
        let motes = (0..MOTES)
            .map(|i| Mote {
                u: scatter(i, 0.618_034),
                w: scatter(i, 0.754_878),
                size: 1.6 + 4.2 * scatter(i, 0.569_84).powi(3),
                phase: scatter(i, 0.414_214) * core::f32::consts::TAU,
                pace: 0.6 + 0.8 * scatter(i, 0.732_051),
            })
            .collect();
        Self {
            h: vec![0.0; COLS * ROWS],
            v: vec![0.0; COLS * ROWS],
            motes,
            time: 0.0,
            gust: 0.0,
            strength: 0.0,
            air: 0.0,
            accumulator: 0.0,
            motion: 0.0,
        }
    }

    /// 바람 한 번. 이미 불고 있으면 처음부터 다시 시작하지 않고 이어서 분다.
    pub fn breeze(&mut self, strength: f32) {
        if !strength.is_finite() {
            return;
        }
        self.strength = strength.clamp(0.0, 1.0);
        self.gust = if self.gust > 0.0 {
            self.gust.max(GUST_SECONDS * 0.5)
        } else {
            GUST_SECONDS
        };
        self.motion = 1.0;
    }

    /// 새 바람을 막는다. 이미 흔들리던 천은 저절로 가라앉는다.
    pub fn hush(&mut self) {
        self.gust = 0.0;
    }

    /// 손이 (u, w) 자리를 (du, dw)만큼 스치고 지나간다.
    pub fn brush(&mut self, u: f32, w: f32, du: f32, dw: f32) {
        if ![u, w, du, dw].iter().all(|x| x.is_finite()) {
            return;
        }
        let push = (du * 9.0 + dw * 2.0).clamp(-0.9, 0.9);
        if push.abs() < 1e-4 {
            return;
        }
        for (r, row) in self.v.as_chunks_mut::<COLS>().0.iter_mut().enumerate() {
            let y = r as f32 / (ROWS - 1) as f32;
            for (c, v) in row.iter_mut().enumerate() {
                let x = c as f32 / (COLS - 1) as f32;
                let d2 = (x - u).powi(2) + ((y - w) * 0.7).powi(2);
                *v += push * (-d2 / 0.012).exp() * y;
            }
        }
        self.air = (self.air + push.abs() * 0.25).min(1.0);
        self.motion = 1.0;
    }

    pub fn active(&self) -> bool {
        self.gust > 0.0 || self.motion > STILL
    }

    /// 한 프레임을 진행한다. 더 그릴 변화가 없으면 `false`를 돌려주고, 호출자는 루프를 멈춘다.
    pub fn frame(&mut self, dt: f32) -> bool {
        self.accumulator += if dt.is_finite() {
            dt.clamp(0.0, 0.1)
        } else {
            0.0
        };
        let mut steps = 0;
        while self.accumulator >= STEP && steps < MAX_STEPS_PER_FRAME {
            self.accumulator -= STEP;
            self.step();
            steps += 1;
        }
        if steps == MAX_STEPS_PER_FRAME {
            // 밀린 시간은 버린다. 따라잡으려다 더 느려지는 상황을 막는다.
            self.accumulator = 0.0;
        }
        self.active()
    }

    pub fn step(&mut self) {
        self.time += STEP;
        self.gust = (self.gust - STEP).max(0.0);
        // 바람은 천천히 일었다가 천천히 잦아든다.
        let age = GUST_SECONDS - self.gust;
        let envelope = if self.gust > 0.0 {
            smoothstep(age / 3.5) * smoothstep(self.gust / 5.0) * self.strength
        } else {
            0.0
        };
        self.air += (envelope - self.air) * if envelope > self.air { 0.02 } else { 0.012 };
        let cloth = self.move_cloth(envelope);
        self.drift_motes();
        self.motion = cloth.max(self.air * 0.12);
    }

    fn move_cloth(&mut self, wind: f32) -> f32 {
        let t = self.time;
        for r in 1..ROWS {
            let y = r as f32 / (ROWS - 1) as f32;
            let lift = wind * y * (0.35 + 0.65 * y);
            for c in 0..COLS {
                let i = r * COLS + c;
                let here = self.h[i];
                // 옆과 아래 끝은 자유롭다. 바깥 값을 자기 값으로 대신하면 된다.
                let left = if c > 0 { self.h[i - 1] } else { here };
                let right = if c + 1 < COLS { self.h[i + 1] } else { here };
                let down = if r + 1 < ROWS { self.h[i + COLS] } else { here };
                let bend = left + right + self.h[i - COLS] + down - 4.0 * here;
                let push = if lift > 0.0 {
                    let x = c as f32 / (COLS - 1) as f32;
                    let slow = (5.2 * x - 0.95 * t + 1.1 * y).sin();
                    let fine = (11.7 * x - 1.55 * t - 0.8 * y).sin();
                    lift * (0.55 + 0.75 * slow + 0.3 * fine)
                } else {
                    0.0
                };
                self.v[i] += (bend * 150.0 - here * 3.4 + push * 1.5) * STEP;
            }
        }
        let mut motion = 0.0f32;
        for (h, v) in self.h.iter_mut().zip(&mut self.v) {
            *v *= 0.972;
            *h += *v * STEP;
            motion = motion.max(v.abs()).max(h.abs() * 0.4);
        }
        motion
    }

    fn drift_motes(&mut self) {
        let (t, air) = (self.time, self.air);
        for m in &mut self.motes {
            let sway = (t * 0.31 * m.pace + m.phase).sin();
            let bob = (t * 0.23 * m.pace + m.phase * 1.7).cos();
            m.u += (0.010 + 0.014 * sway) * m.pace * air * STEP * 2.2;
            m.w += (-0.006 + 0.012 * bob) * m.pace * air * STEP * 2.2;
            m.u = m.u.rem_euclid(1.0);
            m.w = m.w.rem_euclid(1.0);
        }
    }

    pub fn cloth(&self) -> &[f32] {
        &self.h
    }

    pub fn motes(&self, out: &mut Vec<f32>) {
        out.clear();
        if self.air < 0.004 {
            return;
        }
        for m in &self.motes {
            let twinkle = 0.55 + 0.45 * (self.time * 0.6 * m.pace + m.phase * 3.0).sin();
            // 화면 가장자리에서 갑자기 나타나지 않게 한다.
            let edge = smoothstep(m.u.min(1.0 - m.u) * 12.0) * smoothstep(m.w.min(1.0 - m.w) * 9.0);
            out.extend_from_slice(&[m.u, m.w, m.size, twinkle * edge * self.air]);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn peak(r: &Room) -> f32 {
        r.cloth().iter().fold(0.0, |m, h| m.max(h.abs()))
    }

    fn run(r: &mut Room, seconds: f32) {
        for _ in 0..(seconds * 60.0) as usize {
            r.frame(1.0 / 60.0);
        }
    }

    #[test]
    fn starts_still_and_draws_no_motes() {
        let r = Room::new();
        assert!(!r.active());
        let mut m = vec![1.0];
        r.motes(&mut m);
        assert!(m.is_empty());
    }

    #[test]
    fn breeze_lifts_the_cloth_then_everything_rests() {
        let mut r = Room::new();
        r.breeze(1.0);
        run(&mut r, 5.0);
        let high = peak(&r);
        assert!((0.05..1.5).contains(&high), "peak {high}");
        let mut m = Vec::new();
        r.motes(&mut m);
        assert_eq!(m.len(), MOTES * MOTE_FLOATS);
        run(&mut r, 25.0);
        assert!(!r.active(), "a still room must stop asking for frames");
        assert!(peak(&r) < 0.01);
    }

    #[test]
    fn rod_never_moves() {
        let mut r = Room::new();
        r.breeze(1.0);
        r.brush(0.5, 0.0, 0.5, 0.5);
        run(&mut r, 4.0);
        assert!(r.cloth()[..COLS].iter().all(|h| *h == 0.0));
    }

    #[test]
    fn hand_moves_nearby_cloth_more_than_far_cloth() {
        let mut r = Room::new();
        r.brush(0.2, 0.7, 0.05, 0.0);
        r.step();
        let row = 28 * COLS;
        assert!(r.cloth()[row + 19].abs() > 20.0 * r.cloth()[row + 90].abs());
        assert!(r.active());
    }

    #[test]
    fn hush_lets_it_settle_sooner() {
        let (mut a, mut b) = (Room::new(), Room::new());
        for r in [&mut a, &mut b] {
            r.breeze(1.0);
            run(r, 4.0);
        }
        b.hush();
        run(&mut a, 3.0);
        run(&mut b, 3.0);
        assert!(peak(&b) < peak(&a) * 0.5);
    }

    #[test]
    fn stays_finite_under_abuse() {
        let mut r = Room::new();
        r.breeze(f32::NAN);
        assert!(!r.active());
        r.breeze(1.0e9);
        for i in 0..4000 {
            r.brush((i % 7) as f32 / 6.0, 0.9, 1.0e6, -1.0e6);
            r.brush(f32::NAN, 0.0, f32::INFINITY, 0.0);
            r.frame(if i % 50 == 0 { f32::NAN } else { 1.0e9 });
        }
        let mut m = Vec::new();
        r.motes(&mut m);
        assert!(r.cloth().iter().chain(&m).all(|x| x.is_finite()));
    }
}
