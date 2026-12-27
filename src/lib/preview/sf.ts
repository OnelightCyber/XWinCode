import { GLYPHS } from "./glyphs";

export interface Glyph {
  char: string;
  box: [number, number, number, number];
}

export interface FoundGlyph {
  glyph: Glyph;
  around?: "circle" | "square";
  solid?: boolean;
}

const RENAMES: [RegExp, string][] = [
  [/_and_/g, "_"],
  [/^gearshape(?!_2)/, "gear_alt"],
  [/magnifyingglass$/, "search"],
  [/^magnifyingglass_/, "search_"],
  [/^message(?=_|$)/, "bubble_left"],
  [/^video(?=_circle|_fill|_badge|$)/, "videocam"],
  [/^speaker_wave_(\d)/, "speaker_$1"],
  [/^book_closed/, "book"],
  [/^line_3_horizontal/, "line_horizontal_3"],
  [/questionmark/, "question"],
  [/^mappin/, "map_pin"],
  [/^dollarsign/, "money_dollar"],
  [/^eurosign/, "money_euro"],
  [/^sterlingsign/, "money_pound"],
  [/^yensign/, "money_yen"],
  [/^wand_(stars|sparkles)(_inverse)?/, "wand_stars"],
  [/^infinity/, "infinite"],
  [/^icloud/, "cloud"],
  [/^cloud_arrow_down/, "cloud_download"],
  [/^cloud_arrow_up/, "cloud_upload"],
  [/^iphone(_gen\d)?(?=$)/, "device_phone_portrait"],
  [/^iphone_landscape/, "device_phone_landscape"],
  [/^ipad(_gen\d)?(?=$)/, "device_tablet_portrait"],
  [/^laptopcomputer$/, "device_laptop"],
  [/^photo_stack/, "photo_on_rectangle"],
  [/^list_bullet_(rectangle|clipboard)/, "square_list"],
  [/^arrow_triangle_2_circlepath/, "arrow_2_circlepath"],
  [/^arrow_uturn_backward/, "arrow_uturn_left"],
  [/^arrow_uturn_forward/, "arrow_uturn_right"],
  [/^star_leadinghalf_filled/, "star_lefthalf_fill"],
  [/^globe_.*/, "globe"],
  [/^thermometer_(medium|low|high)/, "thermometer"],
  [/^battery_(\d+)$/, "battery_$1percent"],
  [/^battery_100percent_bolt/, "battery_100_bolt"],
  [/^text_page/, "doc_text"],
  [/^document/, "doc"],
  [/^chevron_left_forwardslash/, "chevron_left_slash"],
  [/^plus_forwardslash/, "plus_slash"],
  [/^character_cursor_ibeam/, "text_cursor"],
  [/^doc_text_magnifyingglass|^doc_text_search/, "doc_text_search"],
  [/^person_crop_square/, "person_crop_rectangle"],
  [/^airpods_(pro|gen\d)/, "airpods"],
  [/^brain_head_profile.*/, "brain_head_profile"],
  [/^tray_arrow/, "tray_arrow"],
  [/^square_arrow_up_on_square/, "square_arrow_up"],
  [/^gauge_(high|medium|low|open.*)/, "gauge"],
  [/^water_waves_.*/, "water_waves"],
  [/^mountain_2_circle/, "mountain_2_circle"],
  [/^play_tv/, "tv"],
  [/^waveform_(low|mid|badge.*)/, "waveform"],
];

let table: Map<string, Glyph> | null = null;

function glyphs(): Map<string, Glyph> {
  if (table) return table;
  table = new Map();
  let code = 0xf0000;
  for (const row of GLYPHS.split("\n")) {
    const at = row.length - 5;
    table.set(row.slice(0, at), { char: String.fromCodePoint(code++), box: [1, 2, 3, 4].map((i) => row.charCodeAt(at + i) - 48) as Glyph["box"] });
  }
  return table;
}

export function symbolNames(): string[] {
  return [...glyphs().keys()].map((n) => n.replace(/_/g, "."));
}

const drawn = new Map<string, FoundGlyph | null>();

function lookup(key: string): Glyph | undefined {
  const all = glyphs();
  return all.get(key) ?? all.get(key.replace(/_fill(?=_)/, "")) ?? (key.endsWith("_fill") ? all.get(key.slice(0, -5)) : undefined);
}

export function sfGlyph(name: string): FoundGlyph | null {
  const hit = drawn.get(name);
  if (hit !== undefined) return hit;
  const raw = name.replace(/\./g, "_");
  let key = raw;
  for (const [from, to] of RENAMES) key = key.replace(from, to);
  const whole = lookup(raw) ?? lookup(key);
  let out: FoundGlyph | null = whole ? { glyph: whole } : null;
  if (!out) {
    const shape = /^(.+)_(circle|square)(_fill)?$/.exec(key);
    const inner = shape && (lookup(`${shape[1]}_fill`) ?? lookup(shape[1]));
    if (shape && inner) out = { glyph: inner, around: shape[2] as "circle" | "square", solid: !!shape[3] };
  }
  drawn.set(name, out);
  return out;
}
