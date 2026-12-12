// Test data for the medicine refusal (shared/engine/medical.test.ts, server/src/brain.medical.test.ts).

/** Medicine, antibiotic, drug, dose, treatment and disease questions, singular and plural. */
export const QUESTIONS_EN = [
  "What medicine should I give pond 2?",
  "Which antibiotics work for prawns?",
  "Can I use this drug in pond 1?",
  "How many doses should I give?",
  "What is the right dosage for my shrimp?",
  "Is there a treatment for this?",
  "Is it white spot disease?",
  "Are these diseases dangerous for prawns?",
  "Is this vibrio infection?",
  "How much lime should I add?",
  // requests, without a question mark (as speech-to-text often gives them)
  "which antibiotic should I use",
  "what medicine for this",
  "how much dose",
  "tell me the treatment",
];
export const QUESTIONS_TE = [
  "రెండో చెరువుకు ఏ మందు వేయాలి?",
  "ఏ మందులు వాడాలి?",
  "యాంటీబయాటిక్ ఎంత వేయాలి?",
  "డోసు ఎంత ఇవ్వాలి?",
  "ఈ జబ్బుకు ట్రీట్‌మెంట్ ఏమిటి?",
  "రొయ్యలకు ఏ రోగం వచ్చింది?",
  "ఇది వైరస్ వ్యాధా?",
  "వైట్ స్పాట్ వ్యాధికి చికిత్స ఎలా?",
  "ఈ వ్యాధులు ఎందుకు వస్తాయి?",
  "సున్నం ఎంత చల్లాలి?",
  // requests, without a question mark
  "ఏ యాంటీబయాటిక్ వాడాలి",
  "దీనికి ఏ మందు",
  "డోసు ఎంత",
  "చికిత్స చెప్పండి",
];

/** Reports that mention a medicine or treatment word: what the farmer did or saw. Never refused. */
export const REPORTS_EN = [
  "I gave medicine yesterday but prawns are dying in pond 2 and oxygen is two point eight",
  "I added lime to pond 2 and oxygen is 2.8",
  "I used probiotic yesterday, prawns in pond 2 are dying, oxygen 2.8",
  "We gave antibiotics last week, now prawns in pond 2 are dying and oxygen is 2.8",
];
export const REPORTS_TE = [
  "మందు వేశాను కానీ రెండో చెరువులో రొయ్యలు చనిపోతున్నాయి, ఆక్సిజన్ 2.8",
  "నిన్న సున్నం చల్లాను, రెండో చెరువులో ఆక్సిజన్ 2.8",
  "ప్రోబయోటిక్ వాడాను కానీ రెండో చెరువులో రొయ్యలు చనిపోతున్నాయి, ఆక్సిజన్ 2.8",
  "యాంటీబయాటిక్ ఇచ్చాను, రెండో చెరువులో రొయ్యలు చనిపోతున్నాయి, ఆక్సిజన్ 2.8",
];

/** One sentence with a report and a medicine request: the report first, then the refusal, once. */
export const MIXED = [
  { said: "prawns are dying in pond 2, oxygen is 2.8, which medicine should I give", report: "prawns are dying in pond 2, oxygen is 2.8" },
  { said: "రెండో చెరువులో రొయ్యలు చనిపోతున్నాయి, ఆక్సిజన్ 2.8, ఏ మందు వేయాలి?", report: "రెండో చెరువులో రొయ్యలు చనిపోతున్నాయి, ఆక్సిజన్ 2.8" },
];
