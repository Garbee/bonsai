// Runs ahead of the styles so the page never appears in another font first.
const fontKey = "bonsai.font";

function currentFont() {
  return document.documentElement.dataset.font ?? "atkinson";
}

function applyFont(font) {
  if (font === "opendyslexic") document.documentElement.dataset.font = font;
  else delete document.documentElement.dataset.font;
}

function chooseFont(font, onError) {
  applyFont(font);
  try {
    localStorage.setItem(fontKey, currentFont());
  } catch {
    onError();
  }
}

try {
  applyFont(localStorage.getItem(fontKey));
} catch {
  // Without storage, a choice lasts until the page closes.
}
