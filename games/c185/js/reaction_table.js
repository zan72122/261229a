/**
 * js/reaction_table.js
 * Rust-style Declarative Data Tables for:
 *   1. Ingredients (6) & Utensils (2) -> 166 Exhaustive Multisets -> 12 Dishes
 *   2. Animal Species (6) x Dish Reaction Profiles (5) -> 30 Distinct Reactions (>= 24 required)
 *   3. Stage Customer Orders (3 Stages, 12 Orders) & 3 Finale Paintings
 *
 * Runtime resolution performs pure O(1) table lookups with ZERO nested if/else trees.
 */
(function (root) {
  'use strict';

  // -------------------------------------------------------------------------
  // 1. Ingredient & Utensil Catalogs (6 Ingredients, 2 Utensil Families)
  // -------------------------------------------------------------------------
  const INGREDIENTS = Object.freeze({
    tomato: Object.freeze({
      id: 'tomato',
      kind: 'EARNEST',
      oklch: [0.58, 0.21, 28],
      weights: Object.freeze({ fire: 0, puff: 0, prism: 0, savory: 3, creamy: 0, sweet: 0 })
    }),
    cheese: Object.freeze({
      id: 'cheese',
      kind: 'EARNEST',
      oklch: [0.80, 0.17, 86],
      weights: Object.freeze({ fire: 0, puff: 0, prism: 0, savory: 1, creamy: 3, sweet: 0 })
    }),
    strawberry: Object.freeze({
      id: 'strawberry',
      kind: 'EARNEST',
      oklch: [0.60, 0.22, 12],
      weights: Object.freeze({ fire: 0, puff: 0, prism: 0, savory: 0, creamy: 0, sweet: 3 })
    }),
    chili: Object.freeze({
      id: 'chili',
      kind: 'WACKY',
      oklch: [0.53, 0.24, 32],
      weights: Object.freeze({ fire: 5, puff: 0, prism: 0, savory: 1, creamy: 0, sweet: 0 })
    }),
    marshmallow: Object.freeze({
      id: 'marshmallow',
      kind: 'WACKY',
      oklch: [0.88, 0.06, 250],
      weights: Object.freeze({ fire: 0, puff: 5, prism: 0, savory: 0, creamy: 1, sweet: 1 })
    }),
    rainbow_shroom: Object.freeze({
      id: 'rainbow_shroom',
      kind: 'WACKY',
      oklch: [0.68, 0.22, 315],
      weights: Object.freeze({ fire: 0, puff: 0, prism: 6, savory: 0, creamy: 0, sweet: 0 })
    })
  });

  const INGREDIENT_IDS = Object.freeze(Object.keys(INGREDIENTS));
  const UTENSIL_TYPES = Object.freeze(['pot', 'plate']);

  const ANIMALS = Object.freeze([
    'bear',
    'rabbit',
    'frog',
    'pig',
    'penguin',
    'lion_king'
  ]);

  // -------------------------------------------------------------------------
  // 2. 12 Finished 3D Dishes (6 Earnest Standard + 6 Wacky Runaway)
  // -------------------------------------------------------------------------
  const DISH_CATALOG = Object.freeze({
    // 6 Earnest Dishes
    DISH_TOMATO_SOUP: Object.freeze({
      id: 'DISH_TOMATO_SOUP',
      utensil: 'pot',
      category: 'EARNEST',
      baseProfile: 'EARNEST',
      meshShape: 'SOUP_BOWL_RED',
      primaryOklch: [0.56, 0.20, 29],
      accentOklch: [0.72, 0.16, 142]
    }),
    DISH_CHEESE_STEW: Object.freeze({
      id: 'DISH_CHEESE_STEW',
      utensil: 'pot',
      category: 'EARNEST',
      baseProfile: 'EARNEST',
      meshShape: 'CREAM_STEW_GOLD',
      primaryOklch: [0.81, 0.16, 85],
      accentOklch: [0.62, 0.19, 34]
    }),
    DISH_BERRY_COMPOTE: Object.freeze({
      id: 'DISH_BERRY_COMPOTE',
      utensil: 'pot',
      category: 'EARNEST',
      baseProfile: 'EARNEST',
      meshShape: 'COMPOTE_RUBY',
      primaryOklch: [0.55, 0.22, 10],
      accentOklch: [0.88, 0.08, 90]
    }),
    DISH_CAPRESE_SALAD: Object.freeze({
      id: 'DISH_CAPRESE_SALAD',
      utensil: 'plate',
      category: 'EARNEST',
      baseProfile: 'EARNEST',
      meshShape: 'SALAD_STACK',
      primaryOklch: [0.60, 0.20, 28],
      accentOklch: [0.86, 0.12, 92]
    }),
    DISH_CHEESE_TART: Object.freeze({
      id: 'DISH_CHEESE_TART',
      utensil: 'plate',
      category: 'EARNEST',
      baseProfile: 'EARNEST',
      meshShape: 'CROWN_TART_GOLD',
      primaryOklch: [0.79, 0.17, 82],
      accentOklch: [0.64, 0.14, 56]
    }),
    DISH_STRAWBERRY_CAKE: Object.freeze({
      id: 'DISH_STRAWBERRY_CAKE',
      utensil: 'plate',
      category: 'EARNEST',
      baseProfile: 'EARNEST',
      meshShape: 'SHORTCAKE_BERRY',
      primaryOklch: [0.89, 0.05, 85],
      accentOklch: [0.59, 0.22, 14]
    }),

    // 6 Wacky Runaway Dishes
    DISH_MAGMA_CHILI_POT: Object.freeze({
      id: 'DISH_MAGMA_CHILI_POT',
      utensil: 'pot',
      category: 'WACKY',
      baseProfile: 'WACKY_FIRE',
      meshShape: 'MAGMA_BUBBLE_POT',
      primaryOklch: [0.54, 0.24, 32],
      accentOklch: [0.78, 0.19, 75]
    }),
    DISH_SPARK_CHILI_PLATTER: Object.freeze({
      id: 'DISH_SPARK_CHILI_PLATTER',
      utensil: 'plate',
      category: 'WACKY',
      baseProfile: 'WACKY_FIRE',
      meshShape: 'VOLCANO_CURRY_PLATE',
      primaryOklch: [0.57, 0.23, 36],
      accentOklch: [0.82, 0.18, 88]
    }),
    DISH_CLOUD_BUBBLE_SOUP: Object.freeze({
      id: 'DISH_CLOUD_BUBBLE_SOUP',
      utensil: 'pot',
      category: 'WACKY',
      baseProfile: 'WACKY_PUFF',
      meshShape: 'CLOUD_FOAM_BOWL',
      primaryOklch: [0.80, 0.11, 232],
      accentOklch: [0.91, 0.06, 330]
    }),
    DISH_BALLOON_SOUFFLE: Object.freeze({
      id: 'DISH_BALLOON_SOUFFLE',
      utensil: 'plate',
      category: 'WACKY',
      baseProfile: 'WACKY_PUFF',
      meshShape: 'PUFF_BALLOON_JELLY',
      primaryOklch: [0.78, 0.13, 210],
      accentOklch: [0.86, 0.11, 350]
    }),
    DISH_AURORA_SHROOM_POT: Object.freeze({
      id: 'DISH_AURORA_SHROOM_POT',
      utensil: 'pot',
      category: 'WACKY',
      baseProfile: 'WACKY_PRISM',
      meshShape: 'AURORA_SWIRL_BOWL',
      primaryOklch: [0.67, 0.22, 310],
      accentOklch: [0.78, 0.18, 165]
    }),
    DISH_RAINBOW_AFRO_PARFAIT: Object.freeze({
      id: 'DISH_RAINBOW_AFRO_PARFAIT',
      utensil: 'plate',
      category: 'WACKY',
      baseProfile: 'WACKY_PRISM',
      meshShape: 'PRISM_TOWER_PARFAIT',
      primaryOklch: [0.72, 0.21, 335],
      accentOklch: [0.80, 0.18, 130]
    })
  });

  // -------------------------------------------------------------------------
  // 3. Exhaustive Combination Table Builder (166 keys -> 12 Dishes)
  //    Builds a flat frozen lookup map at module load time so runtime execution
  //    only performs `COMBINATION_TO_DISH_TABLE[canonicalKey]`.
  // -------------------------------------------------------------------------
  const EXACT_EARNEST_RECIPES = Object.freeze({
    'pot:tomato': 'DISH_TOMATO_SOUP',
    'pot:tomato,tomato': 'DISH_TOMATO_SOUP',
    'pot:tomato,tomato,tomato': 'DISH_TOMATO_SOUP',

    'pot:cheese': 'DISH_CHEESE_STEW',
    'pot:cheese,cheese': 'DISH_CHEESE_STEW',
    'pot:cheese,cheese,cheese': 'DISH_CHEESE_STEW',
    'pot:cheese,tomato': 'DISH_CHEESE_STEW',
    'pot:cheese,cheese,tomato': 'DISH_CHEESE_STEW',
    'pot:cheese,tomato,tomato': 'DISH_CHEESE_STEW',

    'pot:strawberry': 'DISH_BERRY_COMPOTE',
    'pot:strawberry,strawberry': 'DISH_BERRY_COMPOTE',
    'pot:strawberry,strawberry,strawberry': 'DISH_BERRY_COMPOTE',
    'pot:cheese,strawberry': 'DISH_BERRY_COMPOTE',

    'plate:tomato': 'DISH_CAPRESE_SALAD',
    'plate:tomato,tomato': 'DISH_CAPRESE_SALAD',
    'plate:tomato,tomato,tomato': 'DISH_CAPRESE_SALAD',
    'plate:cheese,tomato': 'DISH_CAPRESE_SALAD',
    'plate:cheese,tomato,tomato': 'DISH_CAPRESE_SALAD',

    'plate:cheese': 'DISH_CHEESE_TART',
    'plate:cheese,cheese': 'DISH_CHEESE_TART',
    'plate:cheese,cheese,cheese': 'DISH_CHEESE_TART',
    'plate:cheese,cheese,tomato': 'DISH_CHEESE_TART',

    'plate:strawberry': 'DISH_STRAWBERRY_CAKE',
    'plate:strawberry,strawberry': 'DISH_STRAWBERRY_CAKE',
    'plate:strawberry,strawberry,strawberry': 'DISH_STRAWBERRY_CAKE',
    'plate:cheese,strawberry': 'DISH_STRAWBERRY_CAKE',
    'plate:cheese,cheese,strawberry': 'DISH_STRAWBERRY_CAKE',
    'plate:cheese,strawberry,strawberry': 'DISH_STRAWBERRY_CAKE'
  });

  // Weird earnest clashes (e.g. tomato + strawberry together!) also produce fun wacky prism/puff dishes!
  const WACKY_PROFILE_TO_DISH = Object.freeze({
    'pot:WACKY_FIRE': 'DISH_MAGMA_CHILI_POT',
    'plate:WACKY_FIRE': 'DISH_SPARK_CHILI_PLATTER',
    'pot:WACKY_PUFF': 'DISH_CLOUD_BUBBLE_SOUP',
    'plate:WACKY_PUFF': 'DISH_BALLOON_SOUFFLE',
    'pot:WACKY_PRISM': 'DISH_AURORA_SHROOM_POT',
    'plate:WACKY_PRISM': 'DISH_RAINBOW_AFRO_PARFAIT'
  });

  function canonicalComboKey(utensil, ingredientList) {
    const sorted = ingredientList.slice(0, 3).sort();
    return utensil + ':' + sorted.join(',');
  }

  const COMBINATION_TO_DISH_TABLE = (function buildCombinationTable() {
    const map = {};
    const multisets = [];
    const n = INGREDIENT_IDS.length;

    for (let i = 0; i < n; i++) {
      multisets.push([INGREDIENT_IDS[i]]);
      for (let j = i; j < n; j++) {
        multisets.push([INGREDIENT_IDS[i], INGREDIENT_IDS[j]]);
        for (let k = j; k < n; k++) {
          multisets.push([INGREDIENT_IDS[i], INGREDIENT_IDS[j], INGREDIENT_IDS[k]]);
        }
      }
    }

    for (let u = 0; u < UTENSIL_TYPES.length; u++) {
      const utensil = UTENSIL_TYPES[u];
      for (let m = 0; m < multisets.length; m++) {
        const combo = multisets[m];
        const key = canonicalComboKey(utensil, combo);

        if (EXACT_EARNEST_RECIPES[key]) {
          map[key] = EXACT_EARNEST_RECIPES[key];
        } else {
          // Score fire vs puff vs prism from declarative ingredient weights
          let fire = 0;
          let puff = 0;
          let prism = 0;
          for (let c = 0; c < combo.length; c++) {
            const w = INGREDIENTS[combo[c]].weights;
            fire += w.fire;
            puff += w.puff;
            prism += w.prism;
          }
          // Tomato + Strawberry clash without explicit wacky item becomes fun prism/puff fusion
          const dominant = (prism > 0 && prism >= fire && prism >= puff)
            ? 'WACKY_PRISM'
            : (fire > 0 && fire >= puff)
              ? 'WACKY_FIRE'
              : (puff > 0 ? 'WACKY_PUFF' : 'WACKY_PRISM');
          map[key] = WACKY_PROFILE_TO_DISH[utensil + ':' + dominant];
        }
      }
    }
    return Object.freeze(map);
  })();

  // Boil-over contamination promotion table (when stove is in STOVE_RAINBOW_BOILOVER)
  const BOILOVER_PROMOTION_TABLE = Object.freeze({
    pot: 'DISH_AURORA_SHROOM_POT',
    plate: 'DISH_RAINBOW_AFRO_PARFAIT'
  });

  // -------------------------------------------------------------------------
  // 4. 30-Entry Reaction Lookup Table (6 Animals x 5 Reaction Profiles = 30!)
  //    Profiles:
  //      - ORDER_MATCH  (6 entries: delighted signature dance + regular flower)
  //      - EARNEST_ALT  (6 entries: tasty wrong-order comical surprise + light puff)
  //      - WACKY_FIRE   (6 entries: comical fire breath / rocket hop / volcano mane)
  //      - WACKY_PUFF   (6 entries: balloon float / giant soap bubble / cloud spin)
  //      - WACKY_PRISM  (6 entries: rainbow shimmer / prism party / giant rainbow afro)
  // -------------------------------------------------------------------------
  const REACTION_TABLE = Object.freeze({
    // ==================== 1. BEAR (クマ) ====================
    'bear:ORDER_MATCH': Object.freeze({
      id: 'RX_01_BEAR_DELIGHT',
      species: 'bear',
      profile: 'ORDER_MATCH',
      isRunaway: false,
      rigMotion: 'HAPPY_BOUNCE_CLAP',
      vfx: 'HEART_FLOWER_NOTES',
      morph: Object.freeze({ scaleX: 1.08, scaleY: 1.12, floatY: 0.18, hatJump: 0.25, afroScale: 0, rainbowTint: false }),
      sfx: 'CHORD_WARM_MARIMBA',
      flowerGain: 1,
      unlockCardSpecies: null,
      messSpawns: Object.freeze([]),
      triggersKingAfro: false
    }),
    'bear:EARNEST_ALT': Object.freeze({
      id: 'RX_02_BEAR_TUMMY_DRUM',
      species: 'bear',
      profile: 'EARNEST_ALT',
      isRunaway: true,
      rigMotion: 'BELLY_DRUM_HOP',
      vfx: 'FLOUR_STAR_PUFF',
      morph: Object.freeze({ scaleX: 1.24, scaleY: 1.15, floatY: 0.24, hatJump: 0.45, afroScale: 0, rainbowTint: false }),
      sfx: 'BOING_TIMPANI',
      flowerGain: 0,
      unlockCardSpecies: 'bear',
      messSpawns: Object.freeze(['FLOUR_PUFF']),
      triggersKingAfro: false
    }),
    'bear:WACKY_FIRE': Object.freeze({
      id: 'RX_03_BEAR_STAR_FIRE_BREATH',
      species: 'bear',
      profile: 'WACKY_FIRE',
      isRunaway: true,
      rigMotion: 'FIRE_BREATH_HAT_POP',
      vfx: 'STAR_FLAME_CONE',
      morph: Object.freeze({ scaleX: 1.18, scaleY: 1.22, floatY: 0.35, hatJump: 1.15, afroScale: 0, rainbowTint: false }),
      sfx: 'WHOOSH_BRASS_POP',
      flowerGain: 0,
      unlockCardSpecies: 'bear',
      messSpawns: Object.freeze(['SAUCE_SPLASH', 'FLOUR_PUFF']),
      triggersKingAfro: false
    }),
    'bear:WACKY_PUFF': Object.freeze({
      id: 'RX_04_BEAR_HONEY_BLIMP',
      species: 'bear',
      profile: 'WACKY_PUFF',
      isRunaway: true,
      rigMotion: 'BALLOON_FLOAT_SPIN',
      vfx: 'SOAP_BUBBLE_BURST',
      morph: Object.freeze({ scaleX: 1.65, scaleY: 1.55, floatY: 1.05, hatJump: 0.6, afroScale: 0, rainbowTint: false }),
      sfx: 'BALLOON_SQUEAK_CHIME',
      flowerGain: 0,
      unlockCardSpecies: 'bear',
      messSpawns: Object.freeze(['SOAP_FOAM', 'FLOUR_PUFF']),
      triggersKingAfro: false
    }),
    'bear:WACKY_PRISM': Object.freeze({
      id: 'RX_05_BEAR_DISCO_SPARKLE',
      species: 'bear',
      profile: 'WACKY_PRISM',
      isRunaway: true,
      rigMotion: 'RAINBOW_SHIMMER_STEP',
      vfx: 'PRISM_STAR_FOUNTAIN',
      morph: Object.freeze({ scaleX: 1.20, scaleY: 1.25, floatY: 0.48, hatJump: 0.85, afroScale: 0.75, rainbowTint: true }),
      sfx: 'SPARKLE_GLOCKEN_FANFARE',
      flowerGain: 0,
      unlockCardSpecies: 'bear',
      messSpawns: Object.freeze(['RAINBOW_DUST', 'SAUCE_SPLASH']),
      triggersKingAfro: false
    }),

    // ==================== 2. RABBIT (ウサギ) ====================
    'rabbit:ORDER_MATCH': Object.freeze({
      id: 'RX_06_RABBIT_EAR_WIGGLE',
      species: 'rabbit',
      profile: 'ORDER_MATCH',
      isRunaway: false,
      rigMotion: 'HAPPY_BOUNCE_CLAP',
      vfx: 'HEART_FLOWER_NOTES',
      morph: Object.freeze({ scaleX: 1.06, scaleY: 1.14, floatY: 0.28, earSpin: 1.0, afroScale: 0, rainbowTint: false }),
      sfx: 'CHORD_WARM_MARIMBA',
      flowerGain: 1,
      unlockCardSpecies: null,
      messSpawns: Object.freeze([]),
      triggersKingAfro: false
    }),
    'rabbit:EARNEST_ALT': Object.freeze({
      id: 'RX_07_RABBIT_POGO_BOING',
      species: 'rabbit',
      profile: 'EARNEST_ALT',
      isRunaway: true,
      rigMotion: 'HIGH_POGO_HOP',
      vfx: 'FLOUR_STAR_PUFF',
      morph: Object.freeze({ scaleX: 1.12, scaleY: 1.32, floatY: 0.82, earSpin: 4.0, afroScale: 0, rainbowTint: false }),
      sfx: 'BOING_TIMPANI',
      flowerGain: 0,
      unlockCardSpecies: 'rabbit',
      messSpawns: Object.freeze(['SAUCE_SPLASH']),
      triggersKingAfro: false
    }),
    'rabbit:WACKY_FIRE': Object.freeze({
      id: 'RX_08_RABBIT_ROCKET_EARS',
      species: 'rabbit',
      profile: 'WACKY_FIRE',
      isRunaway: true,
      rigMotion: 'FIRE_BREATH_HAT_POP',
      vfx: 'STAR_FLAME_CONE',
      morph: Object.freeze({ scaleX: 1.15, scaleY: 1.30, floatY: 0.95, earSpin: 10.0, afroScale: 0, rainbowTint: false }),
      sfx: 'WHOOSH_BRASS_POP',
      flowerGain: 0,
      unlockCardSpecies: 'rabbit',
      messSpawns: Object.freeze(['SAUCE_SPLASH', 'RAINBOW_DUST']),
      triggersKingAfro: false
    }),
    'rabbit:WACKY_PUFF': Object.freeze({
      id: 'RX_09_RABBIT_BALLOON_HELICOPTER',
      species: 'rabbit',
      profile: 'WACKY_PUFF',
      isRunaway: true,
      rigMotion: 'BALLOON_FLOAT_SPIN',
      vfx: 'SOAP_BUBBLE_BURST',
      morph: Object.freeze({ scaleX: 1.82, scaleY: 1.75, floatY: 1.38, earSpin: 14.0, afroScale: 0, rainbowTint: false }),
      sfx: 'BALLOON_SQUEAK_CHIME',
      flowerGain: 0,
      unlockCardSpecies: 'rabbit',
      messSpawns: Object.freeze(['SOAP_FOAM', 'FLOUR_PUFF']),
      triggersKingAfro: false
    }),
    'rabbit:WACKY_PRISM': Object.freeze({
      id: 'RX_10_RABBIT_AURORA_RIBBON',
      species: 'rabbit',
      profile: 'WACKY_PRISM',
      isRunaway: true,
      rigMotion: 'RAINBOW_SHIMMER_STEP',
      vfx: 'PRISM_STAR_FOUNTAIN',
      morph: Object.freeze({ scaleX: 1.25, scaleY: 1.28, floatY: 0.90, earSpin: 9.0, afroScale: 0.70, rainbowTint: true }),
      sfx: 'SPARKLE_GLOCKEN_FANFARE',
      flowerGain: 0,
      unlockCardSpecies: 'rabbit',
      messSpawns: Object.freeze(['RAINBOW_DUST', 'SOAP_FOAM']),
      triggersKingAfro: false
    }),

    // ==================== 3. FROG (カエル) ====================
    'frog:ORDER_MATCH': Object.freeze({
      id: 'RX_11_FROG_RIBBIT_SMILE',
      species: 'frog',
      profile: 'ORDER_MATCH',
      isRunaway: false,
      rigMotion: 'HAPPY_BOUNCE_CLAP',
      vfx: 'HEART_FLOWER_NOTES',
      morph: Object.freeze({ scaleX: 1.10, scaleY: 1.10, floatY: 0.22, cheekPuff: 1.2, afroScale: 0, rainbowTint: false }),
      sfx: 'CHORD_WARM_MARIMBA',
      flowerGain: 1,
      unlockCardSpecies: null,
      messSpawns: Object.freeze([]),
      triggersKingAfro: false
    }),
    'frog:EARNEST_ALT': Object.freeze({
      id: 'RX_12_FROG_TRUMPET_CHEEKS',
      species: 'frog',
      profile: 'EARNEST_ALT',
      isRunaway: true,
      rigMotion: 'CHEEK_TRUMPET_STEP',
      vfx: 'SOAP_BUBBLE_BURST',
      morph: Object.freeze({ scaleX: 1.32, scaleY: 1.18, floatY: 0.36, cheekPuff: 2.2, afroScale: 0, rainbowTint: false }),
      sfx: 'TRUMPET_TOOT_FUNNY',
      flowerGain: 0,
      unlockCardSpecies: 'frog',
      messSpawns: Object.freeze(['SOAP_FOAM']),
      triggersKingAfro: false
    }),
    'frog:WACKY_FIRE': Object.freeze({
      id: 'RX_13_FROG_STEAM_WHISTLE_FLAME',
      species: 'frog',
      profile: 'WACKY_FIRE',
      isRunaway: true,
      rigMotion: 'FIRE_BREATH_HAT_POP',
      vfx: 'STAR_FLAME_CONE',
      morph: Object.freeze({ scaleX: 1.36, scaleY: 1.25, floatY: 0.55, cheekPuff: 2.4, afroScale: 0, rainbowTint: false }),
      sfx: 'WHOOSH_BRASS_POP',
      flowerGain: 0,
      unlockCardSpecies: 'frog',
      messSpawns: Object.freeze(['SAUCE_SPLASH', 'SOAP_FOAM']),
      triggersKingAfro: false
    }),
    'frog:WACKY_PUFF': Object.freeze({
      id: 'RX_14_FROG_BEACHBALL_BOUNCE',
      species: 'frog',
      profile: 'WACKY_PUFF',
      isRunaway: true,
      rigMotion: 'BALLOON_FLOAT_SPIN',
      vfx: 'SOAP_BUBBLE_BURST',
      morph: Object.freeze({ scaleX: 1.78, scaleY: 1.72, floatY: 1.22, cheekPuff: 2.6, afroScale: 0, rainbowTint: false }),
      sfx: 'BALLOON_SQUEAK_CHIME',
      flowerGain: 0,
      unlockCardSpecies: 'frog',
      messSpawns: Object.freeze(['SOAP_FOAM', 'SAUCE_SPLASH']),
      triggersKingAfro: false
    }),
    'frog:WACKY_PRISM': Object.freeze({
      id: 'RX_15_FROG_RAINBOW_BRASS_DANCE',
      species: 'frog',
      profile: 'WACKY_PRISM',
      isRunaway: true,
      rigMotion: 'RAINBOW_SHIMMER_STEP',
      vfx: 'PRISM_STAR_FOUNTAIN',
      morph: Object.freeze({ scaleX: 1.28, scaleY: 1.30, floatY: 0.65, cheekPuff: 2.3, afroScale: 0.68, rainbowTint: true }),
      sfx: 'TRUMPET_TOOT_FUNNY',
      flowerGain: 0,
      unlockCardSpecies: 'frog',
      messSpawns: Object.freeze(['RAINBOW_DUST', 'SOAP_FOAM']),
      triggersKingAfro: false
    }),

    // ==================== 4. PIG (ブタ) ====================
    'pig:ORDER_MATCH': Object.freeze({
      id: 'RX_16_PIG_HAPPY_TWIRL',
      species: 'pig',
      profile: 'ORDER_MATCH',
      isRunaway: false,
      rigMotion: 'HAPPY_BOUNCE_CLAP',
      vfx: 'HEART_FLOWER_NOTES',
      morph: Object.freeze({ scaleX: 1.08, scaleY: 1.10, floatY: 0.20, bubbleShell: 0, afroScale: 0, rainbowTint: false }),
      sfx: 'CHORD_WARM_MARIMBA',
      flowerGain: 1,
      unlockCardSpecies: null,
      messSpawns: Object.freeze([]),
      triggersKingAfro: false
    }),
    'pig:EARNEST_ALT': Object.freeze({
      id: 'RX_17_PIG_SNORT_CONFETTI',
      species: 'pig',
      profile: 'EARNEST_ALT',
      isRunaway: true,
      rigMotion: 'BUBBLE_HICCUP_BOUNCE',
      vfx: 'FLOUR_STAR_PUFF',
      morph: Object.freeze({ scaleX: 1.22, scaleY: 1.20, floatY: 0.34, bubbleShell: 0.7, afroScale: 0, rainbowTint: false }),
      sfx: 'BUBBLE_HICCUP_POP',
      flowerGain: 0,
      unlockCardSpecies: 'pig',
      messSpawns: Object.freeze(['FLOUR_PUFF']),
      triggersKingAfro: false
    }),
    'pig:WACKY_FIRE': Object.freeze({
      id: 'RX_18_PIG_SIZZLE_SAMBA',
      species: 'pig',
      profile: 'WACKY_FIRE',
      isRunaway: true,
      rigMotion: 'FIRE_BREATH_HAT_POP',
      vfx: 'STAR_FLAME_CONE',
      morph: Object.freeze({ scaleX: 1.24, scaleY: 1.26, floatY: 0.45, bubbleShell: 0, afroScale: 0, rainbowTint: false }),
      sfx: 'WHOOSH_BRASS_POP',
      flowerGain: 0,
      unlockCardSpecies: 'pig',
      messSpawns: Object.freeze(['SAUCE_SPLASH', 'FLOUR_PUFF']),
      triggersKingAfro: false
    }),
    'pig:WACKY_PUFF': Object.freeze({
      id: 'RX_19_PIG_GIANT_BUBBLE_HICCUP',
      species: 'pig',
      profile: 'WACKY_PUFF',
      isRunaway: true,
      rigMotion: 'BUBBLE_HICCUP_BOUNCE',
      vfx: 'SOAP_BUBBLE_BURST',
      morph: Object.freeze({ scaleX: 1.55, scaleY: 1.52, floatY: 1.18, bubbleShell: 1.45, afroScale: 0, rainbowTint: false }),
      sfx: 'BUBBLE_HICCUP_POP',
      flowerGain: 0,
      unlockCardSpecies: 'pig',
      messSpawns: Object.freeze(['SOAP_FOAM', 'SOAP_FOAM']),
      triggersKingAfro: false
    }),
    'pig:WACKY_PRISM': Object.freeze({
      id: 'RX_20_PIG_MIRRORBALL_BOOGIE',
      species: 'pig',
      profile: 'WACKY_PRISM',
      isRunaway: true,
      rigMotion: 'RAINBOW_SHIMMER_STEP',
      vfx: 'PRISM_STAR_FOUNTAIN',
      morph: Object.freeze({ scaleX: 1.30, scaleY: 1.30, floatY: 0.72, bubbleShell: 1.2, afroScale: 0.75, rainbowTint: true }),
      sfx: 'SPARKLE_GLOCKEN_FANFARE',
      flowerGain: 0,
      unlockCardSpecies: 'pig',
      messSpawns: Object.freeze(['RAINBOW_DUST', 'SOAP_FOAM']),
      triggersKingAfro: false
    }),

    // ==================== 5. PENGUIN (ペンギン) ====================
    'penguin:ORDER_MATCH': Object.freeze({
      id: 'RX_21_PENGUIN_FLIPPER_BOW',
      species: 'penguin',
      profile: 'ORDER_MATCH',
      isRunaway: false,
      rigMotion: 'HAPPY_BOUNCE_CLAP',
      vfx: 'HEART_FLOWER_NOTES',
      morph: Object.freeze({ scaleX: 1.06, scaleY: 1.12, floatY: 0.20, spinRate: 2.0, cloudHalo: false, afroScale: 0, rainbowTint: false }),
      sfx: 'CHORD_WARM_MARIMBA',
      flowerGain: 1,
      unlockCardSpecies: null,
      messSpawns: Object.freeze([]),
      triggersKingAfro: false
    }),
    'penguin:EARNEST_ALT': Object.freeze({
      id: 'RX_22_PENGUIN_BELLY_SLIDE_SPIN',
      species: 'penguin',
      profile: 'EARNEST_ALT',
      isRunaway: true,
      rigMotion: 'FIGURE_SKATE_SPIN',
      vfx: 'FLOUR_STAR_PUFF',
      morph: Object.freeze({ scaleX: 1.14, scaleY: 1.16, floatY: 0.30, spinRate: 11.0, cloudHalo: true, afroScale: 0, rainbowTint: false }),
      sfx: 'SKATE_TWINKLE_SWISH',
      flowerGain: 0,
      unlockCardSpecies: 'penguin',
      messSpawns: Object.freeze(['FLOUR_PUFF']),
      triggersKingAfro: false
    }),
    'penguin:WACKY_FIRE': Object.freeze({
      id: 'RX_23_PENGUIN_JET_TORCH_SPIN',
      species: 'penguin',
      profile: 'WACKY_FIRE',
      isRunaway: true,
      rigMotion: 'FIRE_BREATH_HAT_POP',
      vfx: 'STAR_FLAME_CONE',
      morph: Object.freeze({ scaleX: 1.18, scaleY: 1.24, floatY: 0.58, spinRate: 14.0, cloudHalo: false, afroScale: 0, rainbowTint: false }),
      sfx: 'WHOOSH_BRASS_POP',
      flowerGain: 0,
      unlockCardSpecies: 'penguin',
      messSpawns: Object.freeze(['SAUCE_SPLASH', 'FLOUR_PUFF']),
      triggersKingAfro: false
    }),
    'penguin:WACKY_PUFF': Object.freeze({
      id: 'RX_24_PENGUIN_SNOWCLOUD_BLIMP',
      species: 'penguin',
      profile: 'WACKY_PUFF',
      isRunaway: true,
      rigMotion: 'BALLOON_FLOAT_SPIN',
      vfx: 'SOAP_BUBBLE_BURST',
      morph: Object.freeze({ scaleX: 1.66, scaleY: 1.60, floatY: 1.24, spinRate: 10.0, cloudHalo: true, afroScale: 0, rainbowTint: false }),
      sfx: 'BALLOON_SQUEAK_CHIME',
      flowerGain: 0,
      unlockCardSpecies: 'penguin',
      messSpawns: Object.freeze(['SOAP_FOAM', 'FLOUR_PUFF']),
      triggersKingAfro: false
    }),
    'penguin:WACKY_PRISM': Object.freeze({
      id: 'RX_25_PENGUIN_RAINBOW_AXEL_SPIN',
      species: 'penguin',
      profile: 'WACKY_PRISM',
      isRunaway: true,
      rigMotion: 'FIGURE_SKATE_SPIN',
      vfx: 'PRISM_STAR_FOUNTAIN',
      morph: Object.freeze({ scaleX: 1.20, scaleY: 1.26, floatY: 0.76, spinRate: 18.0, cloudHalo: true, afroScale: 0.65, rainbowTint: true }),
      sfx: 'SKATE_TWINKLE_SWISH',
      flowerGain: 0,
      unlockCardSpecies: 'penguin',
      messSpawns: Object.freeze(['RAINBOW_DUST', 'FLOUR_PUFF']),
      triggersKingAfro: false
    }),

    // ==================== 6. LION KING (ライオンの王様) ====================
    'lion_king:ORDER_MATCH': Object.freeze({
      id: 'RX_26_KING_ROYAL_TOAST',
      species: 'lion_king',
      profile: 'ORDER_MATCH',
      isRunaway: false,
      rigMotion: 'ROYAL_DIGNIFIED_CHEER',
      vfx: 'HEART_FLOWER_NOTES',
      morph: Object.freeze({ scaleX: 1.12, scaleY: 1.14, floatY: 0.22, afroScale: 0, crownBounce: 0.2, rainbowTint: false }),
      sfx: 'ROYAL_TRUMPET_CHORD',
      flowerGain: 1,
      unlockCardSpecies: null,
      messSpawns: Object.freeze([]),
      triggersKingAfro: false
    }),
    'lion_king:EARNEST_ALT': Object.freeze({
      id: 'RX_27_KING_FLUFFY_GOLDEN_AFRO',
      species: 'lion_king',
      profile: 'EARNEST_ALT',
      isRunaway: true,
      rigMotion: 'ROYAL_AFRO_DANCE',
      vfx: 'PRISM_STAR_FOUNTAIN',
      morph: Object.freeze({ scaleX: 1.20, scaleY: 1.24, floatY: 0.42, afroScale: 1.35, crownBounce: 0.65, rainbowTint: true }),
      sfx: 'AFRO_FUNK_FANFARE',
      flowerGain: 0,
      unlockCardSpecies: 'lion_king',
      messSpawns: Object.freeze(['FLOUR_PUFF', 'RAINBOW_DUST']),
      triggersKingAfro: true
    }),
    'lion_king:WACKY_FIRE': Object.freeze({
      id: 'RX_28_KING_FIREWORK_SUN_AFRO',
      species: 'lion_king',
      profile: 'WACKY_FIRE',
      isRunaway: true,
      rigMotion: 'ROYAL_AFRO_DANCE',
      vfx: 'STAR_FLAME_CONE',
      morph: Object.freeze({ scaleX: 1.26, scaleY: 1.28, floatY: 0.56, afroScale: 1.55, crownBounce: 0.95, rainbowTint: true }),
      sfx: 'AFRO_FUNK_FANFARE',
      flowerGain: 0,
      unlockCardSpecies: 'lion_king',
      messSpawns: Object.freeze(['SAUCE_SPLASH', 'RAINBOW_DUST']),
      triggersKingAfro: true
    }),
    'lion_king:WACKY_PUFF': Object.freeze({
      id: 'RX_29_KING_CLOUD_COTTON_AFRO',
      species: 'lion_king',
      profile: 'WACKY_PUFF',
      isRunaway: true,
      rigMotion: 'ROYAL_AFRO_DANCE',
      vfx: 'SOAP_BUBBLE_BURST',
      morph: Object.freeze({ scaleX: 1.48, scaleY: 1.46, floatY: 0.95, afroScale: 1.72, crownBounce: 1.05, rainbowTint: true }),
      sfx: 'AFRO_FUNK_FANFARE',
      flowerGain: 0,
      unlockCardSpecies: 'lion_king',
      messSpawns: Object.freeze(['SOAP_FOAM', 'RAINBOW_DUST']),
      triggersKingAfro: true
    }),
    'lion_king:WACKY_PRISM': Object.freeze({
      id: 'RX_30_KING_MEGA_RAINBOW_AFRO',
      species: 'lion_king',
      profile: 'WACKY_PRISM',
      isRunaway: true,
      rigMotion: 'ROYAL_AFRO_DANCE',
      vfx: 'PRISM_STAR_FOUNTAIN',
      morph: Object.freeze({ scaleX: 1.32, scaleY: 1.36, floatY: 0.75, afroScale: 1.88, crownBounce: 1.20, rainbowTint: true }),
      sfx: 'AFRO_FUNK_FANFARE',
      flowerGain: 0,
      unlockCardSpecies: 'lion_king',
      messSpawns: Object.freeze(['RAINBOW_DUST', 'SAUCE_SPLASH', 'SOAP_FOAM']),
      triggersKingAfro: true
    })
  });

  // -------------------------------------------------------------------------
  // 5. Stage Customer Queue Table (3 Stages, 12 Orders Total)
  //    Stage 1: 1 seat, 3 sequential guests
  //    Stage 2: 3 simultaneous seats, 5 guests
  //    Stage 3: 4 simultaneous seats, 4 guests (including Lion King at center)
  // -------------------------------------------------------------------------
  const STAGE_CONFIG_TABLE = Object.freeze([
    Object.freeze({
      stageIndex: 0,
      stageId: 'STAGE_1_STALL',
      seatCount: 1,
      plateSlots: 1,
      totalOrders: 3,
      orders: Object.freeze([
        Object.freeze({ species: 'rabbit', utensil: 'plate', ingredients: Object.freeze(['strawberry']), targetDishId: 'DISH_STRAWBERRY_CAKE' }),
        Object.freeze({ species: 'bear', utensil: 'pot', ingredients: Object.freeze(['tomato', 'cheese']), targetDishId: 'DISH_CHEESE_STEW' }),
        Object.freeze({ species: 'frog', utensil: 'pot', ingredients: Object.freeze(['tomato']), targetDishId: 'DISH_TOMATO_SOUP' })
      ])
    }),
    Object.freeze({
      stageIndex: 1,
      stageId: 'STAGE_2_RESTAURANT',
      seatCount: 3,
      plateSlots: 2,
      totalOrders: 5,
      orders: Object.freeze([
        Object.freeze({ species: 'pig', utensil: 'plate', ingredients: Object.freeze(['cheese']), targetDishId: 'DISH_CHEESE_TART' }),
        Object.freeze({ species: 'penguin', utensil: 'plate', ingredients: Object.freeze(['cheese', 'strawberry']), targetDishId: 'DISH_STRAWBERRY_CAKE' }),
        Object.freeze({ species: 'bear', utensil: 'pot', ingredients: Object.freeze(['strawberry']), targetDishId: 'DISH_BERRY_COMPOTE' }),
        Object.freeze({ species: 'rabbit', utensil: 'plate', ingredients: Object.freeze(['tomato', 'cheese']), targetDishId: 'DISH_CAPRESE_SALAD' }),
        Object.freeze({ species: 'frog', utensil: 'pot', ingredients: Object.freeze(['cheese']), targetDishId: 'DISH_CHEESE_STEW' })
      ])
    }),
    Object.freeze({
      stageIndex: 2,
      stageId: 'STAGE_3_ROYAL_PARTY',
      seatCount: 4,
      plateSlots: 2,
      totalOrders: 4,
      orders: Object.freeze([
        Object.freeze({ species: 'bear', utensil: 'pot', ingredients: Object.freeze(['tomato']), targetDishId: 'DISH_TOMATO_SOUP' }),
        Object.freeze({ species: 'lion_king', utensil: 'plate', ingredients: Object.freeze(['cheese', 'strawberry']), targetDishId: 'DISH_STRAWBERRY_CAKE' }),
        Object.freeze({ species: 'pig', utensil: 'pot', ingredients: Object.freeze(['cheese', 'tomato']), targetDishId: 'DISH_CHEESE_STEW' }),
        Object.freeze({ species: 'penguin', utensil: 'plate', ingredients: Object.freeze(['tomato', 'cheese']), targetDishId: 'DISH_CAPRESE_SALAD' })
      ])
    })
  ]);

  // -------------------------------------------------------------------------
  // 6. Finale Painting Lookup Table (keyed by `${kingIsAfro}:${bothRich}`)
  // -------------------------------------------------------------------------
  const FINALE_PAINTING_TABLE = Object.freeze({
    'false:false': Object.freeze({
      id: 'FINALE_ROYAL_FLOWER_BANQUET',
      kingHasAfro: false,
      kingHasFlowerCrown: false,
      frameGlowOklch: [0.82, 0.16, 85]
    }),
    'false:true': Object.freeze({
      id: 'FINALE_ROYAL_FLOWER_BANQUET',
      kingHasAfro: false,
      kingHasFlowerCrown: true,
      frameGlowOklch: [0.84, 0.17, 92]
    }),
    'true:false': Object.freeze({
      id: 'FINALE_AFRO_BOOM_PARTY',
      kingHasAfro: true,
      kingHasFlowerCrown: false,
      frameGlowOklch: [0.74, 0.22, 325]
    }),
    'true:true': Object.freeze({
      id: 'FINALE_LEGENDARY_FESTIVAL',
      kingHasAfro: true,
      kingHasFlowerCrown: true,
      frameGlowOklch: [0.80, 0.21, 145]
    })
  });

  // -------------------------------------------------------------------------
  // 7. Pure Table Lookup API (Zero nested conditionals)
  // -------------------------------------------------------------------------
  function lookupDish(utensil, ingredients, boiloverInfused) {
    if (boiloverInfused) {
      const promotedId = BOILOVER_PROMOTION_TABLE[utensil] || 'DISH_RAINBOW_AFRO_PARFAIT';
      return DISH_CATALOG[promotedId];
    }
    const key = canonicalComboKey(utensil, ingredients);
    const dishId = COMBINATION_TO_DISH_TABLE[key] || 'DISH_RAINBOW_AFRO_PARFAIT';
    return DISH_CATALOG[dishId];
  }

  // Profile selector table keyed by `${dishCategory}:${isExactMatch}`
  const PROFILE_RESOLVE_TABLE = Object.freeze({
    'EARNEST:true': function () { return 'ORDER_MATCH'; },
    'EARNEST:false': function () { return 'EARNEST_ALT'; },
    'WACKY:true': function (dish) { return dish.baseProfile; },
    'WACKY:false': function (dish) { return dish.baseProfile; }
  });

  function lookupServeReaction(dish, order, species) {
    const isExactMatch = Boolean(order && dish.id === order.targetDishId && dish.category === 'EARNEST');
    const resolver = PROFILE_RESOLVE_TABLE[dish.category + ':' + String(isExactMatch)];
    const profile = resolver(dish);
    const reactionKey = species + ':' + profile;
    const reaction = REACTION_TABLE[reactionKey];
    return Object.freeze({
      dish: dish,
      isOrderMatch: isExactMatch,
      profile: profile,
      reactionKey: reactionKey,
      reaction: reaction
    });
  }

  function lookupFinalePainting(kingIsAfro, flowerCount, cardCount) {
    const bothRich = Boolean(flowerCount >= 6 && cardCount >= 4);
    const key = String(Boolean(kingIsAfro)) + ':' + String(bothRich);
    return FINALE_PAINTING_TABLE[key];
  }

  const ReactionTableModule = Object.freeze({
    INGREDIENTS: INGREDIENTS,
    INGREDIENT_IDS: INGREDIENT_IDS,
    UTENSIL_TYPES: UTENSIL_TYPES,
    ANIMALS: ANIMALS,
    DISH_CATALOG: DISH_CATALOG,
    COMBINATION_TO_DISH_TABLE: COMBINATION_TO_DISH_TABLE,
    REACTION_TABLE: REACTION_TABLE,
    STAGE_CONFIG_TABLE: STAGE_CONFIG_TABLE,
    FINALE_PAINTING_TABLE: FINALE_PAINTING_TABLE,
    canonicalComboKey: canonicalComboKey,
    lookupDish: lookupDish,
    lookupServeReaction: lookupServeReaction,
    lookupFinalePainting: lookupFinalePainting
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ReactionTableModule;
  }
  root.HentekoReactionTable = ReactionTableModule;
})(typeof window !== 'undefined' ? window : globalThis);
