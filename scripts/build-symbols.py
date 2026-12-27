import re
import sys
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.svgLib.path import parse_path
from fontTools.ttLib import TTFont

BASE = Path(sys.argv[1])
EXTRA = Path(sys.argv[2])
ROOT = Path(__file__).resolve().parent.parent
UPM = 1120
SKIP = re.compile(r"^(logo_|app_badge)")

SOLID = {
    "figure_run": "directions_run",
    "figure_walk": "directions_walk",
    "figure_outdoor_cycle": "directions_bike",
    "figure_indoor_cycle": "directions_bike",
    "figure_yoga": "self_improvement",
    "figure_mind_body": "self_improvement",
    "figure_cooldown": "sports_gymnastics",
    "figure_flexibility": "sports_gymnastics",
    "figure_strengthtraining_traditional": "fitness_center",
    "figure_strengthtraining_functional": "exercise",
    "figure_pool_swim": "pool",
    "figure_open_water_swim": "pool",
    "figure_hiking": "hiking",
    "figure_stand": "man",
    "figure_stand_dress": "woman",
    "figure": "man",
    "figure_arms_open": "accessibility_new",
    "figure_wave": "emoji_people",
    "figure_mixed_cardio": "cardio_load",
    "figure_highintensity_intervaltraining": "sprint",
    "figure_stairs": "stairs",
    "figure_dance": "taunt",
    "figure_soccer": "sports_soccer",
    "figure_basketball": "sports_basketball",
    "figure_tennis": "sports_tennis",
    "figure_golf": "golf_course",
    "figure_surfing": "surfing",
    "figure_skateboarding": "skateboarding",
    "figure_snowboarding": "snowboarding",
    "figure_skiing_downhill": "downhill_skiing",
    "figure_martial_arts": "sports_martial_arts",
    "figure_boxing": "sports_mma",
    "figure_rower": "rowing",
    "figure_climbing": "mountain_flag",
    "figure_2": "group",
    "figure_child": "child_care",
}

PAIRS = {
    "accessibility": "accessibility",
    "apple_logo": "ios",
    "applewatch": "watch",
    "airpods": "earbuds",
    "airpodspro": "earbuds",
    "airpodsmax": "headphones",
    "airplayaudio": "airplay",
    "airplayvideo": "airplay",
    "apps_iphone": "apps",
    "backpack": "backpack",
    "balloon": "celebration",
    "party_popper": "celebration",
    "banknote": "payments",
    "basket": "shopping_basket",
    "battery_100percent": "battery_android_full",
    "battery_75percent": "battery_android_5",
    "battery_50percent": "battery_android_3",
    "battery_25percent": "battery_android_1",
    "battery_0percent": "battery_android_0",
    "battery_100_bolt": "battery_android_bolt",
    "beach_umbrella": "beach_access",
    "bell_badge": "notifications_unread",
    "bell_and_waves_left_right": "notifications_active",
    "bicycle": "pedal_bike",
    "binoculars": "search_hands_free",
    "bird": "raven",
    "books_vertical": "library_books",
    "brain": "neurology",
    "brain_head_profile": "psychology",
    "birthday_cake": "cake",
    "bus": "directions_bus",
    "cable_connector": "cable",
    "car": "directions_car",
    "carrot": "nutrition",
    "cellularbars": "signal_cellular_alt",
    "chair": "chair",
    "chair_lounge": "chair",
    "character": "match_case",
    "character_book_closed": "dictionary",
    "chart_line_uptrend_xyaxis": "trending_up",
    "chart_line_downtrend_xyaxis": "trending_down",
    "chart_xyaxis_line": "show_chart",
    "chart_bar_xaxis": "bar_chart",
    "chart_dots_scatter": "scatter_plot",
    "checklist": "checklist",
    "clipboard": "content_paste",
    "list_clipboard": "assignment",
    "clock_arrow_circlepath": "history",
    "cpu": "memory",
    "crown": "crown",
    "cross": "local_pharmacy",
    "cross_case": "medical_services",
    "cup_saucer": "local_cafe",
    "mug": "coffee",
    "curlybraces": "data_object",
    "cylinder": "database",
    "cylinder_split_1x2": "database",
    "dice": "casino",
    "die_face_5": "casino",
    "diamond": "diamond",
    "display": "desktop_windows",
    "door_left_hand_open": "door_open",
    "door_left_hand_closed": "door_front",
    "dumbbell": "exercise",
    "ellipsis_curlybraces": "data_object",
    "ellipsis_message": "sms",
    "esim": "sim_card",
    "externaldrive": "hard_drive",
    "internaldrive": "hard_drive",
    "faceid": "face",
    "ferry": "directions_boat",
    "sailboat": "sailing",
    "fish": "phishing",
    "fireplace": "fireplace",
    "fireworks": "celebration",
    "flashlight_on": "flashlight_on",
    "flashlight_off": "flashlight_off",
    "flask": "science",
    "testtube_2": "labs",
    "fork_knife": "restaurant",
    "fuelpump": "local_gas_station",
    "gauge_with_dots_needle_33percent": "speed",
    "gauge_with_dots_needle_50percent": "speed",
    "gauge_with_dots_needle_67percent": "speed",
    "gearshape_2": "manufacturing",
    "graduationcap": "school",
    "hand_tap": "touch_app",
    "hand_wave": "waving_hand",
    "hands_clap": "sign_language",
    "hands_sparkles": "clean_hands",
    "headset": "headset_mic",
    "hearingdevice_ear": "hearing",
    "heart_text_square": "ecg_heart",
    "bolt_heart": "ecg_heart",
    "house_lodge": "cabin",
    "humidity": "humidity_percentage",
    "key": "key",
    "key_horizontal": "key",
    "lamp_desk": "table_lamp",
    "lamp_floor": "floor_lamp",
    "lanyardcard": "badge",
    "person_text_rectangle": "badge",
    "leaf": "eco",
    "level": "straighten",
    "ruler": "straighten",
    "lines_measurement_horizontal": "straighten",
    "lock_square_stack": "encrypted",
    "medal": "military_tech",
    "memorychip": "memory_alt",
    "mountain_2": "landscape",
    "mouth": "dentistry",
    "movieclapper": "movie",
    "network": "lan",
    "newspaper": "newspaper",
    "note_text": "sticky_note_2",
    "note": "sticky_note",
    "opticaldisc": "album",
    "oven": "oven_gen",
    "refrigerator": "kitchen",
    "washer": "local_laundry_service",
    "sink": "countertops",
    "shower": "shower",
    "bathtub": "bathtub",
    "sofa": "weekend",
    "toilet": "wc",
    "paintpalette": "palette",
    "swatchpalette": "palette",
    "paperplane_circle": "send",
    "parkingsign": "local_parking",
    "passport": "id_card",
    "pianokeys": "piano",
    "pills": "pill",
    "pill": "pill",
    "syringe": "syringe",
    "stethoscope": "stethoscope",
    "puzzlepiece": "extension",
    "puzzlepiece_extension": "extension",
    "rainbow": "looks",
    "receipt": "receipt_long",
    "restart": "restart_alt",
    "road_lanes": "road",
    "safari": "explore",
    "seal": "verified",
    "scooter": "electric_scooter",
    "sdcard": "sd_card",
    "simcard": "sim_card",
    "server_rack": "dns",
    "shield_lefthalf_filled": "security",
    "shoeprints": "footprint",
    "slider_vertical_3": "tune",
    "snowflake": "ac_unit",
    "soccerball": "sports_soccer",
    "basketball": "sports_basketball",
    "football": "sports_football",
    "baseball": "sports_baseball",
    "tennisball": "sports_tennis",
    "volleyball": "sports_volleyball",
    "sparkle": "star_shine",
    "sparkle_magnifyingglass": "frame_inspect",
    "square_grid_3x3": "apps",
    "stairs": "stairs",
    "storefront": "storefront",
    "suitcase": "luggage",
    "suitcase_rolling": "luggage",
    "sun_horizon": "wb_twilight",
    "moon_star": "bedtime",
    "swirl_circle_righthalf_filled": "contrast",
    "circle_lefthalf_filled": "contrast",
    "circle_righthalf_filled": "contrast",
    "switch_2": "toggle_on",
    "tablecells": "table",
    "takeoutbag_cup_straw": "takeout_dining",
    "teddybear": "toys",
    "tent": "camping",
    "terminal": "terminal",
    "theatermasks": "theater_comedy",
    "togglepower": "power_settings_new",
    "touchid": "fingerprint",
    "toothbrush": "dentistry",
    "tram": "tram",
    "train_side_front_car": "train",
    "trophy": "trophy",
    "truck_box": "local_shipping",
    "tshirt": "apparel",
    "video_slash": "videocam_off",
    "wallet_pass": "wallet",
    "watch_analog": "watch",
    "water_waves": "water",
    "waterbottle": "water_bottle",
    "wave_3_right": "contactless",
    "wineglass": "wine_bar",
    "wrench_adjustable": "build",
    "wrench_screwdriver": "handyman",
    "screwdriver": "build",
    "xbox_logo": "sports_esports",
    "translate": "translate",
    "microphone": "mic",
    "microphone_slash": "mic_off",
    "music_microphone": "mic_external_on",
    "livephoto": "motion_photos_on",
    "camera_macro": "local_florist",
    "camera_aperture": "camera",
    "photo_badge_plus": "add_photo_alternate",
    "person_badge_key": "passkey",
    "person_badge_shield_checkmark": "admin_panel_settings",
    "person_fill_checkmark": "how_to_reg",
    "person_fill_questionmark": "person_search",
    "person_wave_2": "record_voice_over",
    "person_line_dotted_person": "social_distance",
    "antenna_radiowaves_left_right": "cell_tower",
    "dot_radiowaves_up_forward": "nfc",
    "rectangle_portrait_arrow_right": "logout",
    "rectangle_portrait_arrow_forward": "logout",
    "iphone_radiowaves_left_right": "mobile_vibrate",
    "iphone_gen3_radiowaves_left_right": "mobile_vibrate",
    "point_topleft_down_curvedto_point_bottomright_up": "route",
    "point_topleft_down_to_point_bottomright_curvepath": "route",
    "doc_badge_plus": "note_add",
    "doc_badge_arrow_up": "upload_file",
    "document_badge_plus": "note_add",
    "externaldrive_badge_plus": "hard_drive",
    "arrow_up_heart": "heart_plus",
    "arrow_down_heart": "heart_minus",
    "arrow_triangle_branch": "account_tree",
    "arrow_triangle_merge": "merge",
    "arrow_triangle_turn_up_right_diamond": "directions",
    "arrow_triangle_2_circlepath_camera": "flip_camera_ios",
    "building_2_crop_circle": "apartment",
    "calendar_badge_clock": "event_upcoming",
    "calendar_badge_checkmark": "event_available",
    "checkmark_gobackward": "published_with_changes",
    "exclamationmark_arrow_triangle_2_circlepath": "sync_problem",
    "exclamationmark_icloud": "cloud_alert",
    "bubble_left_exclamationmark_bubble_right": "feedback",
    "laser_burst": "flare",
    "lifepreserver": "support",
    "location_magnifyingglass": "location_searching",
    "mappin_slash": "location_off",
    "minus_magnifyingglass": "zoom_out",
    "plus_magnifyingglass": "zoom_in",
    "popcorn": "movie",
    "sensor": "sensors",
    "sos": "sos",
    "square_3_layers_3d": "layers",
    "subtitles": "subtitles",
    "tv_slash": "tv_off",
    "cloud_slash": "cloud_off",
    "visionpro": "head_mounted_device",
    "macbook": "laptop_mac",
    "macmini": "host",
    "homepod": "nest_mini",
    "appletv": "tv_gen",
    "gamecontroller_dpad": "gamepad",
    "arcade_stick": "joystick",
    "dpad": "gamepad",
    "atom": "genetics",
    "allergens": "allergy",
    "ladybug": "bug_report",
    "ant_trail": "pest_control",
    "microbe": "coronavirus",
    "lungs": "pulmonology",
    "bed_double_circle": "bed",
    "bandage_circle": "healing",
    "dollarsign_bank_building": "account_balance",
    "chineseyuanrenminbisign": "currency_yuan",
    "bitcoinsign": "currency_bitcoin",
}


def draw(path: str, a: float, d: float, e: float, f: float):
    pen = TTGlyphPen(None)
    parse_path(path, TransformPen(Cu2QuPen(pen, 1.0, reverse_direction=True), (a, 0, 0, d, e, f)))
    return pen.glyph()


source = TTFont(BASE / "fonts" / "Framework7Icons-Regular.ttf")
shapes = source.getGlyphSet()
glyphs = {}
for name in sorted(p.stem for p in (BASE / "svg").glob("*.svg")):
    if SKIP.match(name) or name not in shapes:
        continue
    record = DecomposingRecordingPen(shapes)
    shapes[name].draw(record)
    pen = TTGlyphPen(None)
    k = UPM / 512
    record.replay(TransformPen(pen, (k, 0, 0, k, 0, 63 * k)))
    glyphs[name] = pen.glyph()


def material(name: str, fill: bool) -> str | None:
    file = EXTRA / f"{name}{'-fill' if fill else ''}.svg"
    if not file.exists():
        return None
    return " ".join(re.findall(r'\bd="([^"]+)"', file.read_text(encoding="utf-8")))


missing = []
K = 1.06
for table, solid in ((SOLID, True), (PAIRS, False)):
    for key, name in table.items():
        for suffix, fill in (("", solid), ("_fill", True)):
            path = material(name, fill)
            if path is None:
                missing.append(name)
                continue
            if key + suffix in glyphs:
                continue
            side = UPM * K / 960
            glyphs[key + suffix] = draw(path, side, -side, UPM * (1 - K) / 2, UPM * (1 - K) / 2)

order = [".notdef", *glyphs]
builder = FontBuilder(UPM, isTTF=True)
builder.setupGlyphOrder(order)
builder.setupCharacterMap({0xF0000 + i: name for i, name in enumerate(glyphs)})
empty = TTGlyphPen(None).glyph()
builder.setupGlyf({".notdef": empty, **glyphs})
table = builder.font["glyf"]
rows = []
for name in glyphs:
    g = table[name]
    g.recalcBounds(table)
    step = UPM / 56
    box = [round(g.xMin / step), round(56 - g.yMax / step), round(g.xMax / step), round(56 - g.yMin / step)]
    rows.append(name + " " + "".join(chr(48 + max(0, min(56, v))) for v in box))
builder.setupHorizontalMetrics({n: (UPM, 0 if n == ".notdef" else table[n].xMin) for n in order})
builder.setupHorizontalHeader(ascent=UPM, descent=0)
builder.setupNameTable({"familyName": "XWinCode Symbols", "styleName": "Regular"})
builder.setupOS2(sTypoAscender=UPM, sTypoDescender=0, usWinAscent=UPM, usWinDescent=0)
builder.setupPost(keepGlyphNames=False)
builder.font.flavor = "woff2"
builder.save(ROOT / "src" / "assets" / "symbols" / "symbols.woff2")
out = "export const GLYPHS =\n  " + repr("\n".join(rows)).replace("'", '"') + ";\n"
(ROOT / "src" / "lib" / "preview" / "glyphs.ts").write_text(out, encoding="utf-8", newline="\n")
print(len(glyphs), "glyphs; missing:", " ".join(sorted(set(missing))))
