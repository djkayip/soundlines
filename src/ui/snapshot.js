/**
 * Keeps the picture just drawn as a file, with lines under it that tell where and when it was, so that a fault found in the world
 * can be found again. Call it straight after drawing: a moment later the browser has emptied the canvas.
 * @param {HTMLCanvasElement} view  @param {string[]} lines
 */
export function snapshot(view, lines, now = new Date()) {
  const { width: w, height: h } = view, size = Math.max(13, Math.round(Math.min(w / 82, h / 34))), strip = Math.round(size * (1.55 * lines.length + 1));
  const sheet = Object.assign(document.createElement('canvas'), { width: w, height: h + strip }), pen = sheet.getContext('2d');
  pen.drawImage(view, 0, 0); pen.fillStyle = '#262338'; pen.fillRect(0, h, w, strip);
  pen.fillStyle = '#f4ede6'; pen.font = `${size}px system-ui, sans-serif`; pen.textBaseline = 'middle';
  lines.forEach((line, i) => pen.fillText(line, size, h + size * (1.55 * (i + 0.5) + 0.5), w - size * 2));
  const two = (n) => String(n).padStart(2, '0'), name = `soundlines-${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}.jpg`;
  return new Promise((done, fail) => sheet.toBlob((blob) => {
    sheet.width = sheet.height = 0; if (!blob) { fail(new Error('no picture')); return; }
    const href = URL.createObjectURL(blob), a = Object.assign(document.createElement('a'), { href, download: name });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(href), 20000); done(name);
  }, 'image/jpeg', 0.93));
}
