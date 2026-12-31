// Serialize our own SVG tree with computed presentation properties, not user HTML.
const presentation = [
  "fill",
  "fill-opacity",
  "stroke",
  "stroke-opacity",
  "stroke-width",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-linecap",
  "stroke-linejoin",
  "opacity",
  "font-family",
  "font-size",
  "font-weight",
  "text-anchor",
  "dominant-baseline",
  "rx",
  "ry",
  "filter",
  "color",
];
export function exportDiagramSvg(svg: SVGSVGElement) {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const original = [svg, ...svg.querySelectorAll<SVGElement>("*")];
  const copied = [clone, ...clone.querySelectorAll<SVGElement>("*")];
  for (let i = 0; i < original.length; i++) {
    const style = getComputedStyle(original[i]);
    for (const property of presentation) {
      const value = style.getPropertyValue(property);
      if (value && !/url\s*\(/i.test(value))
        copied[i].style.setProperty(property, value);
    }
    copied[i].removeAttribute("class");
  }
  // Export at natural SVG dimensions instead of the current viewer zoom.
  clone.removeAttribute("style");
  const box = svg.viewBox.baseVal;
  clone.setAttribute("width", String(box.width));
  clone.setAttribute("height", String(box.height));
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.style.fontFamily = getComputedStyle(svg).fontFamily;
  return new XMLSerializer().serializeToString(clone);
}
async function diagramPng(svg: SVGSVGElement): Promise<Blob> {
  const box = svg.viewBox.baseVal;
  const scale = Math.min(2, 4096 / Math.max(box.width, box.height));
  const background = getComputedStyle(svg.parentElement ?? svg).backgroundColor;
  const blob = new Blob([exportDiagramSvg(svg)], {
    type: "image/svg+xml;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(box.width * scale));
    canvas.height = Math.max(1, Math.round(box.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable.");
    context.fillStyle = background;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((png) => {
        if (png) resolve(png);
        else reject(new Error("Unable to render diagram image."));
      }, "image/png");
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function copyDiagramImage(svg: SVGSVGElement) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined")
    throw new Error("Image clipboard unavailable.");
  // Start the clipboard operation during the user gesture, even though
  // rasterization must finish asynchronously.
  const png = diagramPng(svg);
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}

export function sanitizeImageFilename(title: string) {
  let name = Array.from(title)
    .map((character) =>
      character.charCodeAt(0) < 32 || '<>:"/\\|?*'.includes(character)
        ? "-"
        : character,
    )
    .join("")
    .trim()
    .replace(/\.png$/i, "")
    .replace(/[. ]+$/g, "");
  name = Array.from(name)
    .slice(0, 120)
    .join("")
    .replace(/[. ]+$/g, "");
  if (!name || !/[\p{L}\p{N}]/u.test(name)) name = "diagram";
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) {
    name = "_" + name;
  }
  return name + ".png";
}

export async function saveDiagramImage(svg: SVGSVGElement, title: string) {
  const png = await diagramPng(svg);
  const url = URL.createObjectURL(png);
  const link = document.createElement("a");
  link.href = url;
  link.download = sanitizeImageFilename(title);
  link.hidden = true;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    // Give the browser time to consume the download URL.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
