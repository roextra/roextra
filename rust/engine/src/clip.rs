//! Animation files as tables: every joint's movement and every face control, read off at even steps.
use crate::bytes::{Span, text};
use crate::desk::{Data, Done, Given};
use crate::js::rising;
use crate::math::{Cf, V3, angles, mul, quat};
use crate::model::{Caps, LINK, LIST, Model, NONE, NUMBER, SHARED, Tree, WORDS};
use std::array::from_fn;
use std::borrow::Cow;
use std::f64::consts::PI;

const FINE: f64 = 60.0;
const COARSE: f64 = 30.0;
/// From this many seconds on the steps are coarse, and after so many it ends.
const LONG: f64 = 20.0;
const MOST: f64 = 180.0;
/// Of a curve's clock, in a second.
const TICKS: f64 = 2400.0;
const ID: Cf = [0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];

type Turn = [f64; 4];
/// How it goes on from a key to the next: Roblox's style and direction.
type Ease = (f64, f64);

/// Fast first, soft or springy at the end.
#[inline(never)]
fn soft(style: f64, k: f64) -> f64 {
    let bounce = |k: f64| {
        let (n, d) = (7.5625, 2.75);
        let hop = |at: f64, up: f64| n * ((k - at / d) * (k - at / d)) + up;
        if k < 1.0 / d {
            n * k * k
        } else if k < 2.0 / d {
            hop(1.5, 0.75)
        } else if k < 2.5 / d {
            hop(2.25, 0.9375)
        } else {
            hop(2.625, 0.984375)
        }
    };
    match style as i32 {
        2 if k <= 0.0 => 0.0,
        2 if k >= 1.0 => 1.0,
        2 => (-10.0 * k).exp2() * ((k * 10.0 - 0.75) * 2.0 * PI / 3.0).sin() + 1.0,
        4 => bounce(k),
        _ => 1.0 - (1.0 - k) * (1.0 - k) * (1.0 - k),
    }
}
/// Roblox's styles: Linear, Constant, Elastic, Cubic, Bounce, CubicV2. In and Out are swapped in all but the last, as Roblox's reference says.
#[inline]
fn ease((style, way): Ease, k: f64) -> f64 {
    if style == 1.0 {
        return 0.0;
    }
    if ![2.0, 3.0, 4.0, 5.0].contains(&style) {
        return k;
    }
    let (end, start) = (|k| soft(style, k), |k: f64| 1.0 - soft(style, 1.0 - k));
    match way {
        2.0 if k < 0.5 => start(2.0 * k) / 2.0,
        2.0 => 0.5 + end(2.0 * k - 1.0) / 2.0,
        _ if (way == 0.0) == (style == 5.0) => start(k),
        _ => end(k),
    }
}
/// The shorter way round, at even speed.
#[inline]
fn mix(a: Turn, b: Turn, k: f64) -> Turn {
    let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    let w = d.abs().min(1.0).acos();
    let n = w.sin();
    let (p, q) = if n < 1e-4 { (1.0 - k, k) } else { (((1.0 - k) * w).sin() / n, (k * w).sin() / n) };
    let q = if d < 0.0 { -q } else { q };
    from_fn(|i| a[i] * p + b[i] * q)
}
/// What is written about one thing: moments, values, and how it goes on.
#[derive(Clone, Copy)]
struct Key<T> {
    t: f64,
    v: T,
    ease: Ease,
}
/// Reads keys off at moments that only go up.
struct Row<T> {
    keys: Vec<Key<T>>,
    at: usize,
}
impl<T: Copy> Row<T> {
    fn new(mut keys: Vec<Key<T>>) -> Self {
        if !keys.is_sorted_by_key(|k| k.t) {
            keys = rising(keys.iter().map(|k| k.t)).into_iter().map(|i| keys[i]).collect();
        }
        Self { keys, at: 0 }
    }
    #[inline]
    fn at(&mut self, t: f64, between: impl Fn(T, T, f64) -> T) -> T {
        while self.keys.get(self.at + 1).is_some_and(|k| k.t <= t) {
            self.at += 1;
        }
        let a = &self.keys[self.at];
        match self.keys.get(self.at + 1) {
            Some(b) if t > a.t => between(a.v, b.v, ease(a.ease, ((t - a.t) / (b.t - a.t)).clamp(0.0, 1.0))),
            _ => a.v,
        }
    }
}
/// The packed keys of a curve: `how` it goes on (0 not at all, 1 straight, 2 with slopes).
struct Knot {
    t: f64,
    how: u8,
    v: Turn,
    left: f64,
    right: f64,
}
/// `at`: the key before the moment. The moments only go up.
struct Curve {
    knots: Vec<Knot>,
    at: usize,
}
impl Curve {
    #[inline]
    fn at(&mut self, t: f64) -> f64 {
        while self.knots.get(self.at + 1).is_some_and(|k| k.t <= t) {
            self.at += 1;
        }
        let a = &self.knots[self.at];
        let v = a.v[0];
        let Some(b) = self.knots.get(self.at + 1).filter(|_| t > a.t && a.how > 0) else { return v };
        let (h, w) = (b.t - a.t, b.v[0]);
        let x = (t - a.t) / h;
        if a.how == 1 {
            return v + (w - v) * x;
        }
        let y = x * x;
        let z = y * x;
        // slopes are per second
        (2.0 * z - 3.0 * y + 1.0) * v + (z - 2.0 * y + x) * h * a.right + (3.0 * y - 2.0 * z) * w + (z - y) * h * b.left
    }
}
enum Joint {
    Keys(Row<(V3, Turn)>),
    /// Three curves for the place, three for the angles with the order they turn in, or keys for the turn.
    Curves {
        place: [Option<Curve>; 3],
        angles: Option<([Option<Curve>; 3], [usize; 3])>,
        turn: Option<Row<Turn>>,
    },
}
impl Joint {
    #[inline]
    fn at(&mut self, t: f64) -> (V3, Turn) {
        match self {
            Self::Keys(row) => row.at(t, |a, b, k| (from_fn(|i| a.0[i] + (b.0[i] - a.0[i]) * k), mix(a.1, b.1, k))),
            Self::Curves { place, angles: three, turn } => {
                let read = |c: &mut Option<Curve>| c.as_mut().map_or(0.0, |c| c.at(t));
                let q = if let Some(turn) = turn {
                    turn.at(t, mix)
                } else if let Some((three, order)) = three {
                    let mut c = ID;
                    for &k in order.iter() {
                        let v = read(&mut three[k]) * (180.0 / PI);
                        if v != 0.0 && !v.is_nan() {
                            c = mul(&c, &angles(from_fn(|i| if i == k { v } else { 0.0 })));
                        }
                    }
                    quat(&c)
                } else {
                    quat(&ID)
                };
                (place.each_mut().map(read), q)
            }
        }
    }
}

/// The properties an animation is read from.
#[derive(Clone, Copy, PartialEq)]
enum Say {
    Name,
    Time,
    Weight,
    CFrame,
    Value,
    Style,
    Way,
    Curve,
    Order,
    Hip,
    Priority,
}
impl Say {
    fn of(name: &[u8]) -> Option<Self> {
        Some(match name {
            b"Name" => Self::Name,
            b"Time" => Self::Time,
            b"Weight" => Self::Weight,
            b"CFrame" => Self::CFrame,
            b"Value" => Self::Value,
            b"EasingStyle" => Self::Style,
            b"EasingDirection" => Self::Way,
            b"ValuesAndTimes" => Self::Curve,
            b"RotationOrder" => Self::Order,
            b"AuthoredHipHeight" => Self::Hip,
            b"Priority" => Self::Priority,
            _ => return None,
        })
    }
}
/// The objects of a file and what they say.
struct Scene<'a> {
    m: &'a Model,
    tree: Tree,
    /// For each object its group and its number in it.
    places: Vec<(u32, u32)>,
    /// For each group its columns that matter here, the last one first: what it is about, of which kind, and where it begins.
    says: Vec<Vec<(Say, u32, usize)>>,
}
impl<'a> Scene<'a> {
    fn new(m: &'a Model) -> Self {
        let mut says = vec![vec![]; m.groups.len()];
        for &[group, from, len, kind, at] in m.columns.iter().rev() {
            if let Some(say) = Say::of(m.word([from, len])) {
                says[group as usize].push((say, kind, at as usize));
            }
        }
        let places = m.groups.iter().zip(0..).flat_map(|(g, i)| (0..g[2]).map(move |k| (i, k))).collect();
        Self { m, tree: Tree::new(m), places, says }
    }
    #[inline]
    fn is(&self, i: u32, class: &str) -> bool {
        let [from, len, _] = self.m.groups[self.places[i as usize].0 as usize];
        self.m.word([from, len]) == class.as_bytes()
    }
    /// What an object says about something, the newest first: the kind, and where the value is.
    #[inline]
    fn all(&self, i: u32, say: Say) -> impl Iterator<Item = (u32, usize)> {
        let (group, k) = self.places[i as usize];
        self.says[group as usize].iter().filter(move |s| s.0 == say).map(move |s| (s.1, s.2 + k as usize))
    }
    #[inline]
    fn num(&self, i: u32, say: Say, or: f64) -> f64 {
        self.all(i, say).next().filter(|v| v.0 == NUMBER).map_or(or, |v| self.m.nums[v.1])
    }
    fn text(&self, at: Span) -> Cow<'a, str> {
        text(self.m.word(at))
    }
    fn name(&self, i: u32) -> Cow<'a, str> {
        let [from, len, _] = self.m.groups[self.places[i as usize].0 as usize];
        self.text(self.all(i, Say::Name).find(|v| v.0 == WORDS || v.0 == LINK).map_or([from, len], |v| self.m.spans[v.1]))
    }
    fn kid(&self, i: u32, name: &str, class: &str) -> Option<u32> {
        self.tree.kids(i).iter().copied().find(|&k| (class.is_empty() || self.is(k, class)) && self.name(k) == name)
    }
    /// Version, count, then for each key its way of joining the next, a flag, the value and its slope on both sides; then the same head and the moments.
    fn knots(&self, i: u32, width: usize) -> Vec<Knot> {
        // an empty one doesn't count, an older name may have it
        let found =
            self.all(i, Say::Curve).map(|(kind, at)| if kind == WORDS || kind == SHARED { self.m.spans[at] } else { [NONE, 0] }).find(|s| s[0] == NONE || s[1] > 0);
        let b = found.filter(|s| s[0] != NONE).map_or(&[][..], |s| self.m.word(s));
        let four = |at: usize| b.get(at..).and_then(<[u8]>::first_chunk).copied().unwrap_or_default();
        let (n, float) = (u32::from_le_bytes(four(4)) as usize, |at: usize| f64::from(f32::from_le_bytes(four(at))));
        if b.len() < 16 || n == 0 || (b.len() - 16) % n > 0 || (b.len() - 16) / n < 6 + 4 * width {
            return vec![];
        }
        let size = (b.len() - 16) / n - 4;
        let slopes = size >= 10 + 4 * width;
        (0..n)
            .map(|k| {
                let p = 8 + k * size;
                let slope = |at: usize| if slopes { float(p + 2 + 4 * width + at) } else { 0.0 };
                Knot {
                    t: f64::from(i32::from_le_bytes(four(16 + n * size + k * 4))) / TICKS,
                    how: b[p],
                    v: from_fn(|j| if j < width { float(p + 2 + j * 4) } else { 0.0 }),
                    left: slope(0),
                    right: slope(4),
                }
            })
            .collect()
    }
    /// And when its last key is.
    fn curve(&self, i: u32, long: &mut f64) -> Option<Curve> {
        let knots = self.knots(i, 1);
        *long = long.max(knots.last()?.t);
        Some(Curve { knots, at: 0 })
    }
}
/// The rows of a table by their names, in the order they came. No more than `most`.
struct Named<'a, T> {
    most: usize,
    rows: Vec<(Cow<'a, str>, T)>,
    /// In the next frame of an animation the same names come in the same order.
    next: usize,
}
const MUCH: &str = "Broken animation: too much";
impl<'a, T: Default> Named<'a, T> {
    fn new(most: usize) -> Self {
        Self { most, rows: vec![], next: 0 }
    }
    #[inline]
    fn row(&mut self, name: Cow<'a, str>) -> Result<&mut T, &'static str> {
        let guess = if self.next < self.rows.len() { self.next } else { 0 };
        let at = if self.rows.get(guess).is_some_and(|r| r.0 == name) { Some(guess) } else { self.rows.iter().position(|r| r.0 == name) };
        let at = at.unwrap_or(self.rows.len());
        if at == self.rows.len() {
            if at == self.most {
                return Err(MUCH);
            }
            self.rows.push((name, T::default()));
        }
        self.next = at + 1;
        Ok(&mut self.rows[at].1)
    }
}

/// What a file holds: joints and face controls by name, the moments of its keyframes, and how long it is.
struct Tracks<'a> {
    joints: Vec<(Cow<'a, str>, Joint)>,
    controls: Vec<(Cow<'a, str>, Control)>,
    marks: Vec<f64>,
    long: f64,
}
enum Control {
    Keys(Row<f64>),
    Curve(Curve),
}
fn keyframes<'a>(on: &Scene<'a>, root: u32, most: usize) -> Result<Tracks<'a>, &'static str> {
    let (mut joints, mut controls, mut marks) = (Named::<Vec<_>>::new(most), Named::<Vec<_>>::new(most), vec![]);
    for &frame in on.tree.kids(root).iter().filter(|&&k| on.is(k, "Keyframe")) {
        let t = on.num(frame, Say::Time, 0.0);
        if t.is_nan() {
            return Err("Broken animation: a moment that is no number");
        }
        marks.push(t);
        for i in on.tree.within(&[frame]) {
            let (pose, face) = (on.is(i, "Pose"), on.is(i, "NumberPose"));
            // a pose without weight says nothing about its joint
            if !(pose || face) || on.num(i, Say::Weight, 1.0).partial_cmp(&0.0) != Some(std::cmp::Ordering::Greater) {
                continue;
            }
            let ease = (on.num(i, Say::Style, 0.0), on.num(i, Say::Way, 0.0));
            if pose {
                let c = on.all(i, Say::CFrame).next().filter(|v| v.0 == LIST).map(|v| on.m.spans[v.1]).filter(|s| s[0] != NONE);
                let c = c.map_or(ID, |[from, len]| from_fn(|k| if k < len as usize { on.m.nums[from as usize + k] } else { f64::NAN }));
                joints.row(on.name(i))?.push(Key { t, v: ([c[0], c[1], c[2]], quat(&c)), ease });
            } else {
                controls.row(on.name(i))?.push(Key { t, v: on.num(i, Say::Value, 0.0), ease });
            }
        }
    }
    let marks: Vec<f64> = rising(marks.iter().copied()).into_iter().map(|i| marks[i]).collect();
    Ok(Tracks {
        joints: joints.rows.into_iter().map(|(n, k)| (n, Joint::Keys(Row::new(k)))).collect(),
        controls: controls.rows.into_iter().map(|(n, k)| (n, Control::Keys(Row::new(k)))).collect(),
        long: marks.last().copied().unwrap_or(0.0),
        marks,
    })
}
fn curves<'a>(on: &Scene<'a>, root: u32, most: usize) -> Result<Tracks<'a>, &'static str> {
    let (mut joints, mut controls, mut long) = (Named::<Option<Joint>>::new(most), Named::<Option<Curve>>::new(most), 0.0);
    for f in on.tree.within(&[root]).filter(|&i| on.is(i, "Folder")) {
        if on.name(f) == "FaceControls" {
            for &c in on.tree.kids(f).iter().filter(|&&c| on.is(c, "FloatCurve")) {
                if let Some(curve) = on.curve(c, &mut long) {
                    *controls.row(on.name(c))? = Some(curve);
                }
            }
            continue;
        }
        let (place, turn) = (on.kid(f, "Position", "Vector3Curve"), on.kid(f, "Rotation", ""));
        if place.is_none() && turn.is_none() {
            continue;
        }
        let mut three = |i: Option<u32>| ["X", "Y", "Z"].map(|n| i.and_then(|i| on.kid(i, n, "FloatCurve")).and_then(|c| on.curve(c, &mut long)));
        let place = three(place);
        let angles = turn.filter(|&i| on.is(i, "EulerRotationCurve")).map(|i| {
            let order = on.num(i, Say::Order, 0.0);
            let orders = [[0, 1, 2], [0, 2, 1], [1, 2, 0], [1, 0, 2], [2, 0, 1], [2, 1, 0]];
            (three(Some(i)), orders.into_iter().zip(0..).find(|&(_, n)| f64::from(n) == order).map_or(orders[0], |(o, _)| o))
        });
        // shortcut: turns between rotation keys go at even speed, their slopes are not used; no such file was found to check them with
        let keys = turn.filter(|&i| on.is(i, "RotationCurve")).map_or_else(Vec::new, |i| on.knots(i, 4));
        long = long.max(keys.last().map_or(0.0, |k| k.t));
        let keys: Vec<_> = keys.into_iter().map(|k| Key { t: k.t, v: k.v, ease: (f64::from(u8::from(k.how == 0)), 0.0) }).collect();
        *joints.row(on.name(f))? = Some(Joint::Curves { place, angles, turn: (!keys.is_empty()).then(|| Row::new(keys)) });
    }
    Ok(Tracks {
        joints: joints.rows.into_iter().filter_map(|(n, j)| Some((n, j?))).collect(),
        controls: controls.rows.into_iter().filter_map(|(n, c)| Some((n, Control::Curve(c?)))).collect(),
        marks: vec![],
        long,
    })
}

/// The movement in a file as tables. Takes the file, or the six lists of a model. `first` 1: a file that names another one (an emote) counts as having none. The others are the limits of caps.ts.
/// Gives nothing when there is none, else: the names of the joints and the controls one after the other, where each ends, the table (per step, per joint: x y z and the turn as x y z w), the face (per
/// step, per control), the moments of the keyframes, and: steps per second, steps, joints, seconds, hip height of the body it was made on, whether it also moves an arm that holds something.
#[expect(clippy::too_many_arguments, reason = "each limit of caps.ts by itself")]
pub fn clip(given: &mut Given, first: f64, bytes: f64, objects: f64, values: f64, depth: f64, joints: f64, rows: f64, far: f64) -> Done {
    let m = if given.many() > 1 {
        Model::given(given)
    } else {
        Model::read(&given.u8s(), &Caps { bytes: bytes as usize, objects: objects as usize, values: values as usize, depth: depth as usize })?
    };
    let on = Scene::new(&m);
    let find = |classes: &[&str]| on.tree.within(on.tree.roots()).find(|&i| classes.iter().any(|c| on.is(i, c)));
    let Some(root) = find(&["KeyframeSequence", "CurveAnimation"]).filter(|_| first == 0.0 || find(&["Animation"]).is_none()) else { return Ok(vec![]) };
    let read = if on.is(root, "CurveAnimation") { curves } else { keyframes };
    let mut all = read(&on, root, joints as usize)?;
    let long = all.long.min(MOST);
    let rate = if long > LONG { COARSE } else { FINE };
    let (steps, (many, faces)) = ((long * rate + 1e-6).floor() + 1.0, (all.joints.len(), all.controls.len()));
    if steps * (many + faces) as f64 > rows || steps <= 0.0 {
        return Err(MUCH);
    }
    let (steps, mut table, mut face) = (steps as usize, vec![0f32; steps as usize * many * 7], vec![0f32; steps as usize * faces]);
    for (j, (_, joint)) in all.joints.iter_mut().enumerate() {
        for (s, out) in table.chunks_exact_mut(many * 7).enumerate() {
            let (p, q) = joint.at(s as f64 / rate);
            p.iter().chain(&q).zip(&mut out[j * 7..]).for_each(|(v, out)| *out = *v as f32);
        }
    }
    for (j, (_, control)) in all.controls.iter_mut().enumerate() {
        for (s, out) in face.chunks_exact_mut(faces).enumerate() {
            let t = s as f64 / rate;
            out[j] = match control {
                Control::Keys(row) => row.at(t, |a, b, k| a + (b - a) * k),
                Control::Curve(curve) => curve.at(t),
            } as f32;
        }
    }
    // one wrong number and the whole file is broken: the figure would fly apart
    if !table.iter().chain(&face).all(|v| f64::from(v.abs()) <= far) {
        return Err("Broken animation: a place too far away");
    }
    let (hip, strong) = (on.num(root, Say::Hip, 2.0), on.num(root, Say::Priority, 2.0) % 1000.0 > 0.0);
    let hip = if hip > 0.2 && hip < 20.0 { hip } else { 2.0 };
    let (mut names, mut ends) = (vec![], vec![]);
    for name in all.joints.iter().map(|j| &j.0).chain(all.controls.iter().map(|c| &c.0)) {
        names.extend(name.as_bytes());
        ends.push(names.len() as u32);
    }
    let rest = vec![rate, steps as f64, many as f64, long, hip, f64::from(u8::from(strong))];
    Ok(vec![Data::U8(names), Data::U32(ends), Data::F32(table), Data::F32(face), Data::F64(all.marks), Data::F64(rest)])
}
