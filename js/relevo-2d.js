export class Relevo2DSim {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.cols = options.cols || 320;
    this.cell = options.cell || 8;
    this.worldWidth = this.cols * this.cell;

    this.onTelemetry = options.onTelemetry || null;

    this.seed = options.seed || 1042;
    this.heights = new Float32Array(this.cols);
    this.oreVeins = [];
    this.waterLevel = 0;

    this.camX = 0;
    this.camY = 0;
    this.freePan = false;

    this.rainActive = false;
    this.erosionAccum = 0;
    this.quakeTimer = 0;

    this.roverX = this.worldWidth * 0.5;
    this.roverAngle = 0;
    this.wheelSpin = 0;
    this.moveDir = 0;

    this.debris = [];
    this.raindrops = [];

    this._lastTime = performance.now();
    this._rafId = null;

    this.resize();
    this.generateTerrain(this.seed);
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(window.innerWidth * dpr);
    this.canvas.height = Math.floor(window.innerHeight * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.waterLevel = window.innerHeight * 0.63;
  }

  _seededRand(n) {
    const x = Math.sin(n * 127.1 + this.seed * 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  _smoothNoise(x) {
    const i = Math.floor(x);
    const f = x - i;
    const u = f * f * (3 - 2 * f);
    const a = this._seededRand(i);
    const b = this._seededRand(i + 1);
    return a + (b - a) * u;
  }

  _fbm1D(x) {
    let val = 0;
    let amp = 0.55;
    let freq = 1;
    for (let o = 0; o < 4; o++) {
      val += this._smoothNoise(x * freq) * amp;
      freq *= 2.05;
      amp *= 0.48;
    }
    return val;
  }

  _clampCol(c) {
    return Math.max(0, Math.min(this.cols - 1, c));
  }

  getHeightAtX(worldX) {
    const exact = Math.max(0, Math.min(this.cols - 1.001, worldX / this.cell));
    const i0 = Math.floor(exact);
    const i1 = Math.min(this.cols - 1, i0 + 1);
    const frac = exact - i0;
    return this.heights[i0] + (this.heights[i1] - this.heights[i0]) * frac;
  }

  _generateOreVeins() {
    this.oreVeins = [];
    const types = [
      { name: 'Ferro', color: '#cbd5e1', depthOffset: 75 },
      { name: 'Cobre', color: '#fb923c', depthOffset: 105 },
      { name: 'Cristal', color: '#38bdf8', depthOffset: 145 }
    ];
    for (let i = 0; i < 48; i++) {
      const t = types[i % types.length];
      const col = Math.floor(this._seededRand(i * 19 + 7) * this.cols);
      this.oreVeins.push({
        x: col * this.cell,
        depthOffset: t.depthOffset + (this._seededRand(i * 31 + 3) - 0.5) * 24,
        radius: 7 + this._seededRand(i * 13) * 8,
        color: t.color,
        name: t.name
      });
    }
  }

  generateTerrain(newSeed) {
    this.seed = newSeed;
    this.debris = [];
    this.raindrops = [];
    this.quakeTimer = 0;

    const baseLine = window.innerHeight * 0.58;
    for (let i = 0; i < this.cols; i++) {
      const n = this._fbm1D(i * 0.035);
      const ridge = Math.pow(this._smoothNoise(i * 0.015 + 40), 2.1) * 170;
      this.heights[i] = baseLine - (n - 0.45) * 195 - ridge;
    }

    this._generateOreVeins();
    this.roverX = this.worldWidth * 0.5;
    this.camX = Math.max(0, this.roverX - window.innerWidth * 0.5);
    this.camY = 0;
  }

  setMoveDirection(dir) {
    this.moveDir = Math.max(-1, Math.min(1, dir));
  }

  panCamera(dx, dy) {
    this.camX -= dx;
    this.camY = Math.max(-140, Math.min(140, this.camY - dy));
  }

  setFreePan(active) {
    this.freePan = Boolean(active);
  }

  centerOnRover() {
    this.camX = Math.max(0, this.roverX - window.innerWidth * 0.5);
    this.camY = 0;
  }

  toggleRain() {
    this.rainActive = !this.rainActive;
    return this.rainActive;
  }

  triggerQuake() {
    this.quakeTimer = 1.4;
    const centerCol = this._clampCol(Math.floor(this.roverX / this.cell));
    const radius = 26;
    const sign = Math.random() < 0.5 ? -1 : 1;

    for (let i = -radius; i <= radius; i++) {
      const idx = centerCol + i;
      if (idx >= 0 && idx < this.cols) {
        const env = Math.cos((i / radius) * Math.PI * 0.5);
        const wave = Math.sin(i * 0.45) * 11 * env + sign * 8 * env;
        this.heights[idx] += wave;
      }
    }

    for (let p = 0; p < 18; p++) {
      const px = (centerCol + (Math.random() - 0.5) * radius) * this.cell;
      const py = this.getHeightAtX(px) - 3;
      this.debris.push({
        x: px,
        y: py,
        vx: (Math.random() - 0.5) * 160,
        vy: -90 - Math.random() * 150,
        size: 3 + Math.random() * 5,
        life: 0.9 + Math.random() * 0.4,
        color: Math.random() < 0.6 ? '#94a3b8' : '#78350f'
      });
    }
  }

  spawnCraterAt(worldX = this.roverX) {
    const centerCol = this._clampCol(Math.floor(worldX / this.cell));
    const radiusCols = 7;

    for (let i = -radiusCols; i <= radiusCols; i++) {
      const idx = centerCol + i;
      if (idx >= 0 && idx < this.cols) {
        const factor = 1 - Math.abs(i) / (radiusCols + 1);
        const depth = Math.cos(factor * Math.PI * 0.5) * 62;
        this.heights[idx] += depth;
      }
    }

    const surfaceY = this.heights[centerCol];
    for (let p = 0; p < 26; p++) {
      const ang = -Math.PI * (0.15 + Math.random() * 0.7);
      const spd = 130 + Math.random() * 270;
      const vein = this.oreVeins[p % this.oreVeins.length];
      this.debris.push({
        x: worldX + (Math.random() - 0.5) * 24,
        y: surfaceY - 4,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 65,
        size: 4 + Math.random() * 6,
        life: 1.15 + Math.random() * 0.5,
        color: p % 4 === 0 ? vein.color : (Math.random() < 0.5 ? '#64748b' : '#92400e')
      });
    }
  }

  _stepRainAndErosion(dt) {
    const w = window.innerWidth;
    const h = window.innerHeight;

    if (this.rainActive) {
      for (let i = 0; i < 8; i++) {
        this.raindrops.push({
          x: Math.random() * (w + 120) - 60,
          y: -15,
          vx: -45,
          vy: 560 + Math.random() * 180,
          len: 10 + Math.random() * 8
        });
      }

      this.erosionAccum += dt;
      if (this.erosionAccum >= 0.06) {
        this.erosionAccum = 0;
        const nextH = new Float32Array(this.heights);
        for (let i = 1; i < this.cols - 1; i++) {
          const diffL = this.heights[i] - this.heights[i - 1];
          const diffR = this.heights[i] - this.heights[i + 1];
          if (diffL < -1.2) {
            nextH[i] += 0.25;
            nextH[i - 1] -= 0.12;
          }
          if (diffR < -1.2) {
            nextH[i] += 0.25;
            nextH[i + 1] -= 0.12;
          }
        }
        this.heights = nextH;
      }
    }

    for (let i = this.raindrops.length - 1; i >= 0; i--) {
      const d = this.raindrops[i];
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      if (d.y > h + 20) this.raindrops.splice(i, 1);
    }
  }

  step(dt) {
    let shakeX = 0;
    let shakeY = 0;
    if (this.quakeTimer > 0) {
      this.quakeTimer = Math.max(0, this.quakeTimer - dt);
      const mag = (this.quakeTimer / 1.4) * 9;
      shakeX = (Math.random() - 0.5) * mag * 2;
      shakeY = (Math.random() - 0.5) * mag * 2;
    }

    this.roverX = Math.max(24, Math.min(this.worldWidth - 24, this.roverX + this.moveDir * 240 * dt));
    this.wheelSpin += this.moveDir * dt * 10;

    const hLeft = this.getHeightAtX(this.roverX - 10);
    const hRight = this.getHeightAtX(this.roverX + 10);
    this.roverAngle = Math.atan2(hRight - hLeft, 20);

    const maxCamX = Math.max(0, this.worldWidth - window.innerWidth);
    if (!this.freePan) {
      const targetCamX = Math.max(0, Math.min(maxCamX, this.roverX - window.innerWidth * 0.5));
      this.camX += (targetCamX - this.camX) * Math.min(1, dt * 6);
    } else {
      this.camX = Math.max(0, Math.min(maxCamX, this.camX));
    }

    this._stepRainAndErosion(dt);

    for (let i = this.debris.length - 1; i >= 0; i--) {
      const p = this.debris[i];
      p.life -= dt;
      p.vy += 680 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.life <= 0) this.debris.splice(i, 1);
    }

    this._render(shakeX, shakeY);

    if (this.onTelemetry) {
      const h = window.innerHeight;
      const rHeight = this.getHeightAtX(this.roverX);
      const altMeters = Math.max(0, Math.round((this.waterLevel - rHeight) * 0.5));
      const slopeDeg = Math.round((this.roverAngle * 180) / Math.PI);
      const stratum = rHeight < h * 0.34 ? 'Pico/Neve' : (rHeight > this.waterLevel ? 'Submerso' : 'Sedimento');
      const zone = rHeight < h * 0.34
        ? 'Zona: Cordilheira & Alta Altitude'
        : (rHeight > this.waterLevel - 16 ? 'Zona: Bacia Hídrica & Costa' : 'Zona: Colinas & Planície');

      this.onTelemetry({
        seed: this.seed,
        altMeters,
        slopeDeg,
        stratum,
        zone,
        quakes: this.quakeTimer > 0
      });
    }
  }

  _render(shakeX, shakeY) {
    const ctx = this.ctx;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const viewX = this.camX + shakeX;
    const viewY = this.camY + shakeY;

    const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
    if (this.rainActive) {
      skyGrad.addColorStop(0, '#090d16');
      skyGrad.addColorStop(0.55, '#1e293b');
      skyGrad.addColorStop(1, '#475569');
    } else {
      skyGrad.addColorStop(0, '#0f172a');
      skyGrad.addColorStop(0.55, '#1e3a5f');
      skyGrad.addColorStop(1, '#38bdf8');
    }
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = this.rainActive ? 'rgba(148, 163, 184, 0.45)' : 'rgba(254, 240, 138, 0.85)';
    ctx.beginPath();
    ctx.arc(w * 0.78 - (viewX * 0.05) % 120, h * 0.22 - viewY * 0.2, 34, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#451a03';
    ctx.fillRect(0, h - 42, w, 42);

    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let sx = 0; sx <= w + this.cell; sx += this.cell) {
      const col = this._clampCol(Math.floor((viewX + sx) / this.cell));
      const sy = this.heights[col] + 55 - viewY;
      ctx.lineTo(sx, sy);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fillStyle = '#334155';
    ctx.fill();

    for (const vein of this.oreVeins) {
      const vx = vein.x - viewX;
      if (vx < -40 || vx > w + 40) continue;
      const col = this._clampCol(Math.floor(vein.x / this.cell));
      const vy = this.heights[col] + vein.depthOffset - viewY;
      if (vy > this.heights[col] + 58 - viewY && vy < h) {
        ctx.fillStyle = vein.color;
        ctx.beginPath();
        ctx.arc(vx, vy, vein.radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let sx = 0; sx <= w + this.cell; sx += this.cell) {
      const col = this._clampCol(Math.floor((viewX + sx) / this.cell));
      const sy = this.heights[col] + 14 - viewY;
      ctx.lineTo(sx, sy);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fillStyle = '#78350f';
    ctx.fill();

    for (let sx = 0; sx <= w; sx += this.cell) {
      const col = this._clampCol(Math.floor((viewX + sx) / this.cell));
      const sy = this.heights[col] - viewY;
      let topColor = '#22c55e';
      if (this.heights[col] < h * 0.34) topColor = '#f1f5f9';
      else if (this.heights[col] > this.waterLevel - 14) topColor = '#eab308';

      ctx.fillStyle = topColor;
      ctx.fillRect(sx, sy, this.cell + 1, 14);
    }

    const wy = this.waterLevel - viewY;
    if (wy < h) {
      ctx.fillStyle = 'rgba(14, 165, 233, 0.42)';
      ctx.fillRect(0, wy, w, h - wy);
    }

    const rScreenX = this.roverX - viewX;
    const rScreenY = this.getHeightAtX(this.roverX) - viewY;
    ctx.save();
    ctx.translate(rScreenX, rScreenY - 12);
    ctx.rotate(this.roverAngle);

    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(-16, -9, 32, 10);
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(-6, -15, 12, 6);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(10, -9);
    ctx.lineTo(14, -20);
    ctx.stroke();

    [-10, 10].forEach((wx) => {
      ctx.save();
      ctx.translate(wx, 2);
      ctx.rotate(this.wheelSpin);
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-4, 0);
      ctx.lineTo(4, 0);
      ctx.stroke();
      ctx.restore();
    });
    ctx.restore();

    if (this.raindrops.length > 0) {
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (const d of this.raindrops) {
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x + d.vx * 0.02, d.y + d.len);
      }
      ctx.stroke();
    }

    for (const p of this.debris) {
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - viewX, p.y - viewY, p.size, p.size);
    }
  }

  start() {
    if (this._rafId) return;
    this._lastTime = performance.now();
    const tick = (now) => {
      const dt = Math.min((now - this._lastTime) / 1000, 0.05);
      this._lastTime = now;
      this.step(dt);
      this._rafId = requestAnimationFrame(tick);
    };
    this._rafId = requestAnimationFrame(tick);
  }

  stop() {
    if (this._rafId) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }
}
