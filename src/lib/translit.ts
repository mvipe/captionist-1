/**
 * Roman script without any AI call.
 *
 * The last step of the Roman-script chain, so "Convert to Roman script" works
 * even with no key, no credit or no network. The Indic Unicode blocks share one
 * layout (each letter sits at the same offset), so one table covers Hindi,
 * Marathi, Nepali, Bengali, Punjabi, Gujarati, Odia, Tamil, Telugu, Kannada and
 * Malayalam. Common Hindi words and English loan-words come from a small list,
 * because no rule can know that वीडियो is "video".
 */
const BASES: Array<[number, string]> = [
  [0x0900, 'hi-IN'], [0x0980, 'bn-IN'], [0x0a00, 'pa-IN'], [0x0a80, 'gu-IN'], [0x0b00, 'od-IN'],
  [0x0b80, 'ta-IN'], [0x0c00, 'te-IN'], [0x0c80, 'kn-IN'], [0x0d00, 'ml-IN'],
];
const CONS: Record<number, string> = {
  0x15: 'k', 0x16: 'kh', 0x17: 'g', 0x18: 'gh', 0x19: 'n', 0x1a: 'ch', 0x1b: 'chh', 0x1c: 'j', 0x1d: 'jh', 0x1e: 'n',
  0x1f: 't', 0x20: 'th', 0x21: 'd', 0x22: 'dh', 0x23: 'n', 0x24: 't', 0x25: 'th', 0x26: 'd', 0x27: 'dh', 0x28: 'n', 0x29: 'n',
  0x2a: 'p', 0x2b: 'ph', 0x2c: 'b', 0x2d: 'bh', 0x2e: 'm', 0x2f: 'y', 0x30: 'r', 0x31: 'r', 0x32: 'l', 0x33: 'l', 0x34: 'zh',
  0x35: 'v', 0x36: 'sh', 0x37: 'sh', 0x38: 's', 0x39: 'h', 0x58: 'q', 0x59: 'kh', 0x5a: 'g', 0x5b: 'z', 0x5c: 'd', 0x5d: 'dh', 0x5e: 'f', 0x5f: 'y',
};
const VOWEL: Record<number, string> = { 0x05: 'a', 0x06: 'aa', 0x07: 'i', 0x08: 'i', 0x09: 'u', 0x0a: 'u', 0x0b: 'ri', 0x0d: 'e', 0x0e: 'e', 0x0f: 'e', 0x10: 'ai', 0x11: 'o', 0x12: 'o', 0x13: 'o', 0x14: 'au' };
const MATRA: Record<number, string> = { 0x3e: 'a', 0x3f: 'i', 0x40: 'i', 0x41: 'u', 0x42: 'u', 0x43: 'ri', 0x45: 'e', 0x46: 'e', 0x47: 'e', 0x48: 'ai', 0x49: 'o', 0x4a: 'o', 0x4b: 'o', 0x4c: 'au' };
const NUKTA: Record<string, string> = { k: 'q', j: 'z', ph: 'f', g: 'g', kh: 'kh', d: 'd', dh: 'dh' };

/** Scripts that drop the unspoken "a" (करना is karna, not karana). */
const DROPS_A = new Set([0x0900, 0x0a00, 0x0a80, 0x0980]);

const list = (s: string) => Object.fromEntries(s.trim().split(/\s+/).map((p) => p.split('=')));
const WORDS: Record<string, string> = list(`
है=hai हैं=hain हूँ=hoon हूं=hoon हो=ho था=tha थी=thi थे=the मैं=main में=mein मे=mein हम=hum तुम=tum आप=aap वो=wo वह=woh यह=yeh ये=ye
और=aur नहीं=nahi नही=nahi ना=na न=na क्या=kya क्यों=kyun क्यूँ=kyun कैसे=kaise कैसा=kaisa कैसी=kaisi कहाँ=kahan कहां=kahan यहाँ=yahan यहां=yahan वहाँ=wahan वहां=wahan
जब=jab तब=tab अब=ab कब=kab सब=sab कुछ=kuch बहुत=bahut थोड़ा=thoda ज्यादा=zyada ज़्यादा=zyada अच्छा=accha अच्छी=acchi अच्छे=acche बड़ा=bada बड़ी=badi बड़े=bade छोटा=chhota
को=ko का=ka की=ki के=ke से=se पर=par पे=pe तक=tak ने=ne भी=bhi ही=hi तो=toh कि=ki जो=jo लिए=liye लिये=liye साथ=saath बाद=baad पहले=pehle पहला=pehla पहली=pehli
मेरा=mera मेरी=meri मेरे=mere आपका=aapka आपकी=aapki आपके=aapke आपको=aapko हमारा=hamara हमारी=hamari हमारे=hamare उनका=unka उनके=unke उनकी=unki उसका=uska इसका=iska इसके=iske उसके=uske
मुझे=mujhe तुम्हें=tumhe उन्हें=unhe इन्हें=inhe जिन्हें=jinhe उन्होंने=unhone कोई=koi किसी=kisi किस=kis जैसे=jaise ऐसे=aise ऐसा=aisa वैसे=waise एक=ek दो=do तीन=teen चार=chaar पांच=paanch पाँच=paanch
छह=chhah सात=saat आठ=aath नौ=nau दस=das सौ=sau हज़ार=hazaar हजार=hazaar लाख=lakh करोड़=crore रुपये=rupaye रुपए=rupaye पैसे=paise पैसा=paisa
आज=aaj कल=kal दिन=din रात=raat समय=samay साल=saal महीने=mahine महीना=mahina घर=ghar काम=kaam नाम=naam बात=baat लोग=log लोगों=logon दोस्त=dost दोस्तों=doston भाई=bhai बहन=behen
नमस्ते=namaste नमस्कार=namaskar धन्यवाद=dhanyavaad शुक्रिया=shukriya ज़िंदगी=zindagi जिंदगी=zindagi मतलब=matlab सिर्फ=sirf सिर्फ़=sirf बिल्कुल=bilkul हमेशा=hamesha शायद=shayad
वीडियो=video विडियो=video वीडियोस=videos कैप्शन=caption कैप्शंस=captions चैनल=channel सब्सक्राइब=subscribe लाइक=like शेयर=share कमेंट=comment फॉलो=follow यूट्यूब=YouTube इंस्टाग्राम=Instagram व्हाट्सएप=WhatsApp फेसबुक=Facebook गूगल=Google
मार्केटिंग=marketing डिजिटल=digital बिज़नेस=business बिजनेस=business कंपनी=company मार्केट=market सेल्स=sales कस्टमर=customer क्लाइंट=client प्रोडक्ट=product ब्रांड=brand ऑनलाइन=online ऑफलाइन=offline वेबसाइट=website
ऐप=app एप=app मोबाइल=mobile फोन=phone फ़ोन=phone कंप्यूटर=computer सॉफ्टवेयर=software इंटरनेट=internet एडिटर=editor एडिटिंग=editing एडिट=edit क्रिएटर=creator क्रिएटर्स=creators कंटेंट=content रील=reel रील्स=reels
स्टूडेंट=student स्टूडेंट्स=students टीचर=teacher स्कूल=school कॉलेज=college कोर्स=course क्लास=class एग्जाम=exam टेस्ट=test नंबर=number टाइम=time मिनट=minute सेकंड=second लाइफ=life जॉब=job ऑफिस=office
प्रोफेशनल=professional टीम=team प्लान=plan प्रोजेक्ट=project फ्री=free पेमेंट=payment लिंक=link स्टार्ट=start स्टार्टअप=startup सक्सेस=success प्रॉब्लम=problem डॉक्टर=doctor इंजीनियर=engineer हेलो=hello हैलो=hello ओके=okay
`);

function word(w: string, base: number): string {
  if (WORDS[w]) return WORDS[w];
  // Each unit is one consonant (c) with its vowel (v). `a` marks the built-in one.
  const u: Array<{ c: string; v: string; a: boolean; nasal: string; long?: boolean }> = [];
  let double = false;
  for (const ch of w) {
    const o = ch.charCodeAt(0) - base, last = u[u.length - 1];
    if (CONS[o] !== undefined) { const c = CONS[o]; u.push({ c: double ? c[0] + c : c, v: 'a', a: true, nasal: '' }); double = false; }
    else if (VOWEL[o] !== undefined) u.push({ c: '', v: VOWEL[o], a: false, nasal: '' });
    else if (MATRA[o] !== undefined && last) { last.v = MATRA[o]; last.a = false; last.long = o === 0x40; }
    else if (o === 0x4d && last) { last.v = ''; last.a = false; }
    else if (o === 0x3c && last) last.c = NUKTA[last.c] || last.c;
    else if ((o === 0x01 || o === 0x02 || o === 0x70) && last) last.nasal = 'n';
    else if (o === 0x03 && last) last.nasal = 'h';
    else if (o === 0x71) double = true;
    else if (o >= 0x66 && o <= 0x6f) u.push({ c: String(o - 0x66), v: '', a: false, nasal: '' });
    else if (ch.charCodeAt(0) > 0x7f && ch !== '\u200c' && ch !== '\u200d') u.push({ c: '', v: '', a: false, nasal: '' });
  }
  if (DROPS_A.has(base)) {
    const n = u.length;
    const says = (i: number) => !!u[i] && (u[i].v !== '' || !!u[i].nasal);
    // A final built-in "a" is silent, unless it follows a joined consonant (मित्र stays mitra).
    if (n > 1 && u[n - 1].a && !u[n - 1].nasal && says(n - 2)) { u[n - 1].v = ''; u[n - 1].a = false; }
    for (let i = n - 2; i > 0; i--) if (u[i].a && !u[i].nasal && says(i - 1) && says(i + 1) && u[i + 1].c) { u[i].v = ''; u[i].a = false; }
  }
  // बीच is beech and करें is karein, the way people type them.
  u.forEach((x, i) => {
    if (x.long && i < u.length - 1) x.v = 'ee';
    if (x.v === 'e' && x.nasal === 'n' && i === u.length - 1 && u.length > 1) x.v = 'ei';
  });
  return u.map((x, i) => x.c + x.v + (x.nasal === 'n' && /^[pbm]/.test(u[i + 1]?.c || '') ? 'm' : x.nasal)).join('').replace(/^sv/, 'sw').replace(/^veediyo/, 'video');
}

/** Sarvam's code for the script a line is written in, or null (Urdu, Latin…). */
export function scriptOf(s: string): string | null {
  for (const ch of s) { const c = ch.codePointAt(0)!; for (const [b, code] of BASES) if (c >= b && c < b + 0x80 && c !== 0x0964 && c !== 0x0965) return code; }
  return null;
}

/** Every Indic word in the line to Latin letters. Everything else is untouched. */
export function transliterate(line: string): string {
  return line.replace(/[\u0964\u0965]/g, '.').replace(/[\u0900-\u0D7F][\u0900-\u0D7F\u200C\u200D]*/g, (w) => {
    const base = BASES.find(([b]) => { const c = w.charCodeAt(0); return c >= b && c < b + 0x80; });
    return base ? word(w.normalize('NFC'), base[0]) : w;
  });
}
