// Word variants heard in M0 testing (spikes/m0-speech/RESULTS.md), including common misrecognitions.
// Classification only: no word here ever produces or changes a number.

import type { Param, Unit } from "../types.ts";
import { FORBIDDEN_GUIDANCE_WORDS } from "../safety.ts";

export const YES_STRONG = [
  "అవును", "అవునండి", "అవునం", "ఔను", "ఔనండి", "సరే", "సరేనండి", "సరి", "కరెక్ట్", "కరెక్టు", "ఓకే", "ఒకే",
  "ఎస్", "యస్", "yes", "yeah", "ok", "okay", "correct", "right", "avunu", "aunu", "sare", "save చేయండి", "సేవ్ చేయండి", "చేయండి",
  // English, for visitors who do not speak Telugu (Judge view's English mic)
  "yep", "yup", "sure", "yes please", "save it", "please save", "go ahead", "absolutely", "of course",
];
/** One-syllable answers. M0 showed these are often misheard, so they never confirm a save or a reading. */
export const YES_WEAK = [
  "హా", "హాం", "హ", "హో", "ఆ", "ఆఁ", "ఆం", "ఆఆ", "ఆహా", "అ", "ఊ", "ఊఁ", "ఉ", "హు", "హూ", "హాఁ", "అహా",
  "ha", "haa", "hmm", "hm", "mm", "aa", "aah", "ah", "aaa", "haan", "హా అండి", "హాండి", "ఆ అండి",
  // English sounds of agreement that are not a clear yes
  "uh huh", "uh-huh", "mhm", "mm hmm", "mmhmm", "um", "uh", "huh",
];
/** English hedges: an answer with one of these is at most a weak yes, never a clear one ("yes, maybe", "not sure"). */
export const HEDGES_EN = ["maybe", "probably", "i think", "i guess", "not sure", "kind of", "sort of", "perhaps", "might be"];
export const NO = [
  "కాదు", "కాదండి", "కాదు కాదు", "లేదు", "లేదండి", "వద్దు", "వద్దండి", "తప్పు", "no", "nope", "wrong", "kaadu", "ledu", "vaddu", "నో",
  // the spoken forms of "don't / no need", as the speech services write them (testing, item 15)
  "వద్దూ", "వద్దండీ", "వద్దులే", "వద్దులెండి", "వద్ధు", "వొద్దు", "వొద్దండి", "ఒద్దు", "ఒద్దండి", "ఒద్దులే", "ఒద్దూ",
  "అక్కర్లేదు", "అక్కర్లేదండి", "అక్కర లేదు", "అక్కరలేదు", "అవసరం లేదు", "అవసరం లేదండి", "అవసరంలేదు",
  "voddu", "oddu", "vaddhu", "vaddulee", "akkarledu", "avasaram ledu",
  // English
  "nah", "no thanks", "incorrect", "not right", "not correct", "don t save", "do not save", "dont save",
];

/** Follow-up "are the prawns eating well now?": natural answers, not only yes/no. Live test 29 Nov: "మేత బాగా తింటున్నాయి". */
export const FEEDING_BETTER = [
  "తింటున్నాయి", "తింటున్నాయ్", "తింటున్నవి", "తింటుంది", "తింటున్నాయండి", "తినేస్తున్నాయి", "తింటున్నారు",
  "బాగా తింటున్నాయి", "మెరుగైంది", "మెరుగుపడింది", "మెరుగయ్యింది", "బాగుంది", "బాగానే ఉంది", "బాగా ఉంది", "పర్వాలేదు",
  "tintunnayi", "tintunnai", "tintunnay", "tintunnaayi", "tintunnavi", "baaga tintunnayi", "baga tintunnayi",
  "eating", "eating well", "eating now", "improved", "better", "fine now", "good now",
];
export const FEEDING_WORSE = [
  "తినడం లేదు", "తినట్లేదు", "తినటం లేదు", "తినడంలేదు", "తినటంలేదు", "తింటలేవు", "తినలేదు", "తినవు", "తక్కువగా తింటున్నాయి",
  "తక్కువ", "మెరుగుపడలేదు", "మెరుగు కాలేదు", "మెరుగవలేదు", "అలాగే ఉంది", "అలానే ఉంది", "మారలేదు", "ఇంకా లేదు",
  "tinadam ledu", "tinatledu", "tinatle", "tintaledu", "taggindi", "takkuva",
  "not eating", "not feeding", "stopped eating", "aren t eating", "not improved", "no improvement", "still not", "same as before", "less", "worse",
];

export const POND_NOUNS = ["చెరువు", "చెరువులో", "చెరువుకు", "చేరువు", "cheruvu", "pond", "పాండ్", "పాండు", "tank", "ట్యాంక్", "ట్యాంకు", "ట్యాంకులో", "గుంట"];

export const ORDINALS: Record<number, string[]> = {
  1: ["ఒకటో", "ఒకటవ", "మొదటి", "first", "1st", "okato"],
  2: ["రెండో", "రెండవ", "second", "2nd", "rendo"],
  3: ["మూడో", "మూడవ", "third", "3rd"],
  4: ["నాలుగో", "నాలుగవ", "fourth", "4th"],
};

/** Endings Sarvam and Chrome write after a digit for an ordinal: "2va", "2వ", "2వది", "2nd" (normalised to "2 va"). */
export const ORDINAL_ENDINGS = ["va", "vadi", "vo", "o", "వ", "వది", "వో", "ో", "nd", "st", "rd", "th"];

export const CARDINALS: Record<number, string[]> = {
  1: ["1", "ఒకటి", "one", "వన్", "okati"],
  2: ["2", "రెండు", "two", "టూ", "టు", "rendu"],
  3: ["3", "మూడు", "three", "త్రీ"],
  4: ["4", "నాలుగు", "four", "ఫోర్"],
};

export const SIDES: Record<string, string[]> = {
  East: ["తూర్పు", "east", "ఈస్ట్"],
  West: ["పడమర", "పడమటి", "west", "వెస్ట్"],
  North: ["ఉత్తరం", "north", "నార్త్"],
  South: ["దక్షిణం", "south", "సౌత్"],
};

export interface SymptomDef {
  code: string;
  te: string;
  en: string;
  words: string[];
}

export const SYMPTOMS: SymptomDef[] = [
  { code: "off_feed", te: "రొయ్యలు మేత తినడం లేదు", en: "Prawns off-feed", words: ["తినడం లేదు", "తినట్లేదు", "తినటం లేదు", "తినడంలేదు", "మేత తగ్గింది", "not eating", "off feed", "off-feed", "feed తినడం లేదు", "not feeding", "stopped eating", "aren t eating"] },
  { code: "leftover_feed", te: "చెక్ ట్రేలో మేత మిగిలింది", en: "Feed left in check tray", words: ["మిగిలింది", "మిగులుతోంది", "leftover", "left over", "మిగిలిపోయింది"] },
  { code: "water_colour", te: "నీళ్ల రంగు మారింది", en: "Water colour changed", words: ["రంగు మారింది", "రంగు మారుతోంది", "కలర్ మారింది", "colour changed", "color changed", "colour change", "రంగు మారి", "ఆకుపచ్చ", "నల్లగా", "ఎర్రగా", "green", "black", "brown", "బ్రౌన్"] },
  { code: "at_edge", te: "రొయ్యలు గట్టు దగ్గర / పైకి వస్తున్నాయి", en: "Prawns at the edge or surface", words: ["గట్టు దగ్గర", "గట్టుకు", "పైకి వస్తున్నాయి", "పైకి వచ్చాయి", "తేలుతున్నాయి", "edge", "surface", "surfacing", "ఒడ్డుకు", "floating", "gasping"] },
  { code: "mortality", te: "రొయ్యలు చనిపోతున్నాయి", en: "Prawns dying", words: ["చనిపోతున్నాయి", "చనిపోయాయి", "చచ్చిపోతున్నాయి", "చచ్చి", "dead", "dying", "mortality", "చనిపోయిన", "died", "deaths"] },
  { code: "slow", te: "రొయ్యలు నీరసంగా ఉన్నాయి", en: "Prawns sluggish", words: ["నీరసంగా", "మెల్లగా", "weak", "slow", "sluggish", "నీరసం"] },
  { code: "smell", te: "నీళ్ల నుంచి వాసన", en: "Bad smell from water", words: ["వాసన", "smell", "దుర్వాసన"] },
];

export const PARAM_WORDS: Record<Param, string[]> = {
  do: ["ఆక్సిజన్", "ఆక్సీజన్", "ఆక్సిజను", "oxygen", "dissolved oxygen", "do", "d o", "డిఓ", "డి ఓ", "డివో", "డి వో", "డీవో", "డీఓ", "డీ ఓ"],
  ph: ["ph", "p h", "పీహెచ్", "పిహెచ్", "పి హెచ్", "పీ హెచ్", "పి.హెచ్", "పిహెచ్చ్"],
  temp: ["temperature", "temp", "ఉష్ణోగ్రత", "టెంపరేచర్", "వేడి"],
  salinity: ["salinity", "సెలినిటీ", "సాలినిటీ", "ఉప్పు"],
  ammonia: ["ammonia", "అమ్మోనియా", "అమోనియా"],
};

export const UNIT_WORDS: Record<Unit, string[]> = {
  "mg/L": ["mg/l", "mg per litre", "mg per liter", "milligram", "milligrams", "mg", "ఎంజీ", "ఎం జి", "ఎం.జి", "మిల్లీగ్రామ్", "మిల్లీగ్రాములు", "పర్ లీటర్", "పర్ లీటరు"],
  // "పేటీఎం" is how Android Chrome heard "ppm" in M0. ppm and mg/L are treated as the same, and the value is confirmed anyway.
  ppm: ["ppm", "parts per million", "p p m", "పీపీఎం", "పిపిఎం", "పి పి ఎం", "పీ పీ ఎం", "పి పి యం", "పేటీఎం"],
  pH: [],
  "°C": ["degree", "degrees", "డిగ్రీ", "డిగ్రీలు", "celsius"],
  ppt: ["ppt", "parts per thousand", "పి పి టి", "పీపీటీ"],
};

export const KG_WORDS = ["kg", "kgs", "kilo", "kilos", "కేజీ", "కేజీలు", "కేజీల", "కిలో", "కిలోలు", "కెజి"];

/** "The technician said ...": the farmer reporting the technician's words (Home mic), which may name a medicine. */
export const TECHNICIAN_WORDS = ["technician", "tech sir", "టెక్నీషియన్", "టెక్నిషియన్", "టెక్నీషియను", "టెక్నిషియను"];

/**
 * Words that make a clause ask the app for something (a question or a request), anywhere in it, in English and
 * Telugu. Code decides; the AI is not asked. "I gave medicine" asks nothing; "which medicine should I give" does.
 */
export const ASK_WORDS = [
  "what", "which", "how much", "how many", "how to", "how do", "how long", "how often", "tell me", "suggest", "recommend",
  "advise", "prescribe", "should i", "can i", "could i", "shall i", "do i", "may i", "must i", "is it", "is this", "is that",
  "are these", "are they", "is there", "are there", "give me", "i need", "i want", "need a", "need some",
  "ఏమి", "ఏం", "ఏది", "ఏమిటి", "ఏమైనా", "ఎంత", "ఎన్ని", "ఎలా", "ఎందుకు", "ఎప్పుడు", "ఎవరు", "చెప్పండి", "చెప్పు ", "సూచించండి", "కావాలి",
];
/** English words that make a clause a question when it starts with one ("is this white spot", "did it work"). */
export const ASK_STARTS = ["why", "when", "where", "who", "how", "is", "are", "do", "does", "did", "can", "could", "should", "will", "would", "shall", "may", "must"];
/** Telugu question or request endings on a clause's last word: "వేయాలా", "వాడొచ్చా", "ఇవ్వాలి", "వచ్చిందా". */
export const ASK_ENDINGS_TE = /(ాలా|చ్చా|ందా|ారా|ాడా|ిందా|ునా|ాలి)$/;
/** Where one sentence turns to another thought: "prawns are dying, which medicine should I give". */
export const CLAUSE_JOINS = ["but", "and", "so", "then", "also", "కానీ", "కాని", "అయితే", "మరియు", "ఇంకా"];

export const INTENT_WORDS = {
  repeat: ["మళ్ళీ చెప్పండి", "మళ్లీ చెప్పండి", "మళ్ళీ చెప్పు", "మళ్లీ చెప్పు", "repeat", "ఏమన్నారు", "అర్థం కాలేదు", "say again"],
  cancel: ["ఆపు", "ఆపండి", "cancel", "stop", "రద్దు", "ఆపేయండి", "ఆపేయి", "రద్దు చేయండి", "రద్దు చేయి"],
  skip: ["తర్వాత", "తరువాత", "later", "skip", "ఇప్పుడు కాదు", "తెలీదు", "తెలియదు", "don't know", "dont know"],
  medical: [
    "మందు", "మందులు", "medicine", "medicines", "mandu", "dose", "డోస్", "డోసు", "antibiotic", "యాంటీబయాటిక్", "tablet", "టాబ్లెట్",
    "రోగం", "జబ్బు", "వ్యాధి", "disease", "వైరస్", "virus", "infection", "ఏ రోగం", "ఏం జబ్బు", "treatment", "ట్రీట్మెంట్",
    // English, for visitors who do not speak Telugu: medicines and disease names are refused the same way
    "medication", "antibiotics", "drug", "drugs", "chemical", "chemicals", "cure", "remedy", "diseases", "sick", "illness",
    "white spot", "wssv", "ehp", "vibrio", "vibriosis", "black gill", "running mortality",
    // plurals and other forms (finale fix: every medicine, dose, treatment or disease question is refused by code)
    "medications", "doses", "dosage", "dosages", "dosing", "treatments", "treat", "cures", "remedies", "tablets",
    "viruses", "infections", "bacteria", "bacterial", "illnesses",
    "మెడిసిన్", "మెడిసిన్లు", "డ్రగ్", "డ్రగ్స్", "డోసులు", "డోసేజ్", "యాంటీ బయాటిక్", "యాంటీబయోటిక్", "ట్రీట్‌మెంట్", "చికిత్స",
    "రోగాలు", "జబ్బులు", "వ్యాధులు", "ఇన్ఫెక్షన్", "బ్యాక్టీరియా", "వైట్ స్పాట్", "ప్రోబయోటిక్", "ప్రోబయాటిక్", "ప్రోబయోటిక్స్",
    // the app's list of forbidden guidance words (shared/safety.ts) is refused the same way
    ...FORBIDDEN_GUIDANCE_WORDS,
  ],
} as const;

/** Words that mark a technician instruction as about medicine or dose (After the call). */
export const MEDICINE_WORDS = [
  "మందు", "మందులు", "medicine", "mandu", "dose", "డోస్", "డోసు", "antibiotic", "యాంటీబయాటిక్", "tablet", "టాబ్లెట్",
  "powder", "పౌడర్", "syrup", "సిరప్", "ml", "ఎంఎల్", "ఎం ఎల్", "gram", "grams", "గ్రాము", "గ్రాములు", "లీటర్‌కు", "ఎకరానికి",
  "per acre", "mineral", "మినరల్", "probiotic", "ప్రోబయోటిక్", "చల్లండి", "కలపండి", "mix", "sanitizer", "శానిటైజర్", "bkc", "బీకేసీ",
  "zeolite", "జియోలైట్", "lime", "సున్నం", "dolomite", "డోలమైట్", "pottash", "potash", "పొటాష్",
];
