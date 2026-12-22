// English spelling only approximates pronunciation. Account for a few common
// words where vowel groups are a particularly poor guide.
const syllableExceptions = new Map([
  ["anyone", 3], ["business", 2], ["cafe", 2], ["chocolate", 2], ["evening", 2], ["every", 2],
  ["everybody", 4], ["everyone", 3], ["everything", 3], ["everywhere", 3],
  ["lion", 2], ["lions", 2], ["naive", 2], ["quiet", 2], ["quietly", 3],
  ["rhythm", 2], ["rhythms", 2], ["science", 2],
]);

function wordSyllables(word) {
  // Keep contractions together. The ending adds a beat in "didn't" but
  // stays silent in "don't", "can't" and "we're".
  if (word.endsWith("n't")) {
    const stem = word.slice(0, -3);
    return wordSyllables(stem) + (/^(ai|are|ca|do|sha|were|wo)$/.test(stem) ? 0 : 1);
  }
  word = word.replace(/'(s|re|ll|ve|d|m)$/, "");
  if (syllableExceptions.has(word)) return syllableExceptions.get(word);

  // Drop a silent e, including in inflections like "waves" and "loved".
  // Keep consonant + le ("little"), "wanted" and "wishes".
  if (!/[^aeiouy]le[sd]?$|[td]ed$|(?:[cs]h|[csxzg])es$/.test(word)) {
    word = word.replace(/([^aeiouy])e(?=[sd]?$|ly$|(?:ful|less)(?:ness)?$)/, "$1");
  }
  word = word.replace(/^some(?=[^aeiouy])/, "som").replace(/qu/g, "q");
  const groups = word.match(/[aeiouy]+/g) ?? [];
  // Adjacent vowels can have separate sounds, as in "poem" or "playing".
  const split = word.match(/poe|[aeiouy]ing|io(?!n|us)|ia(?!l)|[aeiou]y[aeiou]/g) ?? [];
  return Math.max(1, groups.length + split.length);
}

function countSyllables(line) {
  const normalized = line.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("’", "'");
  const words = normalized.match(/[a-z]+(?:'[a-z]+)*/g) ?? [];
  return words.reduce((total, word) => total + wordSyllables(word), 0);
}

function haikuLines(text) {
  const targets = [5, 7, 5];
  const lines = text.split(/\r\n?|\n/);
  while (lines.length < targets.length) lines.push("");
  return lines.map((line, index) => ({ line, count: countSyllables(line), target: targets[index] }));
}

function showHaikuCounts(message, counts) {
  const lines = haikuLines(message.value);
  while (counts.childElementCount > lines.length) counts.lastElementChild.remove();
  lines.forEach(({ line, count, target }, index) => {
    let row = counts.children[index];
    if (!row) {
      row = document.createElement("div");
      const output = document.createElement("output");
      output.setAttribute("aria-label", `Line ${index + 1}, estimated syllables`);
      row.append(output);
      counts.append(row);
    }
    if (row.dataset.line === line) return;
    // Mirror wrapping without changing the text, selection or undo history.
    row.dataset.line = line;
    const output = row.firstElementChild;
    const label = target ? `${count} / ${target}` : String(count);
    // An output is a live region. Announce only changes to the count.
    if (output.textContent !== label) output.textContent = label;
    output.classList.toggle("met", count === target);
    output.classList.toggle("over", target !== undefined && count > target);
  });
  counts.scrollTop = message.scrollTop;
}
