import * as THREE from 'three';
import { Game } from './game';

const game = new Game();
(window as unknown as { game: Game; THREE: typeof THREE }).game = game;
(window as unknown as { THREE: typeof THREE }).THREE = THREE;

game.init().catch((e) => {
  console.error(e);
  document.querySelector('#loading .sub')!.textContent = 'Error al cargar: ' + (e as Error).message;
});
