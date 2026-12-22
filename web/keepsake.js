// Draw a fresh, front-facing portrait so the download always shows every
// flower, regardless of the current rotation, selection or animation.
async function treePortrait(tree) {
  const artwork = generateBonsai(tree.seed);
  artwork.holder = tree.holder;
  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = 1280;
  drawBonsai(canvas, artwork);
  const ctx = canvas.getContext("2d");
  const flower = document.querySelector(".progress img");
  // File previews cannot export canvases containing local image resources.
  const local = location.protocol === "file:";
  if (!local) await flower.decode();
  tree.messages.forEach((_, index) => {
    const { x, y } = artwork.flowers[index];
    ctx.save();
    ctx.translate(x, y);
    if (index % 2) ctx.rotate(.42);
    if (local) {
      const petal = new Path2D("M0 1C-12-8-11-25-2-21L0-19 2-21C11-23 13-11 0 1Z");
      ctx.scale(1.5, 1.5);
      ctx.fillStyle = "#ffb5a6";
      ctx.strokeStyle = "#cb6b65";
      for (let i = 0; i < 5; i++) {
        ctx.fill(petal);
        ctx.stroke(petal);
        ctx.rotate(2 * Math.PI / 5);
      }
      brushes(ctx).oval(0, 0, 5, 5, "#ffc557", "#ae5038", 2);
    } else {
      ctx.drawImage(flower, -37, -37, 74, 74);
    }
    ctx.restore();
  });

  const cover = document.createElement("canvas");
  cover.width = 2000;
  cover.height = 1400;
  const scene = cover.getContext("2d");
  scene.fillStyle = "#fbf8ef";
  scene.fillRect(0, 0, cover.width, cover.height);
  if (!local) {
    const background = new Image();
    const theme = tree.background ?? "valley";
    background.src = theme === "valley" ? "landscape.webp" : theme + ".webp";
    try {
      await background.decode();
      scene.globalAlpha = .75;
      scene.drawImage(background, 0, 0, cover.width, cover.height);
      scene.globalAlpha = 1;
    } catch {
      // A partially cached tree can still be saved on plain paper.
    }
  }
  const light = scene.createLinearGradient(0, 0, 0, cover.height);
  for (const [offset, color] of [[0, "#fbf8ef"], [.48, "#fbf8ef00"], [.83, "#fbf8ef77"], [1, "#fbf8ef"]]) {
    light.addColorStop(offset, color);
  }
  scene.fillStyle = light;
  scene.fillRect(0, 0, cover.width, cover.height);
  scene.filter = "blur(18px)";
  brushes(scene).oval(1000, 1310, 480, 30, "#47391c33");
  scene.filter = "none";
  scene.drawImage(canvas, 200, 50);
  return cover.toDataURL("image/jpeg", .95);
}

function keepsakeHTML(title, messages, portrait) {
  // Only the portrait and plain text belong in the portable copy. Escape all
  // user-supplied text, including the title, before embedding it in markup.
  const escape = text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const notes = messages.map(({ sender, text }) =>
    `<article><h2 dir="auto">From ${escape(sender)}</h2><p dir="auto">${escape(text)}</p></article>`,
  );
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} · Bonsai</title>
<style>
body { margin:0 auto; max-width:58rem; padding:3rem 0; background:#fbf8ef; color:#193f34;
  font: 1.1rem/1.6 "Avenir Next",system-ui,sans-serif; text-align:center; overflow-wrap:anywhere }
h1,h2 { font:normal clamp(2rem,6vw,4rem)/1.15 Georgia,serif; letter-spacing:-.035em; margin:0 0 .6rem }
h2 { font-size:1.7rem }
h1,article { padding-inline:1.5rem }
img { display:block; width:100%; margin:1rem auto }
article { max-width:32rem; margin:auto; padding-block:1.5rem; break-inside:avoid }
article::before { content:"✿"; color:#bf7167; display:block; margin-bottom:.6rem }
p { white-space:pre-wrap; margin:0 }
@media print { body { padding:0; background:white; font-size:12pt } header { break-inside:avoid }
  img { max-height:50vh; object-fit:contain } }
</style>
<header><h1 dir="auto">${escape(title)}</h1>${messages.length} ${messages.length === 1 ? "flower" : "flowers"}
<img alt="Flowering bonsai" src="${portrait}"></header>
${notes.join("\n")}
</html>`;
}

async function downloadKeepsake(tree, title) {
  const html = keepsakeHTML(title, tree.messages, await treePortrait(tree));
  const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${title.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "Bonsai"} - keepsake.html`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
