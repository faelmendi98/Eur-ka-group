type Point = { x: number; y: number };

export function boardDropPosition(pointer: Point, canvas: Point, grab: Point): Point {
  return {
    x: Math.max(0, pointer.x - canvas.x - grab.x),
    y: Math.max(0, pointer.y - canvas.y - grab.y),
  };
}
