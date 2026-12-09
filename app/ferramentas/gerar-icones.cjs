// Gera os PNGs do app (PWA/APK) a partir dos SVGs em public/icones. Rodar: npx electron ferramentas/gerar-icones.cjs
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const pasta = path.join(__dirname, '..', 'public', 'icones');
const saidas = [
  ['icone.svg', 'icone-192.png', 192],
  ['icone.svg', 'icone-512.png', 512],
  ['icone-maskable.svg', 'icone-maskable-512.png', 512],
  ['icone-maskable.svg', 'apple-touch-icon.png', 180],
  ['icone.svg', 'favicon-32.png', 32],
];

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  // Uma janela só (abrir e fechar várias seguidas falha no carregamento seguinte).
  const w = new BrowserWindow({ show: false, width: 512, height: 512, useContentSize: true, frame: false, transparent: true, webPreferences: { offscreen: true } });
  const svgs = Object.fromEntries([...new Set(saidas.map((s) => s[0]))].map((n) => [n, Buffer.from(fs.readFileSync(path.join(pasta, n))).toString('base64')]));
  const imgs = saidas.map(([svg, , lado], i) => `<img id="i${i}" style="display:none;width:${lado}px;height:${lado}px" src="data:image/svg+xml;base64,${svgs[svg]}">`).join('');
  const tmp = path.join(os.tmpdir(), 'stonkshub-icones.html');
  fs.writeFileSync(tmp, `<!doctype html><html><body style="margin:0;background:transparent">${imgs}</body></html>`);
  await w.loadFile(tmp);
  for (let i = 0; i < saidas.length; i++) {
    const [, png, lado] = saidas[i];
    await w.webContents.executeJavaScript(`document.querySelectorAll('img').forEach((e, j) => (e.style.display = j === ${i} ? 'block' : 'none')); true`);
    await new Promise((r) => setTimeout(r, 300));
    const img = await w.webContents.capturePage({ x: 0, y: 0, width: lado, height: lado });
    fs.writeFileSync(path.join(pasta, png), img.resize({ width: lado, height: lado }).toPNG());
    console.log('ok', png, lado);
  }
  w.destroy();
  fs.rmSync(tmp, { force: true });
  app.quit();
});
