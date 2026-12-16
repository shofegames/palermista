/** Teclado y mouse con pointer lock. */
export class Input {
  private down = new Set<string>();
  private pressed = new Set<string>();
  mouseDX = 0;
  mouseDY = 0;
  wheel = 0;
  locked = false;

  constructor(private el: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.down.add(e.code);
      this.pressed.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'Tab'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => this.down.clear());
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
    el.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === el; });
  }

  /** Simular teclas (pruebas). */
  press(code: string) { this.down.add(code); this.pressed.add(code); }
  release(code: string) { this.down.delete(code); }

  requestLock() {
    if (!this.locked) this.el.requestPointerLock?.();
  }

  isDown(code: string) { return this.down.has(code); }
  /** true solo en el cuadro en que se apretó. */
  wasPressed(code: string) { return this.pressed.has(code); }

  /** Llamar al final de cada cuadro. */
  endFrame() {
    this.pressed.clear();
    this.mouseDX = this.mouseDY = 0;
    this.wheel = 0;
  }

  axis(neg: string[], pos: string[]) {
    return (pos.some((k) => this.down.has(k)) ? 1 : 0) - (neg.some((k) => this.down.has(k)) ? 1 : 0);
  }
}
