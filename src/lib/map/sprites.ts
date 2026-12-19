// Original pixel-art sprites, defined as string grids and drawn to a canvas without smoothing.
// Each character is one pixel; '.' is transparent. Letters are looked up in a per-variant palette.

type Palette = Record<string, string>;

// Ship: 16x5 flat side-view starship, single colour like early-80s arcade sprites.
// Nose points EAST (so on the map we rotate by heading - 90). B body, D underside shade.
const SHIP = [
	'BB..............',
	'BBBB............',
	'BBBBBBBBBBB.....',
	'.BBBBBBBBBBBBBBB',
	'..DDDDDDD.......'
];

// Alien: 11x8 dome head with two eye holes, a jaw, and splayed legs. Single colour;
// '.' holes stay transparent so the map shows through, arcade style. B body, D legs.
const SAUCER = [
	'...BBBBB...',
	'..BBBBBBB..',
	'.BB.BBB.BB.',
	'.BBBBBBBBB.',
	'..BB.B.BB..',
	'..BBBBBBB..',
	'.D..D.D..D.',
	'D..D...D..D'
];

const ship = (body: string, shade: string): Palette => ({ B: body, D: shade });
const saucer = (body: string, legs: string): Palette => ({ B: body, D: legs });

export type SpriteName = 'ship' | 'ship-alert' | 'drone-magenta' | 'drone-green' | 'drone-alert' | 'drone-legend';

const DEFS: Record<SpriteName, { grid: string[]; palette: Palette }> = {
	ship: { grid: SHIP, palette: ship('#2541ff', '#2541ff') },
	'ship-alert': { grid: SHIP, palette: ship('#f2dc4a', '#f2dc4a') },
	'drone-magenta': { grid: SAUCER, palette: saucer('#c23a7d', '#c23a7d') },
	'drone-green': { grid: SAUCER, palette: saucer('#5f9a5f', '#5f9a5f') },
	'drone-alert': { grid: SAUCER, palette: saucer('#f2dc4a', '#f2dc4a') },
	// Neutral light grey, used only in the header legend (map drones are magenta/green).
	'drone-legend': { grid: SAUCER, palette: saucer('#c8c8c8', '#c8c8c8') }
};

export const SPRITE_NAMES = Object.keys(DEFS) as SpriteName[];
export const SPRITE_SCALE = 3; // each grid pixel becomes 3x3 canvas pixels
export const SPRITE_PIXEL_RATIO = 1.5; // MapLibre draws the image at (canvas size / pixelRatio) CSS px

/** Stable string hash -> picks the same saucer color for the same id every time. */
export function hashId(id: string): number {
	let h = 0;
	for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
	return Math.abs(h);
}

export function droneVariant(id: string): 'drone-magenta' | 'drone-green' {
	return hashId(id) % 2 === 0 ? 'drone-magenta' : 'drone-green';
}

/** Which sprite a track uses (the map layer repeats this logic as a MapLibre expression). */
export function spriteFor(kind: 'aircraft' | 'drone', inZone: boolean, id: string): SpriteName {
	if (kind === 'drone') return inZone ? 'drone-alert' : droneVariant(id);
	return inZone ? 'ship-alert' : 'ship';
}

function draw(name: SpriteName): HTMLCanvasElement {
	const { grid, palette } = DEFS[name];
	const c = document.createElement('canvas');
	c.width = grid[0].length * SPRITE_SCALE;
	c.height = grid.length * SPRITE_SCALE;
	const g = c.getContext('2d')!;
	g.imageSmoothingEnabled = false; // crisp pixels
	grid.forEach((row, y) => {
		[...row].forEach((ch, x) => {
			const color = palette[ch];
			if (!color) return; // '.' = transparent
			g.fillStyle = color;
			g.fillRect(x * SPRITE_SCALE, y * SPRITE_SCALE, SPRITE_SCALE, SPRITE_SCALE);
		});
	});
	return c;
}

/** Register every sprite on a MapLibre map (call after the style has loaded). */
export function addSprites(map: { addImage: (name: string, img: ImageData, opts: { pixelRatio: number }) => void; hasImage: (n: string) => boolean }) {
	for (const name of SPRITE_NAMES) {
		if (map.hasImage(name)) continue;
		const c = draw(name);
		const img = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
		map.addImage(name, img, { pixelRatio: SPRITE_PIXEL_RATIO });
	}
}

const urlCache = new Map<SpriteName, string>();

/** Data URL for use in <img src> (cards, popups). Empty string when not in a browser. */
export function spriteDataUrl(name: SpriteName): string {
	if (typeof document === 'undefined') return '';
	let url = urlCache.get(name);
	if (!url) {
		url = draw(name).toDataURL();
		urlCache.set(name, url);
	}
	return url;
}
