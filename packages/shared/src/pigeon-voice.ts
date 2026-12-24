// What a pigeon "says". Pigeons do not talk: they make a sound, and a short text tells what they are doing.
// House rules: only pigeon sounds in the first part, no human sentences anywhere; funny, never blaming anybody for
// being away, and never about what people write to each other.
import type { PigeonPersonality } from './constants';
import type { HungerBand } from './pigeon';

/** Sound, then the gesture in Italian and in English. */
type Line = readonly [sound: string, it: string, en: string];

const SPEECH: Record<PigeonPersonality, Record<HungerBand, readonly Line[]>> = {
  grumpy: {
    content: [
      ['Coo.', 'guarda altrove, con dignità', 'looks the other way, with dignity'],
      ['Grr… coo.', 'gonfia le piume e occupa tutto il cornicione', 'puffs up and takes the whole ledge'],
      ['Coo. Coo.', 'controlla che il tetto sia in ordine', 'checks that the roof is in order'],
      ['Grr-coo.', 'fissa un altro piccione finché se ne va', 'stares at another pigeon until it leaves'],
      ['Mh-coo.', 'chiude un occhio solo', 'closes just one eye'],
    ],
    hungry: [
      ['Coo coo. Coo!', 'becca il davanzale, due volte', 'pecks the windowsill, twice'],
      ['Grr… coo coo.', 'fissa la ciotola vuota', 'stares at the empty bowl'],
      ['Coo?? Coo.', 'segue con gli occhi un cornetto di passaggio', 'follows a passing croissant with its eyes'],
      ['Grr. Coo.', 'gira intorno all’ultima briciola', 'circles the last crumb'],
    ],
    desperate: [
      ['GRRR-COO-COO!', 'becca lo schermo', 'pecks the screen'],
      ['Coo coo coo coo!!', 'rovescia la ciotola e aspetta', 'tips the bowl over and waits'],
      ['Grr… grr… COO!!', 'marcia avanti e indietro sul cornicione', 'marches up and down the ledge'],
    ],
  },
  affectionate: {
    content: [
      ['Coo coo~', 'si accoccola vicino vicino', 'snuggles up close'],
      ['Cu-cuuu', 'inclina la testa e chiude gli occhi', 'tilts its head and closes its eyes'],
      ['Coo… coo~', 'sistema un rametto nel nido', 'tidies a twig in the nest'],
      ['Cu-cu~', 'apre le ali come per un abbraccio', 'opens its wings as if for a hug'],
      ['Coo~ coo~', 'fa un inchino e un giretto', 'takes a bow and a little turn'],
    ],
    hungry: [
      ['Coo coo coo?', 'guarda la ciotola, poi te, poi la ciotola', 'looks at the bowl, then you, then the bowl'],
      ['Cu-cu-cuuu!', 'saltella verso le tue mani', 'hops towards your hands'],
      ['Coo… coooo', 'ti porta un rametto in cambio di una briciola', 'brings you a twig in exchange for a crumb'],
    ],
    desperate: [
      ['COO COO COO!!', 'sbatte le ali e non ti perde di vista', 'flaps its wings and never loses sight of you'],
      ['Cuuuuu-coo!!', 'si siede dentro la ciotola', 'sits down inside the bowl'],
      ['Coo coo coo coo!!', 'tira piano la manica con il becco', 'gently tugs at a sleeve with its beak'],
    ],
  },
  chaotic: {
    content: [
      ['COO?!', 'litiga con il proprio riflesso', 'argues with its own reflection'],
      ['Coo-coo-CAAW!', 'gira in tondo a tutta velocità', 'runs in circles at full speed'],
      ['Coo? Coo? Coo?', 'guarda in tre direzioni insieme', 'looks in three directions at once'],
      ['COO!', 'insegue la propria coda', 'chases its own tail'],
      ['Caaw-coo!', 'atterra a testa in giù, quasi', 'lands upside down, almost'],
    ],
    hungry: [
      ['COO! COO! COO!', 'assaggia un bottone', 'tastes a button'],
      ['Ca-ca-coo-coo!', 'cerca briciole anche in cielo', 'looks for crumbs in the sky too'],
      ['COOOOO?!', 'insegue una foglia: non era pizza', 'chases a leaf: it was not pizza'],
    ],
    desperate: [
      ['COOCOOCOOCOO!!!', 'prova a mangiare il vento', 'tries to eat the wind'],
      ['CAAW-COO-CAAW!', 'corre con la ciotola in testa', 'runs around with the bowl on its head'],
      ['COO! COO! COOOOO!', 'becca tutto, in ordine sparso', 'pecks everything, in no particular order'],
    ],
  },
  lazy: {
    content: [
      ['…coo', 'sbadiglia e si gira dall’altra parte', 'yawns and turns over'],
      ['Coooo…', 'mette la testa sotto l’ala', 'tucks its head under a wing'],
      ['Cu… co…', 'scivola piano giù dal tetto e si riaddormenta lì', 'slides slowly down the roof and falls asleep there'],
      ['…zzz-coo…', 'vola in sogno, con una zampa sola', 'flies in its dreams, moving one foot'],
    ],
    hungry: [
      ['Coo… coo…', 'guarda una briciola lontana e sospira', 'looks at a distant crumb and sighs'],
      ['…coo? Coo…', 'apre il becco e aspetta', 'opens its beak and waits'],
      ['Coooo… coo!', 'allunga il collo, ma non i piedi', 'stretches its neck, but not its feet'],
    ],
    desperate: [
      ['Coo… coo… coo…', 'si alza. Quasi.', 'gets up. Almost.'],
      ['Cuuu… cooo…', 'spinge la ciotola con una piuma', 'pushes the bowl with one feather'],
      ['…coo!! …coo…', 'fa tre passi, un record', 'takes three steps, a record'],
    ],
  },
  dramatic: {
    content: [
      ['COOOO!', 'saluta il tramonto con un inchino', 'greets the sunset with a bow'],
      ['Coo… coo…', 'guarda l’orizzonte, di profilo', 'gazes at the horizon, in profile'],
      ['Cu-coo!', 'apre le ali e aspetta l’applauso', 'spreads its wings and waits for applause'],
      ['Coo-COOO!', 'entra in scena dal comignolo', 'makes an entrance from the chimney'],
    ],
    hungry: [
      ['COO COO… COO!', 'si porta un’ala alla fronte', 'raises a wing to its brow'],
      ['Cooooo… coo!', 'indica la ciotola vuota con un gesto ampio', 'points at the empty bowl with a sweeping gesture'],
      ['Cu-coo-cooo!', 'barcolla, con molta grazia', 'staggers, very gracefully'],
    ],
    desperate: [
      ['COOOOOOO!!!', 'sviene. Poi controlla se qualcuno guarda.', 'faints. Then checks whether anybody is watching.'],
      ['Coo… COO… COOOO!', 'cade su un fianco, al rallentatore', 'falls on its side, in slow motion'],
      ['CU-COO-AAAH!', 'abbraccia la ciotola vuota', 'hugs the empty bowl'],
    ],
  },
};

const FED: Record<PigeonPersonality, readonly Line[]> = {
  grumpy: [
    ['Nom… coo.', 'mangia dando le spalle', 'eats with its back turned'],
    ['Gulp. Grr-coo.', 'finisce tutto e fa finta di niente', 'finishes everything and pretends nothing happened'],
  ],
  affectionate: [
    ['Nom nom… cu-cuuu', 'ti lascia l’ultimo pezzetto', 'leaves the last little piece for you'],
    ['Coo~ coo~ coo~', 'mangia e scodinzola', 'eats and wags its tail'],
  ],
  chaotic: [
    ['NOM NOM COO!', 'mangia anche un pezzo di piatto', 'eats a bit of the plate too'],
    ['COOOOO-nom!', 'lancia briciole ovunque', 'throws crumbs everywhere'],
  ],
  lazy: [
    ['Nom… coo…', 'mastica a occhi chiusi', 'chews with its eyes closed'],
    ['…nom…', 'si addormenta a metà boccone', 'falls asleep halfway through a bite'],
  ],
  dramatic: [
    ['NOM! COOOO!', 'assapora con gli occhi al cielo', 'savours it, eyes turned to the sky'],
    ['Nom-nom… COO!', 'si inchina alla ciotola', 'bows to the bowl'],
  ],
};

/** Moments the pigeon may comment on. They depend on time and progress only, never on message text. */
export type SpeechContext = 'first_today' | 'long_silence' | 'late_night' | 'level_up';

const CONTEXT: Record<PigeonPersonality, Record<SpeechContext, readonly Line[]>> = {
  grumpy: {
    first_today: [['Coo.', 'apre un occhio e guarda male il sole', 'opens one eye and glares at the sun']],
    long_silence: [['Oh-coo.', 'si sposta un po’ per farvi posto', 'moves over a little to make room for you']],
    late_night: [['Grr… coo.', 'tiene d’occhio i gufi', 'keeps an eye on the owls']],
    level_up: [['Coo. Coo.', 'si guarda allo specchio e approva', 'looks in the mirror and approves']],
  },
  affectionate: {
    first_today: [['Cu-cuuu~', 'si stiracchia e saluta con un’ala', 'stretches and waves a wing']],
    long_silence: [['Cu-cuuu! Coo coo~', 'vi viene incontro ad ali aperte', 'comes to meet you with open wings']],
    late_night: [['Coo~', 'tuba piano, guardando la luna', 'coos softly, watching the moon']],
    level_up: [['Cu-cuuu! Coo~', 'fa il giro del nido a passo di danza', 'dances all around the nest']],
  },
  chaotic: {
    first_today: [['COO! COO!', 'salta giù dal letto e manca il pavimento', 'jumps out of bed and misses the floor']],
    long_silence: [['COO?! CAAW!', 'fa cadere una tegola dalla gioia', 'knocks a tile off the roof for joy']],
    late_night: [['Psst… COO!', 'cammina in punta di zampe, rumorosamente', 'tiptoes, noisily']],
    level_up: [['CAAW! COO!', 'lancia coriandoli di briciole', 'throws crumb confetti']],
  },
  lazy: {
    first_today: [['…coo…', 'si gira sull’altro fianco', 'rolls over to the other side']],
    long_silence: [['…coo?', 'alza una palpebra e fa posto sul cuscino', 'lifts one eyelid and makes room on the cushion']],
    late_night: [['Zzz… coo… zzz…', 'russa pianissimo', 'snores very softly']],
    level_up: [['Coo…', 'festeggia dormendo', 'celebrates by sleeping']],
  },
  dramatic: {
    first_today: [['COOO!', 'entra in scena insieme all’alba', 'makes an entrance together with the dawn']],
    long_silence: [['COOO! Cu-coo!', 'srotola un tappeto rosso', 'rolls out a red carpet']],
    late_night: [['Coo… COOO.', 'si mette in posa davanti alla luna', 'strikes a pose in front of the moon']],
    level_up: [['COO! COOOO!', 'si inchina tre volte e perde una piuma', 'bows three times and loses a feather']],
  },
};

/** After a stroke in the nest, whatever the personality. */
export const PET_LINES: readonly Line[] = [
  ['Coo…', 'inclina la testa verso la tua mano', 'leans its head into your hand'],
  ['Cu-cuuu!', 'gonfia il petto', 'puffs out its chest'],
  ['Frrr…', 'arruffa tutte le piume', 'ruffles all its feathers'],
  ['Coo coo~', 'chiude gli occhi', 'closes its eyes'],
];
export const POKE_LINES: readonly Line[] = [['Coo?!', 'fa un saltello all’indietro', 'hops backwards']];
export const FULL_LINES: readonly Line[] = [
  ['Coo.', 'ha la pancia piena, ma mangia lo stesso', 'has a full tummy, but eats it anyway'],
  ['Nom… coo.', 'nasconde un pezzo sotto l’ala', 'hides a piece under a wing'],
];
export const GAME_LINES: Record<PigeonPersonality, Line> = {
  grumpy: ['Coo.', 'annuisce, una volta sola', 'nods, just once'],
  affectionate: ['Cu-cuuu~', 'ti salta sulla spalla', 'hops onto your shoulder'],
  chaotic: ['COO! COO!', 'torna di corsa alla partenza', 'runs straight back to the start'],
  lazy: ['…coo…', 'si sdraia sul traguardo', 'lies down on the finish line'],
  dramatic: ['COOO!', 'si inchina alle tribune', 'bows to the stands'],
};

const known = (personality: string): PigeonPersonality => (personality in SPEECH ? personality as PigeonPersonality : 'chaotic');
/** Kept as text in the message, sound first: old apps show it as it is, new ones translate the gesture. */
const write = ([sound, it]: Line): string => `${sound}\n${it}`;
export function pickLine(lines: readonly Line[], rnd: () => number = Math.random): string {
  return write(lines[Math.floor(rnd() * lines.length) % lines.length]);
}

export const speechPhrases = (personality: string, band: HungerBand): string[] => SPEECH[known(personality)][band].map(write);
export const pickSpeechPhrase = (personality: string, band: HungerBand, rnd?: () => number): string => pickLine(SPEECH[known(personality)][band], rnd);
export const pickFedPhrase = (personality: string, rnd?: () => number): string => pickLine(FED[known(personality)], rnd);
export const pickContextPhrase = (personality: string, context: SpeechContext, rnd?: () => number): string => pickLine(CONTEXT[known(personality)][context], rnd);

export const ALL_LINES: readonly Line[] = [
  ...Object.values(SPEECH).flatMap((bands) => Object.values(bands).flat()), ...Object.values(FED).flat(),
  ...Object.values(CONTEXT).flatMap((moments) => Object.values(moments).flat()),
  ...PET_LINES, ...POKE_LINES, ...FULL_LINES, ...Object.values(GAME_LINES),
];
const ENGLISH = new Map(ALL_LINES.map(([, it, en]) => [it, en]));

/** The two parts of a pigeon's message in the reader's language. Messages from before Pigeon 2 have no gesture. */
export function pigeonVoice(content: string, locale: string): { sound: string; gesture: string | null } {
  const [sound, gesture] = content.split('\n', 2);
  if (!gesture) return { sound: content, gesture: null };
  return { sound, gesture: locale === 'it' ? gesture : ENGLISH.get(gesture) ?? gesture };
}
/** On one line, for lists and notifications. */
export function pigeonVoiceLine(content: string, locale: string): string {
  const { sound, gesture } = pigeonVoice(content, locale);
  return gesture ? `${sound} (${gesture.replace(/\.$/, '')})` : sound;
}
