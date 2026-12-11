// Jumping, air moves and firing, at the game's 30 ticks a second, from the numbers in the robo and weapon records
// (the extract folder's notes\n64-model.md: "Robo records and what the legs do", "Weapon records").
//
// From the game code: the jump (held for up to Jump time ticks toward Jump power units of height), gravity, the air
// dash and air jump with their start-up, count, speed, angle and recovery, and for guns the burst (rounds, bullets
// per round, interval), the spread angles, the three flight stages (frames, speed, turn rates toward the target),
// the hit size and the bullet's two colours.
// Stand-ins, because that part of the game is not decoded: the shapes of bullets, bombs and blasts (the game draws
// its own), the bomb's arc (a plain lob at the record's speed), how pods travel (straight along the floor at the
// record's speed), the size of a landing's impact, the target, and one world unit taken as ten model units.
import * as THREE from 'three';

const TICK = 1 / 30;
const UP = new THREE.Vector3(0, 1, 0);
const TARGET_DISTANCE = 600, TARGET_RADIUS = 40, TARGET_HEIGHT = 45;   // world units
const track = (x, t) => {
  if (!Array.isArray(x)) return x;
  if (t <= x[0][0]) return x[0][1];
  for (let i = 1; i < x.length; i++) if (t <= x[i][0]) {
    const [f0, v0] = x[i - 1], [f1, v1] = x[i];
    return v0 + (v1 - v0) * (t - f0) / (f1 - f0);
  }
  return x[x.length - 1][1];
};
/** One flame at a BOOST point: local +Y runs along the point's direction, as the game builds it. */
function flame(node, jet) {
  const group = new THREE.Group();
  group.userData.jet = true;      // kept out of the camera framing
  const d = new THREE.Vector3().fromArray(node.userData.dir || [0, -1, 0]).normalize();
  const z = new THREE.Vector3(1, 0, 0).cross(d);
  if (z.lengthSq() < 1e-6) z.set(0, 0, 1);
  z.normalize();
  group.matrix.makeBasis(d.clone().cross(z), d, z);
  group.matrixAutoUpdate = false;
  const meshes = jet.meshes.map(m => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(m.col.map(c => c / 255), 4));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(m.uv, 2));
    g.setIndex(m.tris);
    let map = null;
    if (m.tex) {
      map = new THREE.DataTexture(Uint8Array.from(atob(m.tex), c => c.charCodeAt(0)), m.w, m.h, THREE.RGBAFormat);
      map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
      map.magFilter = THREE.LinearFilter; map.colorSpace = THREE.SRGBColorSpace; map.needsUpdate = true;
    }
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map, vertexColors: true, transparent: true,
      depthWrite: false, side: THREE.DoubleSide, fog: false }));
    mesh.matrixAutoUpdate = false; mesh.frustumCulled = false; mesh.userData.tracks = m.tracks;
    group.add(mesh);
    return mesh;
  });
  node.add(group);
  return { group, meshes };
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
/** Tracks 0-2 scale the three axes, 3-5 and 6-8 are two of them (the third their cross product), 9-11 the offset
 *  (x 0.2), 14 the fade. */
function pose(mesh, t) {
  const k = mesh.userData.tracks, v = i => track(k[i], t);
  _a.set(v(3), v(4), v(5)); _b.set(v(6), v(7), v(8)); _c.crossVectors(_a, _b);
  mesh.matrix.makeBasis(_c.multiplyScalar(v(0)), _a.multiplyScalar(v(1)), _b.multiplyScalar(v(2)));
  mesh.matrix.setPosition(v(9) * 0.2, v(10) * 0.2, v(11) * 0.2);
  mesh.material.opacity = 1 - v(14);
}
const col = c => new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace);

export class Battle {
  /** ctx: scene, rig, unit() scene units per world unit, numbers() the robo's numbers by name (legs applied),
   *  part(kind) the equipped item, point(kind, name) a named point's scene position or null,
   *  podNodes() the pod pieces, pose(key | null, frame), say(text) */
  constructor(ctx) {
    this.ctx = ctx;
    this.group = new THREE.Group();
    ctx.scene.add(this.group);
    this.pos = new THREE.Vector3();          // world units from where the robo stood; y is height
    this.vel = new THREE.Vector3();
    this.state = 'ground';
    this.held = false; this.edge = false;
    this.acc = 0;
    this.shots = []; this.blasts = []; this.queue = [];
    this.firing = null;
    this.target = null;
    this.flash = 0;
    this.tpos = new THREE.Vector3(0, TARGET_HEIGHT, TARGET_DISTANCE);
  }

  get active() { return this.state !== 'ground' || this.shots.length || this.blasts.length || this.queue.length || !!this.firing; }
  get airborne() { return this.state !== 'ground' && this.state !== 'land'; }
  u() { return this.ctx.unit(); }
  scenePos(w) { return w.clone().multiplyScalar(this.u()); }
  roboPos() { return this.pos.clone(); }
  targetPos() { return this.tpos.clone(); }
  /** The target stands where it was put; a shot from somewhere it no longer suits (behind it, too near, too far)
   *  puts it back the usual distance ahead of the robo. */
  aim() {
    if (!this.target || !this.target.visible || this.settled) this.retarget();
    this.showTarget();
  }
  /** On the floor with nothing in flight. */
  get settled() { return this.state === 'ground' && !this.firing && !this.shots.length && !this.blasts.length && !this.queue.length; }
  retarget() { this.tpos.set(this.pos.x, TARGET_HEIGHT, this.pos.z + TARGET_DISTANCE); }

  showTarget() {
    if (!this.target) {
      const g = new THREE.CapsuleGeometry(TARGET_RADIUS, TARGET_HEIGHT * 2 - TARGET_RADIUS * 2 + 20, 4, 12);
      this.target = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x19e0d2, wireframe: true, transparent: true, opacity: 0.55 }));
      this.group.add(this.target);
    }
    this.target.visible = true;
    this.target.scale.setScalar(this.u());
    this.target.position.copy(this.scenePos(this.targetPos()));
  }

  reset() {
    this.vel.set(0, 0, 0); this.pos.y = 0;
    this.state = 'ground'; this.firing = null; this.queue = [];
    for (const s of this.shots) this.drop(s);
    for (const b of this.blasts) this.group.remove(b.mesh);
    this.shots = []; this.blasts = [];
    if (this.target) this.target.visible = false;
    this.ctx.pose(null);
    this.ctx.say('');
    this.place();
  }

  place() { this.ctx.rig.position.copy(this.scenePos(this.pos)); }

  press() { if (!this.held) this.edge = true; this.held = true; }
  release() { this.held = false; }

  update(dt) {
    this.acc = Math.min(this.acc + dt, 0.25);
    while (this.acc >= TICK) { this.tick(); this.acc -= TICK; }
  }

  tick() {
    this.move();
    this.burst();
    for (const q of this.queue) q.wait--;
    for (const q of this.queue.filter(x => x.wait <= 0)) q.run();
    this.queue = this.queue.filter(x => x.wait > 0);
    this.shots = this.shots.filter(s => this.fly(s));
    this.blasts = this.blasts.filter(b => this.grow(b));
    // the target keeps its place ahead of the robo: it holds while the robo is in the air, landing or attacking,
    // and steps back in front once everything has settled
    if (this.target && this.target.visible && this.settled && this.tpos.z - this.pos.z !== TARGET_DISTANCE) { this.retarget(); this.showTarget(); }
    if (this.shove && this.shove.left-- > 0) { this.tpos.addScaledVector(this.shove.dir, this.shove.step); this.showTarget(); }
    this.jets();
    if (this.target && this.flash > 0) { this.flash--; this.target.material.color.set(this.flash ? 0xffffff : 0x19e0d2); }
    this.place();
  }

  // ---- movement --------------------------------------------------------------------------------------
  move() {
    const F = this.ctx.numbers();
    if (!F) return;
    const g = 0.006 * F['Gravity'];                          // 200 x 0.3 x 0.01 x 0.01 per gravity point
    const edge = this.edge; this.edge = false;
    const jumper = 'Air jumps' in F;
    if (this.state === 'ground') {
      if (!edge) return;
      this.H = F['Jump time'];
      this.count = jumper ? F['Air jumps'] : F['Air dashes'];
      this.state = 'air'; this.t = 0; this.extra = 0;
      this.peak = 0;
    } else if (this.state === 'air') {
      this.t++;
      if (this.H > 0) {
        if (this.held) { this.boost = 2; this.H--; const n = F['Jump time']; this.vel.y += 0.5 * (g * n + Math.sqrt(n * n * g * g + 8 * g * F['Jump power'])) / n; }
        else this.H = 0;
      }
      if (edge && this.count > 0) {
        this.count--;
        this.E = this.E0 = F['Air delay'];
        this.vel.set(0, 0, 0);
        this.state = jumper ? 'airjump' : 'dash';
        this.H = jumper ? 0 : F['Dash time'];
        this.extra = F['Air recovery'];
      } else {
        this.vel.y -= g;
        this.ctx.pose('jump', this.t);
      }
    } else if (this.state === 'airjump') {
      this.ctx.pose('double_jump', 10 * (this.E0 - this.E) / Math.max(1, this.E0));
      if (this.E-- <= 0) { this.vel.set(0, Math.sqrt(2 * g * F['Air jump height']), 0); this.state = 'air'; this.t = 0; this.boost = 8; }
    } else if (this.state === 'dash') {
      this.ctx.pose('air_dash', 8.9);
      if (this.E > 0) { this.E--; this.vel.set(0, 0, 0); }
      else if (this.H-- > 0) {
        const a = THREE.MathUtils.degToRad(F['Dash angle']), v = 0.1 * F['Dash speed'];
        this.vel.set(0, Math.sin(a) * v, Math.cos(a) * v);
        this.boost = 2;
      } else { this.state = 'air'; this.t = 20; this.vel.set(0, 0, 0); }
    } else if (this.state === 'charge') {
      this.chargeTick();
      if (this.state === 'charge') { this.pos.add(this.vel); if (this.pos.y < 0) this.pos.y = 0; }
      return;
    } else if (this.state === 'land') {
      this.ctx.pose(this.landKey, 18.9 * (this.E0 - this.E) / this.E0);
      if (this.E-- <= 0) { this.state = 'ground'; this.ctx.pose(null); }
      return;
    }
    this.pos.add(this.vel);
    this.peak = Math.max(this.peak || 0, this.pos.y);
    if (this.airborne && this.pos.y <= 0 && this.vel.y < 0) {
      // stand-in: the impact grows with the fall, full from the robo's own full jump
      const impact = THREE.MathUtils.clamp(Math.sqrt(this.peak / Math.max(1, F['Jump power'])), 0, 1);
      const lock = Math.trunc(F['Landing'] * impact + this.extra);
      this.pos.y = 0; this.vel.set(0, 0, 0);
      this.landKey = this.count > 0 ? 'land' : 'land_long';
      this.E = this.E0 = lock;
      this.state = lock > 0 ? 'land' : 'ground';
      if (!lock) this.ctx.pose(null);
    }
  }

  // ---- charge attack ---------------------------------------------------------------------------------
  // From the game (robo update 0x801E2340, 0x801E2F74), three phases, each playing 20 frames of the body's own
  // attack motion: wind-up (its frames at the wind-up speed), attack (its frames at the attack speed and climb
  // angle, turning toward the target; a touch hits for a power that fades from the first to the second number over
  // the attack, always knocks down, and stops the robo for 3 frames), recovery (its frames at the recovery speed,
  // sinking). The jets fire during the attack. Stand-in: the touch distance (the game adds the two robos' radii).
  charge() {
    const c = this.ctx.charge();
    if (!c || this.state === 'charge' || this.state === 'land') return false;
    this.aim();
    // viewer choice: a charge is a close-range move, so a target it could not reach steps in to 80% of its reach
    const e = THREE.MathUtils.degToRad(c.elevation), run = c.frames * c.speed * Math.cos(e);
    // (a rising attack is met early, before it has climbed over the target)
    const near = Math.max(TARGET_RADIUS + 60, c.windup * c.windup_speed + Math.min(0.6 * run, e > 0.05 ? 30 / Math.tan(e) : run) + 60);
    if (this.tpos.z - this.pos.z > near) { this.tpos.set(this.pos.x, TARGET_HEIGHT, this.pos.z + near); this.showTarget(); }
    this.firing = null;
    this.state = 'charge'; this.c = c; this.phase = 0; this.T = this.T0 = c.windup; this.stop = 0; this.struckBy = false;
    this.ctx.say(`${c.name}: power ${c.power[0] === c.power[1] ? c.power[0] : c.power[0] + ' fading to ' + c.power[1]}`);
    return true;
  }
  chargeTick() {
    const c = this.c, done = () => (this.T0 - this.T) / Math.max(1, this.T0);
    const to = this.targetPos().sub(this.pos).setY(0), ahead = to.clone().normalize();
    if (this.phase === 0) {
      this.ctx.pose('attack', 20 * done());
      this.vel.copy(ahead).multiplyScalar(c.windup_speed);
      if (this.T <= 0) { this.phase = 1; this.T = this.T0 = c.frames; } else this.T--;
    } else if (this.phase === 1) {
      this.T--;
      if (this.T <= 0) { this.phase = 2; this.T = this.T0 = this.struckBy ? this.rest : c.recover[1]; return; }
      this.ctx.pose('attack', 20 + 20 * done());
      this.boost = 2;
      if (this.stop > 0) { this.stop--; this.vel.set(0, 0, 0); }
      else this.vel.set(ahead.x, Math.tan(THREE.MathUtils.degToRad(c.elevation)), ahead.z).normalize().multiplyScalar(c.speed);
      const t = this.targetPos();
      if (!this.struckBy && Math.hypot(t.x - this.pos.x, t.y - (this.pos.y + 50), t.z - this.pos.z) < TARGET_RADIUS + 50) {
        const f = this.T / this.T0;
        this.struckBy = true; this.stop = 3; this.flash = 6;
        this.shove = { left: 8, step: (this.T * c.speed * Math.cos(THREE.MathUtils.degToRad(c.elevation)) + 60) / 8, dir: ahead.clone() };   // stand-in for the knock-down: the target is driven clear of the rest of the rush
        this.rest = Math.trunc(c.recover[1] + (c.recover[0] - c.recover[1]) * f);
        this.ctx.say(`Hit: attack ${Math.trunc(c.power[1] + (c.power[0] - c.power[1]) * f)}, knocks down`);
      }
    } else {
      this.ctx.pose('attack', 40 + 20 * done());
      this.vel.copy(ahead).multiplyScalar(c.recover_speed).setY(-c.fall);
      if (this.T <= 0) {
        this.vel.set(0, 0, 0);
        if (this.pos.y > 0) { this.state = 'air'; this.t = 20; this.H = 0; this.count = this.count || 0; this.extra = this.extra || 0; }
        else { this.state = 'ground'; this.ctx.pose(null); }
      } else this.T--;
    }
  }

  // ---- jet flames ------------------------------------------------------------------------------------
  // Each set of legs has its own flame (index.jets): two or three small meshes with a 16 x 16 texture and 20
  // keyframe tracks over 30 frames, drawn at every BOOST point of the legs along the point's direction. From the
  // game (0x801EF720): the flame has a level that runs to 1 while the jets fire and back to 0; frames 0-10 play as
  // it rises, 10-19 loop while it holds, 20-30 play as it falls. Inferred: the level moves 0.1 a tick, and which
  // moves fire the jets (here the held jump, the air jump and the air dash).
  jets() {
    const nodes = this.ctx.jetNodes(), jet = this.ctx.jet();
    if (nodes[0] !== this.jetAt || jet !== this.jetOf) {
      for (const f of this.flames || []) f.group.removeFromParent();
      this.flames = jet ? nodes.map(n => flame(n, jet)) : [];
      this.jetAt = nodes[0]; this.jetOf = jet;
    }
    const on = this.boost > 0 ? 1 : 0;
    if (this.boost > 0) this.boost--;
    const was = this.level || 0;
    this.level = on > was ? Math.min(1, was + 0.1) : Math.max(0, was - 0.1);
    this.jetTick = (this.jetTick || 0) + 1;
    const L = this.level, t = L === on ? 10 + this.jetTick % 10 : on > L ? L * 10 : 30 - L * 10;
    for (const f of this.flames) {
      f.group.visible = L > 0.05;
      if (f.group.visible) for (const m of f.meshes) pose(m, t);
    }
  }

  // ---- gun -------------------------------------------------------------------------------------------
  fire() {
    const gun = this.ctx.part('gun');
    if (this.state === 'charge') return false;
    if (!gun || !gun.fire || this.firing) return false;
    const block = this.airborne ? gun.fire.air : gun.fire.ground;
    if (!block.stages.length) return false;
    this.aim();
    this.firing = { gun, block, round: 0, wait: 0, t: 0, air: this.airborne };
    this.ctx.say(`${gun.name}: ${block.rounds} x ${block.per}, attack ${block.stages[0].attack}` + (this.airborne ? ' (air version)' : ''));
    return true;
  }

  burst() {
    const f = this.firing;
    if (!f) return;
    if (!this.airborne || f.air) this.ctx.pose(f.air ? 'gun_jump' : 'gun', f.t);
    f.t++;
    if (f.round < f.block.rounds) {
      if (f.wait-- <= 0) { this.round(f); f.round++; f.wait = f.block.interval - 1; }
    } else if (f.t > f.block.rounds * f.block.interval + 12) {
      this.firing = null;
      if (!this.airborne) this.ctx.pose(null);
    }
  }

  round(f) {
    const b = f.block, k = 1 / this.u();
    const from = (this.ctx.point('gun', 'NSHOT') || this.ctx.rig.position.clone().add(new THREE.Vector3(0, 60 * this.u(), 0))).multiplyScalar(k);
    const aim = this.targetPos().sub(from).normalize();
    const side = new THREE.Vector3().crossVectors(UP, aim).normalize();
    for (let i = 0; i < b.per; i++) {
      // (i x step - start) degrees, about the up axis or the side axis, then the record's random scatter on both
      const a = THREE.MathUtils.degToRad(i * b.step - b.start);
      const dir = aim.clone();
      if (b.yaw) dir.applyAxisAngle(UP, -a); else dir.applyAxisAngle(side, -a);
      const sc = () => THREE.MathUtils.degToRad((Math.random() * 2 - 1) * b.scatter);
      dir.applyAxisAngle(side, sc()).applyAxisAngle(UP, sc());
      this.shots.push(this.bullet(f.gun, b, from.clone(), dir));
    }
  }

  bullet(gun, block, pos, dir) {
    const r = block.stages[0].size * 0.16 * this.u();
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8),
      new THREE.MeshBasicMaterial({ color: col(gun.fire.core), transparent: true, opacity: gun.fire.alpha / 255 }));
    const halo = new THREE.Mesh(new THREE.SphereGeometry(1.7, 10, 8),
      new THREE.MeshBasicMaterial({ color: col(gun.fire.glow), transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
    mesh.add(halo);
    mesh.scale.set(r, r, r * 3);
    const trail = new THREE.Line(new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: col(gun.fire.glow), transparent: true, opacity: 0.8 }));
    trail.frustumCulled = false;
    this.group.add(mesh, trail);
    return { kind: 'bullet', gun, block, pos, dir, stage: 0, f: 0, mesh, trail, path: [pos.clone()] };
  }

  fly(s) {
    if (s.kind === 'bomb') return this.lob(s);
    if (s.kind === 'pod') return this.crawl(s);
    let st = s.block.stages[s.stage];
    if (s.f >= st.frames) {
      s.stage++; s.f = 0;
      st = s.block.stages[s.stage];
      if (!st) { this.drop(s); return false; }
    }
    s.f++;
    // homing: turn toward the target by at most the stage's rate, sideways and up-down separately
    const to = this.targetPos().sub(s.pos).normalize();
    if ((st.turn[0] || st.turn[1]) && (!s.gun.fire.front_only || to.dot(s.dir) > 0)) {
      const yaw = v => Math.atan2(v.x, v.z), pitch = v => Math.asin(THREE.MathUtils.clamp(v.y, -1, 1));
      let dy = yaw(to) - yaw(s.dir);
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      const y = yaw(s.dir) + THREE.MathUtils.clamp(dy, -st.turn[0], st.turn[0]);
      const p = pitch(s.dir) + THREE.MathUtils.clamp(pitch(to) - pitch(s.dir), -st.turn[1], st.turn[1]);
      s.dir.set(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p));
    }
    s.pos.addScaledVector(s.dir, st.speed);
    s.path.push(s.pos.clone());
    if (s.path.length > Math.max(4, st.trail)) s.path.shift();
    s.mesh.position.copy(this.scenePos(s.pos));
    s.mesh.lookAt(this.scenePos(s.pos.clone().add(s.dir)));
    s.trail.geometry.setFromPoints(s.path.map(p => this.scenePos(p)));
    const hit = s.pos.distanceTo(this.targetPos()) < st.size + TARGET_RADIUS;
    if (hit) this.struck(st.attack, s.pos, st.size);
    if (hit || s.pos.y < -5) { this.drop(s); return false; }
    return true;
  }

  drop(s) { this.group.remove(s.mesh); if (s.trail) this.group.remove(s.trail); }

  struck(attack, at, size) {
    this.flash = 4;
    this.ctx.say(`Hit: attack ${attack}`);
    this.blast({ pos: at.clone(), radius: [size, size * 1.3], grow: 3, hold: 3, color: 0xffe9a0 });
  }

  // ---- bomb ------------------------------------------------------------------------------------------
  bomb() {
    const part = this.ctx.part('bomb');
    if (this.state === 'charge') return false;
    if (!part || !part.fire) return false;
    const b = this.airborne ? part.fire.air : part.fire.ground;
    if (!b.speed) return false;
    this.aim();
    if (!this.airborne) this.poseOnce('bomb', 24);
    const k = 1 / this.u();
    const from = (this.ctx.point('bomb', 'NSHOT') || this.ctx.point('bomb', 'SHOT') || this.ctx.rig.position.clone().add(new THREE.Vector3(0, 60 * this.u(), 0))).multiplyScalar(k);
    // From the game (launch 0x801EBB10, flight 0x801E9D34): each bomb aims at a point offset from the target (side,
    // forward) and takes distance / speed ticks along the straight line to it, bowed by sin(pi t) x distance x 0.003
    // x arch upward and x curve sideways; past the end it keeps its last heading at the same speed. Standard bombs
    // arch 100, Straight bombs 0. Inferred: the aim point is the target's middle.
    const aimAt = this.targetPos();
    const fwd = aimAt.clone().sub(from).setY(0).normalize(), sideways = fwd.clone().applyAxisAngle(UP, Math.PI / 2);
    for (const [side, forward, arch, curve] of b.paths || [[0, 0, 100, 0]]) {
      const to = aimAt.clone().addScaledVector(sideways, side).addScaledVector(fwd, forward);
      const D = to.clone().sub(from), dist = D.length();
      D.normalize();
      const c0 = UP.clone().cross(D).normalize(), up = D.clone().cross(c0);
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(9 * this.u(), 10, 8), new THREE.MeshLambertMaterial({ color: 0x30343c }));
      this.group.add(mesh);
      this.shots.push({ kind: 'bomb', b, from: from.clone(), pos: from.clone(), D, c0, up, dist, arch, curve, n: 0,
        total: Math.max(1, Math.trunc(dist / b.speed)), dir: D.clone(), mesh, fuse: b.fuse });
    }
    this.ctx.say(`${part.name}: attack ${b.attack}, blast ${b.radius[0]} to ${b.radius[1]}` + (this.airborne ? ' (air version)' : ''));
    return true;
  }

  lob(s) {
    if (!s.landed) {
      const prev = s.pos.clone();
      if (s.n < s.total) {
        s.n++;
        const bow = Math.sin(Math.PI * s.n / s.total) * s.dist * 0.003;
        s.pos.copy(s.from).addScaledVector(s.D, s.n * s.dist / s.total).addScaledVector(s.up, s.arch * bow).addScaledVector(s.c0, s.curve * bow);
        s.dir.copy(s.pos).sub(prev).normalize();
      } else s.pos.addScaledVector(s.dir, s.b.speed);
      const t = this.targetPos();
      const touch = Math.hypot(s.pos.x - t.x, s.pos.z - t.z) < TARGET_RADIUS + 9 && s.pos.y < TARGET_HEIGHT * 2 + 9;   // stand-in for the game's hit test
      if (s.pos.y <= 0) { s.pos.y = 0; s.landed = true; }
      if (touch || s.n > s.total + 90) { s.landed = true; s.fuse = 0; }
    }
    if (s.landed && s.fuse-- <= 0) {
      this.blast({ pos: s.pos.clone(), radius: s.b.radius, grow: s.b.grow, hold: s.b.hold, height: s.b.height, attack: s.b.attack });
      this.drop(s);
      return false;
    }
    s.mesh.position.copy(this.scenePos(s.pos));
    return true;
  }

  // ---- pod -------------------------------------------------------------------------------------------
  pod() {
    const part = this.ctx.part('pod');
    if (this.state === 'charge') return false;
    if (!part || !part.fire) return false;
    this.aim();
    const nodes = this.ctx.podNodes();
    const p = part.fire, k = 1 / this.u(), air = this.airborne ? 1 : 0;
    // From the game (launch 0x801ED730, update 0x801EC65C). A press sends `per` pods while fewer than `count` are
    // out, fanned by `spread` degrees. Each flies `frames` ticks at the launch speed and elevation, then cruises:
    // it turns a share of the angle to the target every tick, rides a spring toward its hover height, and starts
    // tracking (other speed, turn rate and hover height, after a pause) while the target is inside its range and
    // cone. It blows up inside the fuse distance, when its life runs out, or outside the arena.
    const out = this.shots.filter(s => s.kind === 'pod').length;
    if (out >= p.count) { this.ctx.say(`${part.name}: ${p.count} already out`); return false; }
    const aim = this.targetPos().sub(this.pos).setY(0).normalize();
    for (let i = 0; i < p.per; i++) {
      const src = nodes[(out + i) % Math.max(1, nodes.length)];
      const mesh = src ? src.clone(true) : new THREE.Mesh(new THREE.SphereGeometry(12 * this.u(), 8, 6), new THREE.MeshLambertMaterial({ color: 0x8a8f99 }));
      const at = new THREE.Vector3();
      if (src) { src.getWorldPosition(at); src.getWorldQuaternion(mesh.quaternion); src.getWorldScale(mesh.scale); mesh.matrixAutoUpdate = true; }
      else at.copy(this.ctx.rig.position).add(new THREE.Vector3(0, 70 * this.u(), 0));
      this.group.add(mesh);
      const face = aim.clone();
      if (p.per >= 2) face.applyAxisAngle(UP, THREE.MathUtils.degToRad(Math.trunc((0.5 - 2 * i / p.per) * p.spread)));   // the game's own fan
      const vel = new THREE.Vector3(face.x, Math.tan(THREE.MathUtils.degToRad(p.elevation[air])), face.z).normalize().multiplyScalar(p.launch[air]);
      this.shots.push({ kind: 'pod', p, pos: at.multiplyScalar(k), vel, face, mesh, wait: p.frames[air], life: p.life,
        track: 0, pause: 0, yaw0: Math.atan2(face.x, face.z), q0: mesh.quaternion.clone() });
    }
    this.ctx.say(`${part.name}: ${p.per} sent (${p.count} at most), attack ${p.attack}, blast ${p.radius[0]} to ${p.radius[1]}`);
    return true;
  }

  crawl(s) {
    const p = s.p, t = this.targetPos();
    let boom = false;
    if (s.wait > 0) { s.wait--; s.pos.add(s.vel); }
    else {
      const to = t.clone().sub(s.pos).setY(0), dist = to.length();
      const seen = dist < p.range && THREE.MathUtils.radToDeg(to.angleTo(s.face)) < p.cone;
      if (seen && !s.track) s.pause = p.pause;
      s.track = seen ? 1 : 0;
      const side = UP.clone().cross(s.face);
      s.face.applyAxisAngle(UP, Math.atan2(side.dot(to), s.face.dot(to)) * 0.001 * p.turn[s.track]).setY(0).normalize();
      if (s.pause > 0) { s.pause--; s.vel.set(0, 0, 0); }
      else { const v = p.speeds[s.track]; s.vel.x = s.face.x * v; s.vel.z = s.face.z * v; }
      s.vel.y -= 0.3;
      s.pos.add(s.vel);
      const d = t.clone().sub(s.pos);
      if (d.x * d.x + d.z * d.z < p.fuse[0] * p.fuse[0] && Math.abs(d.y) < p.fuse[1]) boom = true;
      if (--s.life <= 0) boom = true;
    }
    // the floor: a pod rides 60 above it, and once launched springs toward its hover height
    if (s.pos.y < 70) s.pos.y = 60;
    if (s.wait <= 0) { s.vel.y += (p.hover[s.track] + 60 - s.pos.y) * 0.01; s.vel.y *= 0.9; }
    if (Math.abs(s.pos.x - this.pos.x) > 1500 || Math.abs(s.pos.z - this.pos.z) > 1500 || Math.abs(s.pos.y) > 2000) boom = true;   // the arena's edge, measured here from the robo
    s.mesh.position.copy(this.scenePos(s.pos));
    s.mesh.quaternion.copy(s.q0).premultiply(new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(s.face.x, s.face.z) - s.yaw0));
    if (boom) {
      this.blast({ pos: s.pos.clone(), radius: p.radius, grow: p.grow, hold: p.hold, height: p.height, attack: p.attack });
      this.drop(s);
      return false;
    }
    return true;
  }

  // ---- blasts ----------------------------------------------------------------------------------------
  /** radius[0] at the end of the grow frames, radius[1] at the end of the hold frames; height over 100 is a column. */
  blast(o) {
    const column = (o.height || 0) > 100;
    const geo = column ? new THREE.CylinderGeometry(1, 1, 1, 20, 1, true) : new THREE.SphereGeometry(1, 20, 14);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: o.color || 0xff8a2a, transparent: true, opacity: 0.55,
      depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    this.group.add(mesh);
    this.blasts.push({ ...o, column, mesh, f: 0, hit: false });
  }

  grow(b) {
    b.f++;
    const total = b.grow + b.hold;
    if (b.f > total) { this.group.remove(b.mesh); return false; }
    const r = b.f <= b.grow ? b.radius[0] * b.f / b.grow : b.radius[0] + (b.radius[1] - b.radius[0]) * (b.f - b.grow) / Math.max(1, b.hold);
    const u = this.u();
    if (b.column) { b.mesh.scale.set(r * u, b.height * u, r * u); b.mesh.position.copy(this.scenePos(b.pos)).add(new THREE.Vector3(0, b.height * u / 2, 0)); }
    else { b.mesh.scale.setScalar(r * u); b.mesh.position.copy(this.scenePos(b.pos)); }
    b.mesh.material.opacity = 0.55 * (1 - 0.6 * b.f / total);
    if (b.attack && !b.hit) {
      const t = this.targetPos(), flat = Math.hypot(t.x - b.pos.x, t.z - b.pos.z);
      const reach = b.column ? flat < r + TARGET_RADIUS : b.pos.distanceTo(t) < r + TARGET_RADIUS;
      if (reach) { b.hit = true; this.flash = 6; this.ctx.say(`Hit: attack ${b.attack}`); }
    }
    return true;
  }

  /** Play a motion once from its start (bomb throw), unless a jump or a burst is posing the robo. */
  poseOnce(key, frames) {
    for (let i = 0; i <= frames; i++) {
      this.queue.push({ wait: i + 1, run: () => {
        if (this.state !== 'ground' || this.firing) return;
        this.ctx.pose(i === frames ? null : key, i);
      } });
    }
  }
}
