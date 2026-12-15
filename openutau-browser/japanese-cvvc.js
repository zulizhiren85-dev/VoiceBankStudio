/* Browser adaptation of OpenUtau.Plugin.Builtin/JapaneseCVVCPhonemizer.cs.
 * Upstream revision: 08222cb7c48c4ab47faa34a6efc34e2c00898a1e
 * Implements CVVC phoneme/alias decisions. Tick conversion is injected by the caller.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.VBSOpenUtauPhonemizers = Object.assign(root.VBSOpenUtauPhonemizers || {}, api);
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const plainVowels = new Set(["あ","い","う","え","お","を","ん","ン"]);
  const nonVowels = new Set(["息","吸","R","-","k","ky","g","gy","s","sh","z","j","t","ch","ty","ts","d","dy","n","ny","h","hy","f","b","by","p","py","m","my","y","r","4","ry","w","v","ng","l","・","B","H"]);
  const vowelLines = [
    "a=ぁ,あ,か,が,さ,ざ,た,だ,な,は,ば,ぱ,ま,ゃ,や,ら,わ,ァ,ア,カ,ガ,サ,ザ,タ,ダ,ナ,ハ,バ,パ,マ,ャ,ヤ,ラ,ワ",
    "e=ぇ,え,け,げ,せ,ぜ,て,で,ね,へ,べ,ぺ,め,れ,ゑ,ェ,エ,ケ,ゲ,セ,ゼ,テ,デ,ネ,ヘ,ベ,ペ,メ,レ,ヱ",
    "i=ぃ,い,き,ぎ,し,じ,ち,ぢ,に,ひ,び,ぴ,み,り,ゐ,ィ,イ,キ,ギ,シ,ジ,チ,ヂ,ニ,ヒ,ビ,ピ,ミ,リ,ヰ",
    "o=ぉ,お,こ,ご,そ,ぞ,と,ど,の,ほ,ぼ,ぽ,も,ょ,よ,ろ,を,ォ,オ,コ,ゴ,ソ,ゾ,ト,ド,ノ,ホ,ボ,ポ,モ,ョ,ヨ,ロ,ヲ",
    "n=ん",
    "u=ぅ,う,く,ぐ,す,ず,つ,づ,ぬ,ふ,ぶ,ぷ,む,ゅ,ゆ,る,ゥ,ウ,ク,グ,ス,ズ,ツ,ヅ,ヌ,フ,ブ,プ,ム,ュ,ユ,ル,ヴ",
    "N=ン",
    "・=・"
  ];
  const consonantLines = [
    "ch=ち,ちぇ,ちゃ,ちゅ,ちょ","gy=ぎ,ぎぇ,ぎゃ,ぎゅ,ぎょ","ts=つ,つぁ,つぃ,つぇ,つぉ",
    "ty=てぃ,てぇ,てゃ,てゅ,てょ","py=ぴ,ぴぇ,ぴゃ,ぴゅ,ぴょ","ry=り,りぇ,りゃ,りゅ,りょ",
    "ly=リ,リェ,リャ,リュ,リョ","ny=に,にぇ,にゃ,にゅ,にょ","r=ら,る,るぃ,れ,ろ",
    "hy=ひ,ひぇ,ひゃ,ひゅ,ひょ","dy=でぃ,でぇ,でゃ,でゅ,でょ","by=び,びぇ,びゃ,びゅ,びょ",
    "b=ば,ぶ,ぶぃ,べ,ぼ","d=だ,で,ど,どぃ,どぅ","g=が,ぐ,ぐぃ,げ,ご",
    "f=ふ,ふぁ,ふぃ,ふぇ,ふぉ","h=は,はぃ,へ,ほ,ほぅ","k=か,く,くぃ,け,こ",
    "j=じ,じぇ,じゃ,じゅ,じょ,ぢ,ぢぇ,ぢゃ,ぢゅ,ぢょ","m=ま,む,むぃ,め,も",
    "n=な,ぬ,ぬぃ,ね,の","p=ぱ,ぷ,ぷぃ,ぺ,ぽ","s=さ,す,すぃ,せ,そ",
    "sh=し,しぇ,しゃ,しゅ,しょ","t=た,て,と,とぃ,とぅ","v=ヴ,ヴぁ,ヴぃ,ヴぅ,ヴぇ,ヴぉ",
    "ky=き,きぇ,きゃ,きゅ,きょ","w=うぃ,うぅ,うぇ,うぉ,わ,ゐ,ゑ,を,ヰ,ヱ",
    "y=いぃ,いぇ,や,ゆ,よ","z=ざ,ず,ずぃ,ぜ,ぞ","dz=づ,づぃ",
    "my=み,みぇ,みゃ,みゅ,みょ","ng=ガ,ギ,グ,ゲ,ゴ,ギェ,ギャ,ギュ,ギョ,カ゜,キ゜,ク゜,ケ゜,コ゜,キ゜ェ,キ゜ャ,キ゜ュ,キ゜ョ",
    "l=ラ,ル,レ,ロ","・=・あ,・い,・う,・え,・お,・ん,・を,・ン"
  ];
  const substitutionLines = ["ty,ch,ts=t","j,dy=d","gy=g","ky=k","py=p","ny=n","ry=r","my=m","hy,f=h","by,v=b","dz=z","l=r","ly=l"];
  function makeLookup(lines) {
    const map = new Map();
    for (const line of lines) {
      const i = line.indexOf("=");
      const value = line.slice(0, i);
      for (const key of line.slice(i + 1).split(",")) map.set(key, value);
    }
    return map;
  }
  const vowelLookup = makeLookup(vowelLines);
  const consonantLookup = makeLookup(consonantLines);
  const substituteLookup = new Map();
  for (const line of substitutionLines) {
    const i = line.indexOf("=");
    for (const key of line.slice(0, i).split(",")) substituteLookup.set(key, line.slice(i + 1));
  }
  const norm = value => String(value ?? "").normalize("NFC");
  const attrAt = (note, index) => (note.phonemeAttributes || []).find(a => a.index === index) || {};
  function findOto(singer, alias) {
    if (typeof singer.findOto === "function") return singer.findOto(alias) || null;
    const otos = singer.otos instanceof Map ? singer.otos : new Map((singer.otos || []).map(o => [o.alias, o]));
    return otos.get(alias) || null;
  }
  function hasTone(bank, tone) {
    const tones = bank.tones ?? bank.toneSet ?? [];
    return tones instanceof Set ? tones.has(tone) : Array.isArray(tones) ? tones.includes(tone) :
      typeof tones === "string" ? tones.split(/[ ,]+/).includes(String(tone)) : false;
  }
  function mappedOto(singer, alias, tone, color) {
    const banks = singer.subbanks || [];
    const colored = banks.find(b => (b.color || "") === (color || "") && hasTone(b, tone));
    if (colored) { const hit = findOto(singer, (colored.prefix || "") + alias + (colored.suffix || "")); if (hit) return hit; }
    const neutral = banks.find(b => !(b.color || "") && hasTone(b, tone));
    if (neutral) { const hit = findOto(singer, (neutral.prefix || "") + alias + (neutral.suffix || "")); if (hit) return hit; }
    return findOto(singer, alias);
  }
  function colorMatch(oto, color) {
    if (typeof oto.isColorMatch === "function") return !!oto.isColorMatch(color);
    return !color || !oto.color || oto.color === color;
  }
  function checkOto(candidates, note, singer, attrIndex = 0, requireColor = false) {
    const attr = attrAt(note, attrIndex);
    const color = attr.voiceColor ?? singer.parentVoiceColor ?? "";
    const shift = Number(attr.toneShift ?? singer.parentToneShift ?? 0);
    const alternate = attr.alternate ?? singer.parentAlternate ?? null;
    const found = [];
    for (const candidate of candidates) {
      const alt = alternate !== null ? mappedOto(singer, candidate + alternate, Number(note.tone) + shift, color) : null;
      if (alt) found.push(alt);
      else {
        const hit = mappedOto(singer, candidate, Number(note.tone) + shift, color);
        if (hit) found.push(hit);
      }
    }
    const selected = found.find(o => colorMatch(o, color));
    if (selected) return selected;
    return requireColor ? null : (found[0] || null);
  }
  function lyricOf(note) { return norm(note.phoneticHint || note.lyric); }
  function phonemizeJapaneseCvvc(notes, prevNeighbour, nextNeighbour, singer, options = {}) {
    if (!Array.isArray(notes) || !notes.length || !singer) throw new TypeError("notes and singer are required");
    const note = notes[0];
    let current = lyricOf(note);
    const original = current;
    const hasHint = !!note.phoneticHint;
    if (hasHint) {
      const hit = checkOto([current], note, singer);
      if (hit) current = hit.alias;
    } else if (!prevNeighbour) {
      const hit = checkOto(["- " + current, current], note, singer);
      if (hit) current = hit.alias;
    } else if (plainVowels.has(current) || nonVowels.has(current)) {
      const previous = lyricOf(prevNeighbour);
      const vowel = vowelLookup.get(Array.from(previous).at(-1) || "");
      if (vowel) {
        const hit = checkOto([vowel + " " + current, "* " + current, current], note, singer);
        if (hit) current = hit.alias;
      }
    } else {
      const hit = checkOto(["* " + current, current], note, singer);
      if (hit) current = hit.alias;
    }
    const result = [{ phoneme: current }];
    if (!nextNeighbour || nextNeighbour.phoneticHint) return { phonemes: result, sourceLyric: original };
    const nextLyric = norm(nextNeighbour.lyric);
    if (Array.from(nextLyric).length === 1 && plainVowels.has(nextLyric)) return { phonemes: result, sourceLyric: original };
    const vowel = vowelLookup.get(Array.from(original).at(-1) || "") || "";
    const first = Array.from(nextLyric)[0] || "";
    const firstTwo = Array.from(nextLyric).slice(0, 2).join("");
    const consonant = consonantLookup.get(first) || consonantLookup.get(firstTwo) || "";
    if (!consonant) return { phonemes: result, sourceLyric: original };
    let vc = vowel + " " + consonant;
    const alternatives = [vc];
    const substitute = substituteLookup.get(consonant);
    if (substitute) alternatives.push(vowel + " " + substitute);
    const vcOto = checkOto(alternatives, note, singer, 1, true);
    if (!vcOto) return { phonemes: result, sourceLyric: original };
    vc = vcOto.alias;
    const totalDuration = notes.reduce((sum, n) => sum + Number(n.duration || 0), 0);
    let vcLengthMs = 120;
    const nextAttr = attrAt(nextNeighbour, 0);
    const nextColor = nextAttr.voiceColor ?? singer.parentVoiceColor ?? "";
    const nextShift = Number(nextAttr.toneShift ?? singer.parentToneShift ?? 0);
    const nextOto = mappedOto(singer, nextLyric, Number(nextNeighbour.tone) + nextShift, nextColor);
    if (nextOto) vcLengthMs = nextOto.overlap < 0
      ? Number(nextOto.preutterance ?? nextOto.preutter ?? 0) - Number(nextOto.overlap)
      : Number(nextOto.preutterance ?? nextOto.preutter ?? 0);
    const stretch = Number(nextAttr.consonantStretchRatio ?? singer.parentConsonantStretchRatio ?? 1);
    vcLengthMs *= stretch;
    const msToTick = options.msToTick;
    const vcLengthTicks = typeof msToTick === "function" ? Math.min(totalDuration / 2, msToTick(vcLengthMs)) : null;
    const position = vcLengthTicks === null ? null : totalDuration - vcLengthTicks;
    result.push({ phoneme: vc, position, positionMs: vcLengthMs, needsTickConversion: position === null });
    return { phonemes: result, sourceLyric: original };
  }
  return { phonemizeJapaneseCvvc, vowelLookup, consonantLookup, substituteLookup, mappedOto };
});
