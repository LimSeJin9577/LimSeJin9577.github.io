//! 에이전트 그래프 시뮬레이션. 플랫폼 의존성이 없어서 네이티브에서 그대로 테스트한다.
//!
//! 좌표는 CSS 픽셀, 시간은 초. 렌더러는 `segments` / `discs` 버퍼만 읽는다.

pub const SEGMENT_FLOATS: usize = 7; // ax, ay, bx, by, width, alpha, heat
pub const DISC_FLOATS: usize = 6; // x, y, radius, style, heat, emphasis

const STEP: f32 = 1.0 / 60.0;
const MAX_STEPS_PER_FRAME: u32 = 4;
const HOP_SECONDS: f32 = 0.55;
const FADE: f32 = 110.0;
/// 캔버스 위아래 끝에서 갑자기 잘려 보이지 않게 옅어지는 폭
const EDGE_FADE: f32 = 70.0;
const FILING_LENGTH: f32 = 9.0;
/// 고해상도 화면에서도 프레임 예산을 넘지 않도록 쇳가루 수에 상한을 둔다.
const MAX_FILINGS: usize = 9000;

pub const STYLE_CORE: f32 = 0.0;
pub const STYLE_CONTENT: f32 = 1.0;
pub const STYLE_MESSAGE: f32 = 2.0;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Rect {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

#[derive(Clone, Copy, Debug)]
struct Node {
    x: f32,
    y: f32,
    vx: f32,
    vy: f32,
    /// 0..1로 정규화한 제자리
    anchor: (f32, f32),
    radius: f32,
    core: bool,
    charge: f32,
    heat: f32,
    heat_floor: f32,
    /// 라벨이 겹치지 않도록 쓰는 반폭과 아래쪽 높이
    label_half_w: f32,
    label_h: f32,
}

#[derive(Clone, Copy, Debug)]
struct Edge {
    a: usize,
    b: usize,
    rest: (f32, f32),
    heat: f32,
    lit: bool,
}

#[derive(Clone, Copy, Debug)]
struct Filing {
    x: f32,
    y: f32,
    dx: f32,
    dy: f32,
    mag: f32,
    heat: f32,
    fade: f32,
}

#[derive(Clone, Debug)]
struct Run {
    path: Vec<usize>,
    /// 도착한 노드 수. 1이면 출발점에 있다는 뜻이다.
    reached: usize,
    t: f32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BuildError {
    NodeArrays,
    EdgePairs,
    EdgeIndex,
}

impl core::fmt::Display for BuildError {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        f.write_str(match self {
            Self::NodeArrays => "anchors must hold two finite numbers per node",
            Self::EdgePairs => "edges must hold an even number of indices",
            Self::EdgeIndex => "edge refers to a node that does not exist",
        })
    }
}

pub struct Sim {
    nodes: Vec<Node>,
    edges: Vec<Edge>,
    filings: Vec<Filing>,
    region: Rect,
    size: (f32, f32),
    spacing: f32,
    run: Option<Run>,
    pointer: Option<(f32, f32)>,
    pointer_force: f32,
    drag: Option<usize>,
    focus: Option<usize>,
    accumulator: f32,
    motion: f32,
    placed: bool,
}

fn smoothstep(t: f32) -> f32 {
    let t = t.clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// 격자를 흩뜨리는 용도의 결정적 해시. 매번 같은 그림이 나와야 테스트할 수 있다.
fn jitter(ix: u32, iy: u32, salt: u32) -> f32 {
    let mut h = ix
        .wrapping_mul(0x9E37_79B1)
        .wrapping_add(iy.wrapping_mul(0x85EB_CA77))
        .wrapping_add(salt.wrapping_mul(0xC2B2_AE3D));
    h ^= h >> 15;
    h = h.wrapping_mul(0x2545_F491);
    h ^= h >> 13;
    (h & 0xFFFF) as f32 / 65535.0 - 0.5
}

impl Sim {
    /// `core`는 노드마다 하나, `anchors`는 노드마다 (x, y), `edges`는 인덱스 쌍.
    pub fn new(core: &[u8], anchors: &[f32], edges: &[u16]) -> Result<Self, BuildError> {
        if anchors.len() != core.len() * 2 || anchors.iter().any(|v| !v.is_finite()) {
            return Err(BuildError::NodeArrays);
        }
        if !edges.len().is_multiple_of(2) {
            return Err(BuildError::EdgePairs);
        }
        if edges.iter().any(|&i| usize::from(i) >= core.len()) {
            return Err(BuildError::EdgeIndex);
        }
        let nodes = core
            .iter()
            .zip(anchors.as_chunks::<2>().0)
            .enumerate()
            .map(|(i, (&core, a))| {
                let core = core != 0;
                let radius = if core { 11.0 } else { 5.5 };
                let sign = if i % 2 == 0 { 1.0 } else { -1.0 };
                Node {
                    x: 0.0,
                    y: 0.0,
                    vx: 0.0,
                    vy: 0.0,
                    anchor: (a[0].clamp(0.0, 1.0), a[1].clamp(0.0, 1.0)),
                    radius,
                    core,
                    charge: sign * if core { 1.0 } else { 0.45 },
                    heat: 0.0,
                    heat_floor: 0.0,
                    label_half_w: radius,
                    label_h: 0.0,
                }
            })
            .collect();
        let edges = edges
            .as_chunks::<2>()
            .0
            .iter()
            .map(|e| Edge {
                a: usize::from(e[0]),
                b: usize::from(e[1]),
                rest: (0.0, 0.0),
                heat: 0.0,
                lit: false,
            })
            .collect();
        Ok(Self {
            nodes,
            edges,
            filings: Vec::new(),
            region: Rect::default(),
            size: (0.0, 0.0),
            spacing: 15.0,
            run: None,
            pointer: None,
            pointer_force: 0.0,
            drag: None,
            focus: None,
            accumulator: 0.0,
            motion: 1.0,
            placed: false,
        })
    }

    pub fn len(&self) -> usize {
        self.nodes.len()
    }

    pub fn is_empty(&self) -> bool {
        self.nodes.is_empty()
    }

    pub fn filing_count(&self) -> usize {
        self.filings.len()
    }

    pub fn set_label(&mut self, i: usize, half_w: f32, h: f32) {
        if let Some(n) = self.nodes.get_mut(i)
            && half_w.is_finite()
            && h.is_finite()
        {
            n.label_half_w = half_w.max(n.radius);
            n.label_h = h.max(0.0);
        }
    }

    /// 캔버스 크기와, 그 안에서 그래프가 차지할 영역을 정한다.
    pub fn layout(&mut self, w: f32, h: f32, region: Rect, spacing: f32) {
        let all = [w, h, region.x, region.y, region.w, region.h, spacing];
        if all.iter().any(|v| !v.is_finite()) || w <= 0.0 || h <= 0.0 {
            return;
        }
        self.size = (w, h);
        self.region = Rect {
            w: region.w.max(1.0),
            h: region.h.max(1.0),
            ..region
        };
        self.spacing = spacing.clamp(6.0, 64.0);
        let first = !self.placed;
        for i in 0..self.nodes.len() {
            let home = self.home(i);
            let n = &mut self.nodes[i];
            if first {
                (n.x, n.y) = home;
            }
            n.vx = 0.0;
            n.vy = 0.0;
        }
        for i in 0..self.edges.len() {
            let (a, b) = (self.home(self.edges[i].a), self.home(self.edges[i].b));
            self.edges[i].rest = (b.0 - a.0, b.1 - a.1);
        }
        self.placed = true;
        self.scatter();
        self.motion = 1.0;
    }

    fn home(&self, i: usize) -> (f32, f32) {
        let (ax, ay) = self.nodes[i].anchor;
        (
            self.region.x + ax * self.region.w,
            self.region.y + ay * self.region.h,
        )
    }

    fn scatter(&mut self) {
        self.filings.clear();
        let (w, h) = self.size;
        let per_axis = (w * h / MAX_FILINGS as f32).sqrt();
        let s = self.spacing.max(per_axis);
        let (cols, rows) = ((w / s) as u32 + 1, (h / s) as u32 + 1);
        let r = self.region;
        for iy in 0..rows {
            for ix in 0..cols {
                if self.filings.len() >= MAX_FILINGS {
                    return;
                }
                let x = (ix as f32 + 0.5 + jitter(ix, iy, 1) * 0.7) * s;
                let y = (iy as f32 + 0.5 + jitter(ix, iy, 2) * 0.7) * s;
                let ox = (r.x - x).max(x - (r.x + r.w)).max(0.0);
                let oy = (r.y - y).max(y - (r.y + r.h)).max(0.0);
                let edge = smoothstep(y.min(h - y) / EDGE_FADE);
                let fade = (1.0 - smoothstep((ox * ox + oy * oy).sqrt() / FADE)) * edge;
                if fade < 0.02 {
                    continue;
                }
                let (dx, dy) = (jitter(ix, iy, 3), jitter(ix, iy, 4) + 0.001);
                let l = (dx * dx + dy * dy).sqrt();
                self.filings.push(Filing {
                    x,
                    y,
                    dx: dx / l,
                    dy: dy / l,
                    mag: 0.0,
                    heat: 0.0,
                    fade,
                });
            }
        }
    }

    // --- 입력 ---------------------------------------------------------------

    pub fn hit(&self, x: f32, y: f32) -> Option<usize> {
        let mut best: Option<(usize, f32)> = None;
        for (i, n) in self.nodes.iter().enumerate() {
            let d2 = (n.x - x).powi(2) + (n.y - y).powi(2);
            // 손가락으로도 잡히도록 반지름보다 넉넉하게 잡는다.
            let reach = (n.radius + 10.0).max(18.0);
            if d2 <= reach * reach && best.is_none_or(|(_, b)| d2 < b) {
                best = Some((i, d2));
            }
        }
        best.map(|(i, _)| i)
    }

    pub fn pointer_move(&mut self, x: f32, y: f32) {
        if x.is_finite() && y.is_finite() {
            self.pointer = Some((x, y));
            self.motion = 1.0;
        }
    }

    pub fn pointer_leave(&mut self) {
        self.pointer = None;
        self.drag = None;
        self.motion = 1.0;
    }

    pub fn grab(&mut self, i: usize) {
        if i < self.nodes.len() {
            self.drag = Some(i);
            self.motion = 1.0;
        }
    }

    pub fn release(&mut self) {
        self.drag = None;
        self.motion = 1.0;
    }

    pub fn set_focus(&mut self, i: Option<usize>) {
        self.focus = i.filter(|&i| i < self.nodes.len());
        self.motion = 1.0;
    }

    // --- 메시지 흐름 ---------------------------------------------------------

    /// 노드 인덱스 순서대로 메시지를 보낸다. 범위를 벗어난 경로는 무시하고 `false`를 돌려준다.
    pub fn run(&mut self, path: &[u16]) -> bool {
        if path.is_empty() || path.iter().any(|&i| usize::from(i) >= self.nodes.len()) {
            return false;
        }
        for n in &mut self.nodes {
            n.heat_floor = 0.0;
        }
        for e in &mut self.edges {
            e.lit = false;
        }
        let path: Vec<usize> = path.iter().map(|&i| usize::from(i)).collect();
        self.nodes[path[0]].heat = 1.0;
        self.nodes[path[0]].heat_floor = 0.3;
        self.run = Some(Run {
            path,
            reached: 1,
            t: 0.0,
        });
        self.motion = 1.0;
        true
    }

    /// 지금까지 도착한 노드 수. 실행 중이 아니면 0.
    pub fn reached(&self) -> usize {
        self.run.as_ref().map_or(0, |r| r.reached)
    }

    fn message(&self) -> Option<(f32, f32)> {
        let r = self.run.as_ref()?;
        let to = *r.path.get(r.reached)?;
        let from = r.path[r.reached - 1];
        let t = smoothstep(r.t);
        let (a, b) = (&self.nodes[from], &self.nodes[to]);
        Some((a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t))
    }

    fn advance_run(&mut self) {
        let Some(r) = &mut self.run else { return };
        if r.reached >= r.path.len() {
            return;
        }
        r.t += STEP / HOP_SECONDS;
        if r.t < 1.0 {
            return;
        }
        let (from, to) = (r.path[r.reached - 1], r.path[r.reached]);
        r.t = 0.0;
        r.reached += 1;
        let last = r.reached == r.path.len();
        self.nodes[to].heat = 1.0;
        self.nodes[to].heat_floor = if last { 1.0 } else { 0.3 };
        for e in &mut self.edges {
            if (e.a, e.b) == (from, to) || (e.a, e.b) == (to, from) {
                e.lit = true;
                e.heat = 1.0;
            }
        }
    }

    // --- 시간 ----------------------------------------------------------------

    /// 한 프레임을 진행한다. 더 그릴 변화가 없으면 `false`를 돌려주고, 호출자는 루프를 멈춘다.
    pub fn frame(&mut self, dt: f32) -> bool {
        if !self.placed {
            return false;
        }
        let dt = if dt.is_finite() {
            dt.clamp(0.0, 0.1)
        } else {
            0.0
        };
        self.accumulator += dt;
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

    pub fn active(&self) -> bool {
        self.motion > 0.004 || self.drag.is_some() || self.message().is_some()
    }

    /// 애니메이션 없이 최종 상태로 바로 간다. `prefers-reduced-motion`용.
    pub fn settle(&mut self) {
        if !self.placed {
            return;
        }
        for _ in 0..900 {
            self.step();
            if !self.active() {
                break;
            }
        }
    }

    pub fn step(&mut self) {
        self.advance_run();
        let mut motion = self.move_nodes();
        motion = motion.max(self.cool());
        motion = motion.max(self.align_filings());
        self.motion = motion;
    }

    fn move_nodes(&mut self) -> f32 {
        let n = self.nodes.len();
        for i in 0..n {
            let home = self.home(i);
            let node = &mut self.nodes[i];
            let k = if node.core { 34.0 } else { 26.0 };
            node.vx += (home.0 - node.x) * k * STEP;
            node.vy += (home.1 - node.y) * k * STEP;
        }
        for e in &self.edges {
            let (a, b) = (self.nodes[e.a], self.nodes[e.b]);
            let fx = (b.x - a.x - e.rest.0) * 16.0 * STEP;
            let fy = (b.y - a.y - e.rest.1) * 16.0 * STEP;
            self.nodes[e.a].vx += fx;
            self.nodes[e.a].vy += fy;
            self.nodes[e.b].vx -= fx;
            self.nodes[e.b].vy -= fy;
        }
        for i in 0..n {
            for j in (i + 1)..n {
                self.separate(i, j);
            }
        }
        let damping = 0.86;
        let r = self.region;
        let mut motion = 0.0f32;
        for (i, node) in self.nodes.iter_mut().enumerate() {
            if self.drag == Some(i) {
                if let Some((px, py)) = self.pointer {
                    node.x = px;
                    node.y = py;
                }
                node.vx = 0.0;
                node.vy = 0.0;
                motion = 1.0;
            } else {
                node.vx *= damping;
                node.vy *= damping;
                node.x += node.vx * STEP;
                node.y += node.vy * STEP;
            }
            let hw = node.label_half_w.min(r.w * 0.5);
            let top = r.y + node.radius;
            let bottom = (r.y + r.h - node.radius - node.label_h).max(top);
            let x = node.x.clamp(r.x + hw, r.x + r.w - hw);
            let y = node.y.clamp(top, bottom);
            // 벽에 닿은 축의 속도를 지우지 않으면 힘이 계속 쌓여서 그래프가 영영 잠들지 못한다.
            if x != node.x {
                node.x = x;
                node.vx = 0.0;
            }
            if y != node.y {
                node.y = y;
                node.vy = 0.0;
            }
            motion = motion.max((node.vx.abs() + node.vy.abs()) / 400.0);
        }
        motion
    }

    /// 노드와 라벨을 합친 상자가 겹치면 얕게 겹친 축으로 밀어낸다.
    fn separate(&mut self, i: usize, j: usize) {
        let (a, b) = (self.nodes[i], self.nodes[j]);
        let ox = a.label_half_w + b.label_half_w + 10.0 - (b.x - a.x).abs();
        if ox <= 0.0 {
            return;
        }
        let gap = 8.0;
        let (upper, lower) = if a.y <= b.y { (a, b) } else { (b, a) };
        let oy = upper.radius + upper.label_h + lower.radius + gap - (lower.y - upper.y);
        if oy <= 0.0 {
            return;
        }
        let push = 60.0 * STEP;
        if ox < oy {
            let s = if a.x <= b.x { 1.0 } else { -1.0 };
            self.nodes[i].vx -= s * ox * push;
            self.nodes[j].vx += s * ox * push;
        } else {
            let s = if a.y <= b.y { 1.0 } else { -1.0 };
            self.nodes[i].vy -= s * oy * push;
            self.nodes[j].vy += s * oy * push;
        }
    }

    fn cool(&mut self) -> f32 {
        let mut motion = 0.0f32;
        let mut relax = |heat: &mut f32, floor: f32| {
            let d = (floor - *heat) * 0.045;
            *heat += d;
            motion = motion.max(d.abs());
        };
        for n in &mut self.nodes {
            relax(&mut n.heat, n.heat_floor);
        }
        for e in &mut self.edges {
            relax(&mut e.heat, if e.lit { 0.55 } else { 0.0 });
        }
        motion
    }

    fn align_filings(&mut self) -> f32 {
        let target = if self.pointer.is_some() { 1.0 } else { 0.0 };
        self.pointer_force += (target - self.pointer_force) * 0.12;

        // 자극 목록을 연속된 배열로 모아서 안쪽 루프를 단순하게 유지한다: x, y, 세기, 열
        let mut poles: Vec<[f32; 4]> = Vec::with_capacity(self.nodes.len() + 2);
        for (i, n) in self.nodes.iter().enumerate() {
            let boost = if self.focus == Some(i) { 2.2 } else { 1.0 };
            poles.push([n.x, n.y, n.charge * boost, n.heat * 420.0]);
        }
        if let Some((x, y)) = self.message() {
            poles.push([x, y, 2.4, 1500.0]);
        }
        if let Some((x, y)) = self.pointer {
            poles.push([x, y, 1.6 * self.pointer_force, 0.0]);
        }

        let mut change = 0.0f32;
        for f in &mut self.filings {
            let (mut fx, mut fy, mut hot) = (0.0f32, 0.0f32, 0.0f32);
            for p in &poles {
                let (dx, dy) = (f.x - p[0], f.y - p[1]);
                let inv = 1.0 / (dx * dx + dy * dy + 180.0);
                fx += dx * inv * p[2];
                fy += dy * inv * p[2];
                hot += p[3] * inv * inv * 420.0;
            }
            let m2 = fx * fx + fy * fy;
            let m = m2.sqrt();
            let inv = 1.0 / (m + 1e-6);
            let (mut tx, mut ty) = (fx * inv, fy * inv);
            // 쇳가루는 앞뒤가 없다. 가까운 쪽으로 돈다.
            if tx * f.dx + ty * f.dy < 0.0 {
                tx = -tx;
                ty = -ty;
            }
            let (ex, ey) = (tx - f.dx, ty - f.dy);
            let (nx, ny) = (f.dx + ex * 0.16, f.dy + ey * 0.16);
            let l = 1.0 / (nx * nx + ny * ny).sqrt().max(1e-6);
            f.dx = nx * l;
            f.dy = ny * l;
            let mag = (m * 55.0).min(1.0);
            let em = mag - f.mag;
            f.mag += em * 0.16;
            let hot = hot.min(1.0);
            let eh = hot - f.heat;
            f.heat += eh * if eh > 0.0 { 0.5 } else { 0.05 };
            change = change
                .max(ex * ex + ey * ey)
                .max(em.abs())
                .max(eh.abs() * 0.3);
        }
        change * 0.16
    }

    // --- 출력 ----------------------------------------------------------------

    pub fn positions(&self, out: &mut [f32]) {
        for (n, o) in self.nodes.iter().zip(out.as_chunks_mut::<2>().0) {
            o[0] = n.x;
            o[1] = n.y;
        }
    }

    pub fn segments(&self, out: &mut Vec<f32>) {
        out.clear();
        for f in &self.filings {
            let half = FILING_LENGTH * (0.35 + 0.65 * f.mag) * 0.5;
            let (hx, hy) = (f.dx * half, f.dy * half);
            let alpha = f.fade * (0.10 + 0.34 * f.mag + 0.5 * f.heat);
            out.extend_from_slice(&[
                f.x - hx,
                f.y - hy,
                f.x + hx,
                f.y + hy,
                1.1 + 0.5 * f.heat,
                alpha.min(1.0),
                f.heat,
            ]);
        }
        for e in &self.edges {
            let (a, b) = (&self.nodes[e.a], &self.nodes[e.b]);
            let near = self.focus.is_some_and(|i| i == e.a || i == e.b);
            let alpha = 0.30 + 0.45 * e.heat + if near { 0.4 } else { 0.0 };
            out.extend_from_slice(&[
                a.x,
                a.y,
                b.x,
                b.y,
                1.2 + 0.8 * e.heat,
                alpha.min(1.0),
                e.heat,
            ]);
        }
    }

    pub fn discs(&self, out: &mut Vec<f32>) {
        out.clear();
        for (i, n) in self.nodes.iter().enumerate() {
            let on = self.focus == Some(i) || self.drag == Some(i);
            let style = if n.core { STYLE_CORE } else { STYLE_CONTENT };
            let emphasis = if on { 1.0 } else { 0.0 };
            out.extend_from_slice(&[n.x, n.y, n.radius, style, n.heat, emphasis]);
        }
        if let Some((x, y)) = self.message() {
            out.extend_from_slice(&[x, y, 5.0, STYLE_MESSAGE, 1.0, 0.0]);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Sim {
        let mut s = Sim::new(
            &[1, 1, 1, 0, 0],
            &[0.1, 0.5, 0.4, 0.5, 0.7, 0.5, 0.9, 0.4, 0.9, 0.41],
            &[0, 1, 1, 2, 2, 3, 2, 4],
        )
        .unwrap();
        s.layout(800.0, 600.0, region(), 16.0);
        s
    }

    fn region() -> Rect {
        Rect {
            x: 300.0,
            y: 50.0,
            w: 450.0,
            h: 500.0,
        }
    }

    fn pos(s: &Sim) -> Vec<f32> {
        let mut p = vec![0.0; s.len() * 2];
        s.positions(&mut p);
        p
    }

    #[test]
    fn rejects_malformed_graphs() {
        assert_eq!(
            Sim::new(&[1], &[0.0], &[]).err(),
            Some(BuildError::NodeArrays)
        );
        assert_eq!(
            Sim::new(&[1], &[0.0, f32::NAN], &[]).err(),
            Some(BuildError::NodeArrays)
        );
        assert_eq!(
            Sim::new(&[1], &[0.0, 0.0], &[0]).err(),
            Some(BuildError::EdgePairs)
        );
        assert_eq!(
            Sim::new(&[1], &[0.0, 0.0], &[0, 1]).err(),
            Some(BuildError::EdgeIndex)
        );
    }

    #[test]
    fn empty_graph_is_harmless() {
        let mut s = Sim::new(&[], &[], &[]).unwrap();
        s.layout(100.0, 100.0, Rect::default(), 16.0);
        s.settle();
        assert_eq!(s.hit(0.0, 0.0), None);
        assert!(!s.run(&[0]));
    }

    #[test]
    fn settles_and_goes_idle() {
        let mut s = sample();
        assert!(s.active());
        s.settle();
        assert!(!s.active(), "idle graph must stop asking for frames");
    }

    #[test]
    fn crowded_graph_pinned_to_walls_still_goes_idle() {
        let core = [0u8; 12];
        let anchors: Vec<f32> = (0..12)
            .flat_map(|i| [if i % 2 == 0 { 1.0 } else { 0.9 }, i as f32 / 11.0])
            .collect();
        let edges: Vec<u16> = (1..12).flat_map(|i| [0, i]).collect();
        let mut s = Sim::new(&core, &anchors, &edges).unwrap();
        for i in 0..12 {
            s.set_label(i, 60.0, 22.0);
        }
        s.layout(800.0, 600.0, region(), 16.0);
        s.settle();
        assert!(!s.active());
    }

    #[test]
    fn stays_inside_region() {
        let mut s = sample();
        s.settle();
        let r = region();
        for p in pos(&s).as_chunks::<2>().0 {
            assert!(p[0] >= r.x && p[0] <= r.x + r.w);
            assert!(p[1] >= r.y && p[1] <= r.y + r.h);
        }
    }

    #[test]
    fn labels_are_pushed_apart() {
        let mut s = sample();
        for i in 0..s.len() {
            s.set_label(i, 40.0, 18.0);
        }
        s.settle();
        let p = pos(&s);
        let (dx, dy) = ((p[6] - p[8]).abs(), (p[7] - p[9]).abs());
        assert!(dx > 60.0 || dy > 20.0, "still overlapping: {dx} {dy}");
    }

    #[test]
    fn run_visits_every_hop_in_order_then_stops() {
        let mut s = sample();
        assert!(s.run(&[0, 1, 2, 3]));
        assert_eq!(s.reached(), 1);
        let mut seen = vec![1];
        for _ in 0..2000 {
            s.frame(1.0 / 60.0);
            if *seen.last().unwrap() != s.reached() {
                seen.push(s.reached());
            }
        }
        assert_eq!(seen, [1, 2, 3, 4]);
        assert!(!s.active());
        assert!(s.nodes[3].heat > 0.9, "destination stays lit");
    }

    #[test]
    fn run_rejects_unknown_nodes() {
        let mut s = sample();
        assert!(!s.run(&[]));
        assert!(!s.run(&[0, 99]));
        assert_eq!(s.reached(), 0);
    }

    #[test]
    fn hit_test_picks_nearest() {
        let mut s = sample();
        s.settle();
        let p = pos(&s);
        assert_eq!(s.hit(p[0] + 3.0, p[1]), Some(0));
        assert_eq!(s.hit(5.0, 5.0), None);
    }

    #[test]
    fn drag_follows_pointer_and_springs_back() {
        let mut s = sample();
        s.settle();
        let before = pos(&s);
        s.grab(1);
        s.pointer_move(600.0, 200.0);
        s.frame(1.0 / 30.0);
        let held = pos(&s);
        assert!((held[2] - 600.0).abs() < 0.01 && (held[3] - 200.0).abs() < 0.01);
        s.pointer_leave();
        s.settle();
        let after = pos(&s);
        assert!((after[2] - before[2]).abs() < 3.0 && (after[3] - before[3]).abs() < 3.0);
    }

    #[test]
    fn bad_numbers_never_poison_state() {
        let mut s = sample();
        s.pointer_move(f32::NAN, 1.0);
        s.layout(f32::INFINITY, 10.0, region(), 16.0);
        s.set_label(0, f32::NAN, 1.0);
        s.set_label(999, 1.0, 1.0);
        s.frame(f32::NAN);
        s.frame(1.0e9);
        let (mut a, mut b) = (Vec::new(), Vec::new());
        s.segments(&mut a);
        s.discs(&mut b);
        assert!(pos(&s).iter().chain(&a).chain(&b).all(|v| v.is_finite()));
        assert_eq!(a.len() % SEGMENT_FLOATS, 0);
        assert_eq!(b.len() % DISC_FLOATS, 0);
    }

    #[test]
    fn filings_are_capped() {
        let mut s = sample();
        let r = Rect {
            x: 0.0,
            y: 0.0,
            w: 8000.0,
            h: 5000.0,
        };
        s.layout(8000.0, 5000.0, r, 6.0);
        assert!(s.filing_count() <= MAX_FILINGS);
        assert!(s.filing_count() > MAX_FILINGS / 2);
    }

    #[test]
    fn hidden_text_area_has_no_filings() {
        let s = sample();
        assert!(s.filings.iter().all(|f| f.x > region().x - FADE));
    }
}
