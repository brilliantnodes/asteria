// Saves a paper as a PDF file, made on this device: nothing is sent anywhere. The paper is laid out
// once more in a hidden frame as wide as a printed page, and drawn from there: words stay words,
// links stay links, and drawings become sharp pictures.
import { jsPDF } from "jspdf";
import bold from "./fonts/archivo-bold.ttf?url";
import regular from "./fonts/archivo-regular.ttf?url";
import wide from "./fonts/archivo-wide.ttf?url";

const FONTS = { regular, bold, wide };
const [PAGE_WIDTH, PAGE_HEIGHT, MARGIN] = [595.28, 841.89, 45]; // A4 in points
const WIDTH = 764; // pixels across the paper, so that words come out as large as in print
const SCALE = (PAGE_WIDTH - 2 * MARGIN) / WIDTH;
const HEIGHT = Math.floor((PAGE_HEIGHT - 2 * MARGIN) / SCALE);
const ASCENT = 0.878; // of the typeface, for the line the letters stand on
const SHARP = 4; // pixels of a picture for each pixel of the page
/** What a page may not be cut through. */
const WHOLE = "tr, dl > div, li, figure, svg, .proof, .signed-off, .certificate, .whole, h2, h3, caption";

const loaded = new Map();
const fontFile = (name) => {
  if (!loaded.has(name)) {
    loaded.set(name, fetch(FONTS[name]).then((answer) => answer.arrayBuffer()).then((bytes) => {
      let text = "";
      new Uint8Array(bytes).forEach((byte) => { text += String.fromCharCode(byte); });
      return btoa(text);
    }));
  }
  return loaded.get(name);
};

/** The paper again, alone in a frame of a page's width, with the same style sheets. */
async function layOut(paper) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = `position: fixed; left: -20000px; top: 0; width: ${WIDTH}px; height: ${HEIGHT}px; border: 0;`;
  document.body.append(frame);
  const inside = frame.contentDocument;
  const styles = [...document.querySelectorAll("link[rel=stylesheet], style")].map((style) => {
    const copy = inside.importNode(style, true);
    if (copy.href) copy.href = style.href;
    inside.head.append(copy);
    return style.href && new Promise((resolve) => { copy.onload = resolve; copy.onerror = resolve; });
  });
  const sheet = inside.createElement("div");
  sheet.className = "paper is-saved";
  sheet.append(...[...paper.querySelector(".paper-sheet").childNodes].map((child) => inside.importNode(child, true)));
  sheet.querySelectorAll(".no-print").forEach((part) => part.remove());
  inside.body.append(sheet);
  await Promise.all(styles);
  await inside.fonts.ready;
  return { frame, sheet, look: (element) => frame.contentWindow.getComputedStyle(element) };
}

const colourOf = (text) => {
  const [r, g, b, a = 1] = (/rgba?\(([^)]+)\)/.exec(text)?.[1] ?? "0 0 0 0").split(/[\s,/]+/).filter(Boolean).map(Number);
  return { rgb: [r, g, b], seen: a > 0 };
};

const DRAWN = ["fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "opacity", "font-size",
  "font-weight", "letter-spacing", "text-anchor", "vector-effect"];

/** A drawing of the page as a picture. It loses the page's style sheets, so each line takes its style along. */
async function pictureOf(svg, look) {
  const copy = svg.cloneNode(true);
  const [from, to] = [[svg, ...svg.querySelectorAll("*")], [copy, ...copy.querySelectorAll("*")]];
  from.forEach((part, i) => {
    const style = look(part);
    to[i].setAttribute("style", DRAWN.map((name) => `${name}:${style.getPropertyValue(name)}`).join(";") + ";font-family:Paper");
  });
  const style = look(svg);
  const [width, height] = [parseFloat(style.width), parseFloat(style.height)];
  copy.setAttribute("width", width * SHARP);
  copy.setAttribute("height", height * SHARP);
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  if (!copy.getAttribute("viewBox")) copy.setAttribute("viewBox", `0 0 ${width} ${height}`);
  if (copy.querySelector("text")) {
    const face = document.createElementNS("http://www.w3.org/2000/svg", "style");
    face.textContent = `@font-face{font-family:Paper;src:url(data:font/ttf;base64,${await fontFile("bold")})}`;
    copy.prepend(face);
  }
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
  await image.decode();
  return { image, width, height, turn: (parseFloat(style.rotate) || 0) * (Math.PI / 180) };
}

const canvasOf = (width, height) => {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * SHARP);
  canvas.height = Math.ceil(height * SHARP);
  const pen = canvas.getContext("2d");
  pen.scale(SHARP, SHARP);
  return { canvas, pen };
};

/** Draws one picture around the middle of its place, turned as on the page. */
function put(pen, { image, width, height, turn }, place) {
  pen.save();
  pen.translate(place.left + place.width / 2, place.top + place.height / 2);
  pen.rotate(turn);
  pen.drawImage(image, -width / 2, -height / 2, width, height);
  pen.restore();
}

/** Fills a box with the two colours of its gradient, along the gradient's own direction. */
function shade(pen, gradient, { width, height }) {
  const angle = ((parseFloat(/linear-gradient\(([\d.]+)deg/.exec(gradient)?.[1] ?? 180) - 90) * Math.PI) / 180;
  const [first, last] = gradient.match(/rgba?\([^)]+\)/g);
  const reach = (Math.abs(width * Math.cos(angle)) + Math.abs(height * Math.sin(angle))) / 2;
  const [x, y] = [Math.cos(angle) * reach, Math.sin(angle) * reach];
  const fill = pen.createLinearGradient(width / 2 - x, height / 2 - y, width / 2 + x, height / 2 + y);
  fill.addColorStop(0, first);
  fill.addColorStop(1, last);
  pen.fillStyle = fill;
  pen.fillRect(0, 0, width, height);
}

/** The lines that a piece of text falls into, with their places. */
function linesOf(node) {
  const range = node.ownerDocument.createRange();
  const lines = [];
  for (const { 0: word, index } of node.data.matchAll(/\S+\s*/g)) {
    // A long address may be broken in the middle of a word. Then every letter is looked at.
    range.setStart(node, index);
    range.setEnd(node, index + word.trimEnd().length);
    const pieces = range.getClientRects().length > 1 ? [...word.trimEnd()].map((letter, i) => [letter, index + i]) : [[word.trimEnd(), index]];
    for (const [text, start] of pieces) {
      range.setStart(node, start);
      range.setEnd(node, start + text.length);
      const place = range.getClientRects()[0];
      if (!place?.width) continue;
      const last = lines.at(-1);
      if (last && Math.abs(last.top - place.top) < 2) Object.assign(last, { end: start + text.length, right: place.right });
      else lines.push({ start, end: start + text.length, left: place.left, right: place.right, top: place.top, bottom: place.bottom });
    }
  }
  return lines.map((line) => ({ ...line, text: node.data.slice(line.start, line.end).replace(/\s+/g, " ") }));
}

/** Everything there is to draw, in the order of the page. */
async function readSheet(sheet, look) {
  const items = [];
  const zero = sheet.getBoundingClientRect();
  const placeOf = (place) => ({
    left: place.left - zero.left, top: place.top - zero.top, width: place.width, height: place.height, bottom: place.bottom - zero.top,
  });
  const proof = sheet.querySelector(".proof");
  const add = (element, item) => items.push({ ...item, last: Boolean(proof?.contains(element)) });

  const visit = async (element) => {
    const style = look(element);
    if (style.display === "none" || style.visibility === "hidden" || element.matches(".sr")) return;
    const place = placeOf(element.getBoundingClientRect());
    if (element.localName === "svg") {
      const { canvas, pen } = canvasOf(place.width, place.height);
      put(pen, await pictureOf(element, look), { ...place, left: 0, top: 0 });
      return add(element, { ...place, picture: canvas });
    }
    if (style.backgroundImage.startsWith("linear-gradient")) {
      const { canvas, pen } = canvasOf(place.width, place.height);
      shade(pen, style.backgroundImage, place);
      for (const svg of element.querySelectorAll(".engraving svg")) {
        const its = placeOf(svg.getBoundingClientRect());
        put(pen, await pictureOf(svg, look), { ...its, left: its.left - place.left, top: its.top - place.top });
      }
      add(element, { ...place, picture: canvas });
    } else if (colourOf(style.backgroundColor).seen) add(element, { ...place, fill: colourOf(style.backgroundColor).rgb });
    for (const side of ["Top", "Bottom", "Left", "Right"]) {
      const thick = parseFloat(style[`border${side}Width`]);
      const kind = style[`border${side}Style`];
      if (!thick || kind === "none" || kind === "hidden") continue;
      const upright = side === "Left" || side === "Right";
      const line = upright
        ? { left: side === "Left" ? place.left : place.left + place.width - thick, top: place.top, width: thick, height: place.height }
        : { left: place.left, top: side === "Top" ? place.top : place.bottom - thick, width: place.width, height: thick };
      const fill = colourOf(style[`border${side}Color`]).rgb;
      const parts = kind === "double" && !upright
        ? [{ ...line, height: thick / 3 }, { ...line, top: line.top + (thick * 2) / 3, height: thick / 3 }] : [line];
      parts.forEach((part) => add(element, { ...part, bottom: part.top + part.height, fill }));
    }
    if (element.localName === "li" && style.listStyleType === "disc") {
      const [size, line] = [parseFloat(style.fontSize), parseFloat(style.lineHeight)];
      add(element, { left: place.left - size * 0.9, top: place.top, width: size * 0.35, height: line, bottom: place.top + line, text: "•", font: "regular", size, rgb: colourOf(style.color).rgb });
    }
    for (const child of element.childNodes) {
      if (child.nodeType === Node.ELEMENT_NODE && !child.matches(".engraving")) await visit(child);
      if (child.nodeType !== Node.TEXT_NODE || !child.data.trim()) continue;
      const url = element.closest("a[href]")?.href;
      const font = parseFloat(style.fontStretch) > 105 ? "wide" : Number(style.fontWeight) >= 550 ? "bold" : "regular";
      const loud = style.textTransform === "uppercase";
      linesOf(child).forEach((line) => add(element, {
        ...placeOf({ ...line, width: line.right - line.left, height: line.bottom - line.top }), url, font,
        text: loud ? line.text.toUpperCase() : line.text, size: parseFloat(style.fontSize), rgb: colourOf(style.color).rgb,
      }));
    }
    return undefined;
  };
  for (const child of sheet.children) await visit(child);
  const whole = [...sheet.querySelectorAll(WHOLE)].map((element) => ({ ...placeOf(element.getBoundingClientRect()), title: element.matches("h2, h3, caption, thead tr") }));
  return { items, whole, proof: proof && placeOf(proof.getBoundingClientRect()), height: zero.height };
}

/** Where the pages begin. No row and no picture is cut, and no title stands alone at the foot of a page. */
function pagesOf({ items, whole, height }) {
  const blocks = [...whole.map((block) => (block.title ? { ...block, bottom: block.bottom + 60 } : block)), ...items.filter(({ text }) => text)];
  const starts = [0];
  while (height - starts.at(-1) > HEIGHT + 1) {
    const from = starts.at(-1);
    let cut = from + HEIGHT;
    for (let moved = true; moved;) {
      const hit = blocks.filter(({ top, bottom }) => top < cut - 0.5 && bottom > cut + 0.5 && top > from + 40).map(({ top }) => top);
      moved = hit.length > 0;
      if (moved) cut = Math.min(...hit);
    }
    starts.push(cut);
  }
  return starts;
}

/** Makes the file and gives it to the browser to save. */
export async function savePdf(paper, { name, title }) {
  const { frame, sheet, look } = await layOut(paper);
  try {
    const page = await readSheet(sheet, look);
    const starts = pagesOf(page);
    const pdf = new jsPDF({ unit: "pt", format: "a4", compress: true });
    pdf.setProperties({ title, creator: "Asteria" });
    for (const font of Object.keys(FONTS)) {
      pdf.addFileToVFS(`${font}.ttf`, await fontFile(font));
      pdf.addFont(`${font}.ttf`, font, "normal");
    }
    starts.slice(1).forEach(() => pdf.addPage());
    // The code to scan belongs at the very bottom of the last page.
    const down = page.proof ? Math.max(0, starts.at(-1) + HEIGHT - page.proof.bottom) : 0;
    const across = (x) => MARGIN + x * SCALE;
    for (const item of page.items) {
      const number = Math.max(0, starts.findLastIndex((start) => item.top >= start - 0.5));
      const y = MARGIN + (item.top - starts[number] + (item.last ? down : 0)) * SCALE;
      const [x, width, height] = [across(item.left), item.width * SCALE, item.height * SCALE];
      pdf.setPage(number + 1);
      if (item.picture) pdf.addImage(item.picture, "PNG", x, y, width, height, undefined, "FAST");
      else if (item.fill) {
        pdf.setFillColor(...item.fill);
        pdf.rect(x, y, width, Math.max(height, 0.4), "F");
      } else {
        const size = item.size * SCALE;
        pdf.setFont(item.font, "normal");
        pdf.setFontSize(size);
        pdf.setTextColor(...item.rgb);
        // The box around a line is a little higher than the letters are tall.
        const foot = y + (height - size * 1.088) / 2 + size * ASCENT;
        pdf.text(item.text, x, foot, { horizontalScale: width / pdf.getTextWidth(item.text) });
        if (item.url) pdf.link(x, y, width, height, { url: item.url });
      }
    }
    if (starts.length > 1) {
      starts.forEach((_, i) => {
        pdf.setPage(i + 1);
        pdf.setFont("regular", "normal");
        pdf.setFontSize(8);
        pdf.setTextColor(76, 95, 107);
        pdf.text(`Page ${i + 1} of ${starts.length}`, PAGE_WIDTH - MARGIN, PAGE_HEIGHT - MARGIN / 2, { align: "right" });
      });
    }
    await pdf.save(`${name}.pdf`, { returnPromise: true });
  } finally {
    frame.remove();
  }
}
