import { useEffect, useRef } from 'react';
import { honedGlintFor } from '../data/honedGlint';
import type { ItemInstance } from '../rules/types';

export function HonedGlint({ item, url, size }: { item: ItemInstance; url: string; size: 'sm' | 'lg' }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const pixels = size === 'lg' ? 256 : 48;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const strokes = honedGlintFor(item.templateId, item.generated?.baseId);
    if (!strokes.length) return;
    const image = new Image();
    let cancelled = false;
    image.onload = () => {
      if (cancelled) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const scale = pixels / 256;
      ctx.clearRect(0, 0, pixels, pixels);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const stroke of strokes) {
        if (stroke.points.length < 2) continue;
        ctx.beginPath();
        ctx.moveTo(stroke.points[0][0] * scale, stroke.points[0][1] * scale);
        for (const [x, y] of stroke.points.slice(1)) ctx.lineTo(x * scale, y * scale);
        ctx.strokeStyle = 'rgba(255, 248, 220, 0.95)';
        ctx.lineWidth = Math.max(1.2, stroke.width * scale);
        ctx.shadowColor = 'rgba(255, 236, 170, 0.9)';
        ctx.shadowBlur = size === 'lg' ? 6 : 2;
        ctx.stroke();
        const tip = stroke.points[0];
        ctx.beginPath();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
        ctx.shadowBlur = size === 'lg' ? 8 : 2;
        ctx.arc(tip[0] * scale, tip[1] * scale, size === 'lg' ? 2.4 : 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.shadowBlur = 0;
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(image, 0, 0, pixels, pixels);
      ctx.globalCompositeOperation = 'source-over';
    };
    image.src = url;
    return () => {
      cancelled = true;
    };
  }, [item.templateId, item.generated?.baseId, url, pixels, size]);

  return <canvas ref={ref} className="honed-glint" width={pixels} height={pixels} aria-hidden="true" />;
}
