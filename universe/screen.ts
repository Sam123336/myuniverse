/** The game is played sideways. A phone held upright gets the page turned a quarter, because iPhones cannot be told to turn. */
export const screen = { width: 0, height: 0, turned: false };

export function measure(touch: boolean): void {
  // A keyboard can make an upright window wider than high. That is not a turned phone.
  if (!document.activeElement?.matches("input")) screen.turned = touch && innerHeight > innerWidth;
  [screen.width, screen.height] = screen.turned ? [innerHeight, innerWidth] : [innerWidth, innerHeight];
  document.body.classList.toggle("turned", screen.turned);
}
/** From across the glass to across the game. */
export const turnBack = (x: number, y: number, turned = screen.turned): [number, number] => (turned ? [y, -x] : [x, y]);
