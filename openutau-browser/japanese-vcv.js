/* Source-preserving browser adaptation of OpenUtau's JapaneseVCVPhonemizer.
 * Upstream: OpenUtau.Plugin.Builtin/JapaneseVCVPhonemizer.cs
 * Revision: 08222cb7c48c4ab47faa34a6efc34e2c00898a1e
 * This module implements alias selection only; it is not a renderer.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.VBSOpenUtauPhonemizers = Object.assign(root.VBSOpenUtauPhonemizers || {}, api);
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const vowelLines = [
    "a=ぁ,あ,か,が,さ,ざ,た,だ,な,は,ば,ぱ,ま,ゃ,や,ら,わ,ァ,ア,カ,ガ,サ,ザ,タ,ダ,ナ,ハ,バ,パ,マ,ャ,ヤ,ラ,ワ,a",
    "e=ぇ,え,け,げ,せ,ぜ,て,で,ね,へ,べ,ぺ,め,れ,ゑ,ェ,エ,ケ,ゲ,セ,ゼ,テ,デ,ネ,ヘ,ベ,ペ,メ,レ,ヱ,e",
    "i=ぃ,い,き,ぎ,し,じ,ち,ぢ,に,ひ,び,ぴ,み,り,ゐ,ィ,イ,キ,ギ,シ,ジ,チ,ヂ,ニ,ヒ,ビ,ピ,ミ,リ,ヰ,i",
    "o=ぉ,お,こ,ご,そ,ぞ,と,ど,の,ほ,ぼ,ぽ,も,ょ,よ,ろ,を,ォ,オ,コ,ゴ,ソ,ゾ,ト,ド,ノ,ホ,ボ,ポ,モ,ョ,ヨ,ロ,ヲ,o",
    "n=ん,n",
    "u=ぅ,う,く,ぐ,す,ず,つ,づ,ぬ,ふ,ぶ,ぷ,む,ゅ,ゆ,る,ゥ,ウ,ク,グ,ス,ズ,ツ,ヅ,ヌ,フ,ブ,プ,ム,ュ,ユ,ル,ヴ,u",
    "N=ン,ng",
  ];
  const vowelLookup = new Map();
  for (const line of vowelLines) {
    const split = line.indexOf("=");
    const vowel = line.slice(0, split);
    for (const lyric of line.slice(split + 1).split(",")) vowelLookup.set(lyric, vowel);
  }
  const normalize = value => String(value ?? "").normalize("NFC");
  const lastUnicodeElement = value => Array.from(normalize(value)).at(-1) || "";
  function hasTone(subbank, tone) {
    const tones = subbank.tones ?? subbank.toneSet ?? [];
    if (tones instanceof Set) return tones.has(tone);
    if (Array.isArray(tones)) return tones.includes(tone);
    if (typeof tones === "string") return tones.split(/[ ,]+/).includes(String(tone));
    return false;
  }
  function findOto(singer, alias) {
    if (typeof singer.findOto === "function") return singer.findOto(alias) || null;
    const otos = singer.otos instanceof Map ? singer.otos : new Map((singer.otos || []).map(oto => [oto.alias, oto]));
    return otos.get(alias) || null;
  }
  // Mirrors ClassicSinger.TryGetMappedOto's pitch/color mapping order.
  function tryGetMappedOto(singer, phoneme, tone, color) {
    const subbanks = singer.subbanks || [];
    const colored = subbanks.find(bank => (bank.color || "") === (color || "") && hasTone(bank, tone));
    if (colored) {
      const oto = findOto(singer, `${colored.prefix || ""}${phoneme}${colored.suffix || ""}`);
      if (oto) return oto;
    }
    const neutral = subbanks.find(bank => !(bank.color || "") && hasTone(bank, tone));
    if (neutral) {
      const oto = findOto(singer, `${neutral.prefix || ""}${phoneme}${neutral.suffix || ""}`);
      if (oto) return oto;
    }
    return findOto(singer, phoneme);
  }
  function isColorMatch(oto, color) {
    if (typeof oto.isColorMatch === "function") return !!oto.isColorMatch(color);
    return !color || !oto.color || oto.color === color;
  }
  // Mirrors JapaneseVCVPhonemizer.CheckOtoUntilHit, including alternate aliases.
  function checkOtoUntilHit(candidates, note, singer) {
    const attr = (note.phonemeAttributes || []).find(item => item.index === 0) || {};
    const color = attr.voiceColor ?? singer.parentVoiceColor ?? "";
    const shift = Number(attr.toneShift ?? singer.parentToneShift ?? 0);
    const alternate = attr.alternate ?? singer.parentAlternate ?? null;
    const otos = [];
    for (const candidate of candidates) {
      // Upstream uses if/else-if: one mapped alias per candidate, with
      // the alternate alias taking precedence over the unmodified alias.
      const alt = alternate !== null && alternate !== undefined
        ? tryGetMappedOto(singer, `${candidate}${alternate}`, Number(note.tone) + shift, color)
        : null;
      if (alt) {
        otos.push(alt);
      } else {
        const oto = tryGetMappedOto(singer, candidate, Number(note.tone) + shift, color);
        if (oto) otos.push(oto);
      }
    }
    return otos.find(oto => isColorMatch(oto, color)) || otos[0] || null;
  }
  function phonemizeJapaneseVcv(note, previousNeighbour, singer) {
    if (!note || !singer) throw new TypeError("note and singer are required");
    const lyric = normalize(note.lyric);
    if (note.phoneticHint) {
      const hint = normalize(note.phoneticHint);
      const hinted = checkOtoUntilHit([hint], note, singer);
      return { phoneme: hinted ? hinted.alias : hint, oto: hinted, source: "phoneticHint" };
    }
    let candidates = [`- ${lyric}`, lyric];
    if (previousNeighbour) {
      const previousLyric = normalize(previousNeighbour.phoneticHint || previousNeighbour.lyric);
      const vowel = vowelLookup.get(lastUnicodeElement(previousLyric));
      if (vowel) candidates = [`${vowel} ${lyric}`, `* ${lyric}`, lyric, `- ${lyric}`];
    }
    const oto = checkOtoUntilHit(candidates, note, singer);
    return { phoneme: oto ? oto.alias : lyric, oto, candidates, source: oto ? "oto" : "lyric" };
  }
  return { phonemizeJapaneseVcv, tryGetMappedOto, checkOtoUntilHit, vowelLookup };
});
