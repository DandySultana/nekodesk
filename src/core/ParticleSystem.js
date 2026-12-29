import * as THREE from 'three';

function createEmojiTexture(text, color, fontSize = 64) {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  ctx.font = `700 ${fontSize}px "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Soft glow
  ctx.shadowColor = color;
  ctx.shadowBlur = 14;
  ctx.fillStyle = color;
  ctx.fillText(text, size / 2, size / 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSoftCircleTexture(color = '#ffffff') {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, color);
  g.addColorStop(0.6, color);
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export class ParticleSystem {
  constructor(scene) {
    this.scene = scene;
    this.particles = [];
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.textures = {
      heart: createEmojiTexture('♥', '#ff5e8a', 76),
      zzz: createEmojiTexture('Z', '#9ec5ff', 68),
      sparkle: createEmojiTexture('✦', '#ffd866', 58),
      dust: createSoftCircleTexture('rgba(225, 230, 245, 0.75)'),
    };

    // 3D Fish treat object (reusable)
    this.fish = this._buildFish();
    this.fish.visible = false;
    this.scene.add(this.fish);
    this.fishState = {
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      targetY: 0,
      eatenProgress: 0,
    };
  }

  _buildFish() {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x5ab8f5,
      roughness: 0.3,
      metalness: 0.25,
    });
    const finMat = new THREE.MeshStandardMaterial({
      color: 0x3b86c9,
      roughness: 0.45,
    });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111111 });

    const body = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 12), bodyMat);
    body.scale.set(1.55, 0.78, 0.52);
    g.add(body);

    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.2, 6), finMat);
    tail.rotation.z = Math.PI / 2;
    tail.scale.set(1, 1, 0.4);
    tail.position.set(-0.30, 0, 0);
    g.add(tail);

    const dorsal = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.14, 5), finMat);
    dorsal.position.set(0.0, 0.14, 0);
    dorsal.rotation.z = 0.25;
    g.add(dorsal);

    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 8), eyeMat);
    eyeL.position.set(0.16, 0.04, 0.08);
    g.add(eyeL);
    const eyeR = eyeL.clone();
    eyeR.position.z = -0.08;
    g.add(eyeR);

    return g;
  }

  spawnFish(worldX, startY, floorY) {
    this.fishState.active = true;
    this.fishState.x = worldX;
    this.fishState.y = startY;
    this.fishState.vx = (Math.random() - 0.5) * 1.2;
    this.fishState.vy = 1.5;
    this.fishState.targetY = floorY;
    this.fishState.eatenProgress = 0;
    this.fish.visible = true;
    this.fish.scale.setScalar(1);
    this.fish.position.set(worldX, startY, 0.2);
  }

  consumeFish(dt) {
    if (!this.fishState.active) return false;
    this.fishState.eatenProgress += dt * 0.55;
    const s = Math.max(0.01, 1.0 - this.fishState.eatenProgress);
    this.fish.scale.setScalar(s);
    if (this.fishState.eatenProgress >= 1.0) {
      this.fishState.active = false;
      this.fish.visible = false;
      return true;
    }
    return false;
  }

  spawnHeart(x, y, z = 0.5) {
    this._spawn('heart', x + (Math.random() - 0.5) * 0.55, y + 0.75, z, {
      vx: (Math.random() - 0.5) * 0.45,
      vy: 0.95 + Math.random() * 0.45,
      life: 1.35,
      size: 0.36 + Math.random() * 0.14,
      wobble: 3.5,
    });
  }

  spawnZzz(x, y, z = 0.5) {
    this._spawn('zzz', x + 0.25 + (Math.random() - 0.5) * 0.15, y + 0.45, z, {
      vx: 0.28 + Math.random() * 0.15,
      vy: 0.65 + Math.random() * 0.2,
      life: 2.1,
      size: 0.28 + Math.random() * 0.14,
      wobble: 2.0,
    });
  }

  spawnSparkle(x, y, z = 0.5) {
    this._spawn('sparkle', x + (Math.random() - 0.5) * 0.65, y + 0.6 + Math.random() * 0.4, z, {
      vx: (Math.random() - 0.5) * 1.4,
      vy: 0.8 + Math.random() * 0.9,
      life: 0.75,
      size: 0.28 + Math.random() * 0.12,
      wobble: 0,
    });
  }

  spawnDust(x, y, count = 4) {
    for (let i = 0; i < count; i++) {
      this._spawn('dust', x + (Math.random() - 0.5) * 0.5, y + 0.08, 0.2, {
        vx: (Math.random() - 0.5) * 1.5,
        vy: 0.25 + Math.random() * 0.45,
        life: 0.48 + Math.random() * 0.22,
        size: 0.22 + Math.random() * 0.16,
        wobble: 0,
      });
    }
  }

  _spawn(type, x, y, z, opts) {
    if (this.particles.length > 48) {
      const oldest = this.particles.shift();
      this.group.remove(oldest.sprite);
      oldest.sprite.material.dispose();
    }
    const mat = new THREE.SpriteMaterial({
      map: this.textures[type],
      transparent: true,
      depthWrite: false,
      opacity: 1,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(x, y, z);
    sprite.scale.setScalar(opts.size);
    this.group.add(sprite);

    this.particles.push({
      sprite,
      vx: opts.vx,
      vy: opts.vy,
      age: 0,
      life: opts.life,
      baseSize: opts.size,
      wobble: opts.wobble,
      phase: Math.random() * Math.PI * 2,
    });
  }

  update(dt, time) {
    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.group.remove(p.sprite);
        p.sprite.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      const t = p.age / p.life;
      p.sprite.position.x += (p.vx + Math.sin(time * p.wobble + p.phase) * 0.22 * (p.wobble > 0 ? 1 : 0)) * dt;
      p.sprite.position.y += p.vy * dt;
      p.sprite.material.opacity = t < 0.15 ? t / 0.15 : 1.0 - (t - 0.15) / 0.85;
      const scalePop = t < 0.2 ? 0.5 + (t / 0.2) * 0.5 : 1.0 + (t - 0.2) * 0.25;
      p.sprite.scale.setScalar(p.baseSize * scalePop);
    }

    // Update fish treat physics
    if (this.fishState.active) {
      const f = this.fishState;
      if (f.y > f.targetY || f.vy > 0) {
        f.vy -= 14.0 * dt;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        if (f.y <= f.targetY) {
          f.y = f.targetY;
          if (Math.abs(f.vy) > 1.8) {
            f.vy = -f.vy * 0.35;
            f.vx *= 0.5;
          } else {
            f.vy = 0;
            f.vx = 0;
          }
        }
      }
      this.fish.position.set(f.x, f.y + 0.14, 0.2);
      this.fish.rotation.y = Math.sin(time * 2.5) * 0.3;
      this.fish.rotation.z = Math.sin(time * 5.0) * 0.08;
    }
  }
}
