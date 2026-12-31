import type { MouseEvent } from 'react';
import type { Edge } from '@xyflow/react';

/** El cable más cercano al toque. Las zonas que se pueden tocar se enciman, y el navegador elige el de arriba, no el más cercano. */
function nearest({ currentTarget, clientX, clientY }: MouseEvent) {
  let best = Infinity, id: string | null = null;
  for (const g of currentTarget.closest('.react-flow')!.querySelectorAll('.react-flow__edge')) {
    const path = g.querySelector<SVGPathElement>('.react-flow__edge-path'), screen = path?.getScreenCTM();
    if (!path || !screen) continue;
    for (let i = 0, length = path.getTotalLength(); i <= 60; i++) {
      const p = path.getPointAtLength(length * i / 60).matrixTransform(screen), d = Math.hypot(p.x - clientX, p.y - clientY);
      if (d < best) { best = d; id = g.getAttribute('data-id'); }
    }
  }
  return id;
}

/** Corrige la elección del tablero si el toque quedaba más cerca de otro cable. Con Ctrl o Cmd se eligen varios: ahí no interviene. */
export const pickNearest = (setEdges: (change: (es: Edge[]) => Edge[]) => void) => (event: MouseEvent, hit: Edge) => {
  const id = event.ctrlKey || event.metaKey ? hit.id : nearest(event) ?? hit.id;
  if (id !== hit.id) setEdges(es => es.map(e => (!!e.selected === (e.id === id) ? e : { ...e, selected: e.id === id })));
};
