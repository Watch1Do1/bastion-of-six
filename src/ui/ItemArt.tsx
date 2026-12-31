import { itemArtUrl } from '../render/artAssets';
import { itemAffixOverlays, itemShowsAffixVisuals } from '../rules/itemCard';
import type { ItemInstance } from '../rules/types';
import { HonedGlint } from './HonedGlint';

export function ItemArt({
  item,
  size = 'sm',
}: {
  item: ItemInstance;
  size?: 'sm' | 'lg';
}) {
  const url = itemArtUrl(item);
  const overlays = itemAffixOverlays(item);
  const hidden = !itemShowsAffixVisuals(item);
  return (
    <span
      className={`item-glyph item-glyph-${size}${hidden ? ' affix-hidden' : ''}`}
      data-overlays={overlays.join(' ')}
      data-cursed-plain={hidden ? 'true' : 'false'}
    >
      {url ? <img src={url} alt="" /> : <span className="item-glyph-fallback" />}
      {overlays.map((id) =>
        id === 'pre_honed' && url ? (
          <HonedGlint key={id} item={item} url={url} size={size} />
        ) : (
          <span key={id} className={`affix-layer affix-${id}`} />
        ),
      )}
    </span>
  );
}
