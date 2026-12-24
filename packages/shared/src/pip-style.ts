// Dresses and colours Pip. Usage: pipStyle(json, { color: 'rosa', accessories: ['santa_hat', 'skates'] })
// color: PIGEON_COLORS ('grigio' is the original). eyes: PIGEON_EYE_COLORS, or nothing to keep the plumage's own.
// food (pip-eat only): PIGEON_FOODS. accessories: PIGEON_ACCESSORY_ZONES and UNLOCKABLE_ACCESSORIES.
// stage: 'baby', 'young' or 'elder' add a tuft, a cowlick or bushy brows.
import { pigeonAccessoryZones } from './pigeon';

export const PIP_EYES: Record<string, string> = {"arancio": "#EE9C3C", "giallo": "#FFD02E", "verde": "#3FBF6B", "azzurro": "#35A7F0", "blu": "#3B5BDB", "viola": "#9B5DE5", "rosa": "#F0609E", "rosso": "#E03E3E", "nocciola": "#A5663A"};
export const PIP_COLORS: Record<string, Record<string, string>> = {"bianco": {"#7F8AA8": "#F1F2F7", "#8E99B4": "#ECEEF4", "#A3AEC6": "#E6E9F1", "#C7CEDE": "#FFFFFF", "#55607E": "#A5ABBE", "#949EB8": "#F5F6F9", "#535C77": "#858CA5", "#6A7490": "#A5ABBE", "#3E4560": "#B4BBCF", "#828DAA": "#F1F2F7", "#6C7692": "#D1D3DE", "#B0BAD0": "#F1F3F7", "#8E99B5": "#ECEEF4", "#6FC2A2": "#BFE6D6", "#8FA9C8": "#CAD6E3", "#A184D6": "#D6C6F0", "#EE9C3C": "#EE9C3C", "#2A2C3C": "#2A2C3C"}, "nero": {"#7F8AA8": "#3B3E50", "#8E99B4": "#44485C", "#A3AEC6": "#50546A", "#C7CEDE": "#666B82", "#55607E": "#262836", "#949EB8": "#484C5F", "#535C77": "#1D1F2B", "#6A7490": "#262836", "#3E4560": "#232634", "#828DAA": "#3B3E50", "#6C7692": "#323545", "#B0BAD0": "#5A5E75", "#8E99B5": "#46495D", "#6FC2A2": "#3FB08C", "#8FA9C8": "#5E86AE", "#A184D6": "#7E5BD0", "#EE9C3C": "#F2A83B", "#2A2C3C": "#F1EFF8"}, "marrone": {"#7F8AA8": "#94644E", "#8E99B4": "#A5755C", "#A3AEC6": "#B98A6C", "#C7CEDE": "#DDBDA3", "#55607E": "#6D4636", "#949EB8": "#AA7F68", "#535C77": "#5C392C", "#6A7490": "#6D4636", "#3E4560": "#6A4030", "#828DAA": "#94644E", "#6C7692": "#835744", "#B0BAD0": "#C9A185", "#8E99B5": "#A6775D", "#6FC2A2": "#D9B26A", "#8FA9C8": "#C48A72", "#A184D6": "#B0627A", "#EE9C3C": "#F0A63C", "#2A2C3C": "#2A2C3C"}, "crema": {"#7F8AA8": "#D8BC94", "#8E99B4": "#DFC8A5", "#A3AEC6": "#E8D6B9", "#C7CEDE": "#F8EEDD", "#55607E": "#A38664", "#949EB8": "#E2CBAA", "#535C77": "#8C6F4F", "#6A7490": "#A38664", "#3E4560": "#A98760", "#828DAA": "#D8BC94", "#6C7692": "#C1A57F", "#B0BAD0": "#EFE1C9", "#8E99B5": "#E0C9A6", "#6FC2A2": "#BFD9A8", "#8FA9C8": "#D1C1AE", "#A184D6": "#E3A9B4", "#EE9C3C": "#D9772F", "#2A2C3C": "#2A2C3C"}, "rosa": {"#7F8AA8": "#E693AF", "#8E99B4": "#EBA3BB", "#A3AEC6": "#F2B7CA", "#C7CEDE": "#FBDFE7", "#55607E": "#B66886", "#949EB8": "#ECAAC0", "#535C77": "#A25675", "#6A7490": "#B66886", "#3E4560": "#BD6B8B", "#828DAA": "#E693AF", "#6C7692": "#D2819E", "#B0BAD0": "#F6C9D7", "#8E99B5": "#ECA5BC", "#6FC2A2": "#F9D9A8", "#8FA9C8": "#DCB2C4", "#A184D6": "#C08BE0", "#EE9C3C": "#F0A040", "#2A2C3C": "#2A2C3C"}, "azzurro": {"#7F8AA8": "#77ADDA", "#8E99B4": "#8BBAE1", "#A3AEC6": "#A3CBEA", "#C7CEDE": "#D3E9F7", "#55607E": "#4D7CA6", "#949EB8": "#93BFE3", "#535C77": "#3B678F", "#6A7490": "#4D7CA6", "#3E4560": "#4677A3", "#828DAA": "#77ADDA", "#6C7692": "#6598C4", "#B0BAD0": "#B9D8F0", "#8E99B5": "#8DBCE2", "#6FC2A2": "#7FE0C4", "#8FA9C8": "#8EB6D5", "#A184D6": "#9C8BE6", "#EE9C3C": "#F2A23A", "#2A2C3C": "#2A2C3C"}, "menta": {"#7F8AA8": "#7AC0A0", "#8E99B4": "#8ECCAF", "#A3AEC6": "#A7DAC1", "#C7CEDE": "#D6F1E3", "#55607E": "#4D8F74", "#949EB8": "#96CFB4", "#535C77": "#3A7A61", "#6A7490": "#4D8F74", "#3E4560": "#478B72", "#828DAA": "#7AC0A0", "#6C7692": "#67AB8D", "#B0BAD0": "#BCE4D0", "#8E99B5": "#90CDB0", "#6FC2A2": "#F4E08A", "#8FA9C8": "#BAC4B8", "#A184D6": "#7FA8E6", "#EE9C3C": "#F09A3A", "#2A2C3C": "#2A2C3C"}, "lilla": {"#7F8AA8": "#9F89CF", "#8E99B4": "#B09BD9", "#A3AEC6": "#C4B2E5", "#C7CEDE": "#E3D9F5", "#55607E": "#6F5AA3", "#949EB8": "#B3A1DA", "#535C77": "#5B4690", "#6A7490": "#6F5AA3", "#3E4560": "#6B55A2", "#828DAA": "#9F89CF", "#6C7692": "#8B75BC", "#B0BAD0": "#D2C4EC", "#8E99B5": "#B29EDA", "#6FC2A2": "#8FD8D0", "#8FA9C8": "#BEBACC", "#A184D6": "#EE9CC8", "#EE9C3C": "#F2A544", "#2A2C3C": "#2A2C3C"}};

// The animation files are large and loosely typed on purpose; only these fields matter here.
type Layer = { nm: string; ind?: number; z?: number; hd?: boolean; shapes?: unknown };
type Animation = { nm?: string; layers: Layer[]; [key: string]: unknown };

export type PipStyleOptions = {
  color?: string; eyes?: string | null; food?: string; accessories?: string[]; stage?: string | null;
};

const FOOTWEAR = ['shoes', 'skates', 'heels', 'rain_boots'];
const HEADGEAR = [
  'santa_hat', 'crown', 'flower', 'baseball_cap', 'beanie', 'party_hat', 'chef_hat', 'wizard_hat', 'astronaut_helmet',
];
/** Scenery and props keep their own colours. */
const UNPAINTED = /^(acc_|food_|cloud|heart|note|z|tears|book|ice)/;

/** False for accessories, food and scenery, which look the same on every plumage. */
export const isPlumageLayer = (name: string): boolean => !UNPAINTED.test(name);

const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const colorKey = (c: number[]): string => c.slice(0, 3).map((x) => Math.round(x * 255)).join();

/** Original colour to dressed colour, as '#RRGGBB' pairs. Also used by the still posters. */
export function pipPalette(color = 'grigio', eyes?: string | null): Record<string, string> {
  const palette = { ...PIP_COLORS[color] };
  if (eyes && PIP_EYES[eyes]) palette['#EE9C3C'] = PIP_EYES[eyes];
  return palette;
}

/** One item per zone: the first of each wins, as in normalisePigeonStyle. A style from an old client cannot stack hats. */
export function pipOutfit(accessories: readonly string[]): string[] {
  return Object.values(pigeonAccessoryZones())
    .map((zone) => accessories.find((id) => zone.includes(id)))
    .filter((id) => id !== undefined);
}

/** `accessories` is an outfit from pipOutfit. Ice skates replace other footwear when skating, hats hide the tuft. */
export function pipLayerVisible(
  name: string,
  { food, accessories, stage }: PipStyleOptions,
  skating = false,
): boolean | undefined {
  const worn = accessories ?? [];
  if (name.startsWith('food_')) return food ? name === `food_${food}` : undefined;
  if (name.startsWith('stage_')) {
    return name === `stage_${stage}` && (stage === 'elder' || !worn.some((a) => HEADGEAR.includes(a)));
  }
  if (name.startsWith('acc_')) {
    const accessory = name.slice(4);
    if (skating && FOOTWEAR.includes(accessory)) return accessory === 'skates';
    return accessories ? worn.includes(accessory) : undefined;
  }
  // With footwear on, the toes stay inside the shoe.
  if (name === 'toes') return !skating && !worn.some((a) => FOOTWEAR.includes(a));
  return undefined;
}

/** Part files needed on top of a heavy animation, such as 'acc_crown' or 'food_pizza'. */
export function pipPartNames({ food, accessories }: PipStyleOptions): string[] {
  return [...pipOutfit(accessories ?? []).map((a) => `acc_${a}`), `food_${food || 'panettone'}`];
}

/** Puts part layers back into their drawing order. */
export function pipWithParts(json: unknown, parts: unknown[]): unknown {
  const animation = json as Animation;
  const extra = parts.flat() as Layer[];
  if (extra.length === 0) return json;
  return { ...animation, layers: [...animation.layers, ...extra].sort((a, b) => (a.z ?? 0) - (b.z ?? 0)) };
}

/** Recolours a shape tree. Untouched branches are shared with the input, which is never changed. */
function paint(node: unknown, colors: Map<string, number[]>): unknown {
  if (!node || typeof node !== 'object') return node;
  if (Array.isArray(node)) {
    if (typeof node[0] === 'number') return node;
    let changed = false;
    const next = node.map((item) => {
      const painted = paint(item, colors);
      if (painted !== item) changed = true;
      return painted;
    });
    return changed ? next : node;
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const shape = node as any;
  if ((shape.ty === 'fl' || shape.ty === 'st') && !shape.c.a) {
    const to = colors.get(colorKey(shape.c.k));
    return to ? { ...shape, c: { ...shape.c, k: [...to, 1] } } : shape;
  }
  if (shape.ty === 'gf') {
    const stops = [...shape.g.k.k];
    let changed = false;
    for (let i = 0; i < shape.g.p; i += 1) {
      const to = colors.get(colorKey(stops.slice(4 * i + 1, 4 * i + 4)));
      if (to) {
        stops.splice(4 * i + 1, 3, ...to);
        changed = true;
      }
    }
    return changed ? { ...shape, g: { ...shape.g, k: { ...shape.g.k, k: stops } } } : shape;
  }
  if (shape.ty === 'gr') {
    const it = paint(shape.it, colors);
    return it === shape.it ? shape : { ...shape, it };
  }
  return shape;
}

/**
 * The dressed animation, ready for a player. It shares unchanged parts with `json`, so copy it first
 * when the player writes into its data (lottie-web does).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function pipStyle(json: any, options: PipStyleOptions = {}): any {
  const animation = json as Animation;
  const colors = new Map(
    Object.entries(pipPalette(options.color, options.eyes)).map(([from, to]) => [rgb(from).join(), rgb(to).map((x) => x / 255)]),
  );
  const skating = /skate/i.test(String(animation.nm ?? '')) || animation.layers.some((l) => l.nm === 'ice');
  const worn = pipOutfit(options.accessories
    ?? animation.layers.filter((l) => l.nm.startsWith('acc_') && !l.hd).map((l) => l.nm.slice(4)));

  const layers: Layer[] = [];
  for (const layer of animation.layers) {
    const visible = pipLayerVisible(layer.nm, { ...options, accessories: worn }, skating);
    // Hidden layers are dropped, so the player has less to do.
    if (!(visible ?? !layer.hd)) continue;
    const { hd, z, ...rest } = layer;
    layers.push(!isPlumageLayer(layer.nm) || colors.size === 0 ? rest : { ...rest, ...(layer.shapes ? { shapes: paint(layer.shapes, colors) } : {}) });
  }
  return { ...animation, layers };
}
