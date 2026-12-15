import {FactoryProgressGlide} from './factory-progress-glide';

describe('FactoryProgressGlide', () => {
  const GLIDE = 125; // TickPacer at an even 100 ms

  /** Feeds one progress per 100 ms and reads the display every 20 ms. */
  function play(progress: number[]): number[] {
    const glide = new FactoryProgressGlide();
    glide.start(0, 0);
    const shown: number[] = [];
    progress.forEach((p, i) => {
      glide.onTick(p, i * 100, GLIDE);
      for (let frame = 1; frame <= 5; frame++) {
        shown.push(glide.valueAt(i * 100 + frame * 20));
      }
    });
    return shown;
  }

  const viper = Array.from({length: 19}, (_, i) => (i + 1) * 0.05); // the 1.0 never comes

  it('rises every frame instead of once a tick', () => {
    const shown = play(viper);
    for (let i = 1; i < shown.length; i++) {
      const step = shown[i] - shown[i - 1];
      expect(step).withContext('frame ' + i).toBeGreaterThan(0.001);
      expect(step).withContext('frame ' + i).toBeLessThan(0.02);
    }
  });

  it('has practically reached the top when the unit takes over', () => {
    const shown = play(viper);
    expect(shown[shown.length - 1]).toBeGreaterThan(0.98);
  });

  it('never goes back when the engine does', () => {
    const shown = play([0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5]);
    for (let i = 1; i < shown.length; i++) {
      expect(shown[i]).toBeGreaterThanOrEqual(shown[i - 1]);
    }
    expect(shown[shown.length - 1]).toBeLessThanOrEqual(0.55 + 1e-9);
  });

  it('stands still when the engine does', () => {
    const shown = play([0.05, 0.1, 0.15, 0.15, 0.15, 0.15, 0.15]);
    expect(shown[shown.length - 1]).toBe(shown[shown.length - 6]);
    expect(shown[shown.length - 1]).toBeLessThanOrEqual(0.2 + 1e-9);
  });

  it('does not run away after catching up', () => {
    const shown = play([0.05, 0.1, 0.5]);
    expect(shown[shown.length - 1]).toBeLessThanOrEqual(0.55 + 1e-9);
  });

  it('shows a factory that comes into view where it is', () => {
    const glide = new FactoryProgressGlide();
    glide.start(0.6, 5000);
    expect(glide.valueAt(5000)).toBe(0.6);
  });

  it('arrives at the top while the engine holds at 1', () => {
    const glide = new FactoryProgressGlide();
    glide.start(0.8, 0);
    for (let tick = 1; tick <= 4; tick++) {
      glide.onTick(1, tick * 100, GLIDE);
    }
    expect(glide.isFinishedAt(450)).toBeTrue();
  });

  it('is finished once the engine is and the display is there', () => {
    const glide = new FactoryProgressGlide();
    glide.start(0.9, 0);
    glide.onTick(0.95, 100, GLIDE);
    expect(glide.isFinishedAt(400)).toBeFalse(); // shown full, but not built
    glide.onTick(1, 500, GLIDE);
    expect(glide.isFinishedAt(700)).toBeTrue();
  });
});
