/* Mesa de trabajo — lógica y animaciones (JavaScript sin dependencias, salvo page-flip y pdf.js) */

/* Referencia a un elemento del HTML: se rellena al arrancar con los data-ref del HTML */
function crearRef() { return { current: null }; }

/* Busca "pc.x" dentro de un objeto */
function leer(obj, ruta) { return ruta.split('.').reduce((o, k) => (o == null ? o : o[k]), obj); }

/* Base mínima: estado + repintado del HTML a partir de renderVals()
   - data-style="prop:{valor}"  → estilos que cambian en vivo
   - data-text="valor"              → textos que cambian
   - data-on-click / data-on-pointerdown="valor" → eventos
   - data-ref="valor"               → referencias a elementos (canvas, vídeo, libros) */
class Componente {
  constructor(props) {
    this.props = props || {};
    this.state = {};
  }
  setState(cambio) {
    const nuevo = typeof cambio === 'function' ? cambio(this.state, this.props) : cambio;
    if (nuevo) this.state = { ...this.state, ...nuevo };
    this.pintar();
    if (this.componentDidUpdate) this.componentDidUpdate();
  }
  forceUpdate() { this.pintar(); }
  montar(raiz) {
    this.raiz = raiz;
    this.estilos = [...raiz.querySelectorAll('[data-style]')].map((el) => ({
      el,
      decl: el.dataset.style.split(/;(?![^(]*\))/).filter(Boolean).map((d) => {
        const i = d.indexOf(':');
        return [d.slice(0, i).trim(), d.slice(i + 1).trim()];
      }),
    }));
    this.textos = [...raiz.querySelectorAll('[data-text]')];
    this.vals = this.renderVals();
    raiz.querySelectorAll('[data-ref]').forEach((el) => {
      const r = leer(this.vals, el.dataset.ref);
      if (r && 'current' in r) r.current = el;
    });
    ['click', 'pointerdown'].forEach((tipo) => {
      raiz.querySelectorAll('[data-on-' + tipo + ']').forEach((el) => {
        const clave = el.getAttribute('data-on-' + tipo);
        el.addEventListener(tipo, (e) => { const fn = leer(this.vals, clave); if (fn) fn(e); });
      });
    });
    this.pintar();
    if (this.componentDidMount) this.componentDidMount();
  }
  pintar() {
    if (!this.raiz) return;
    const v = (this.vals = this.renderVals());
    for (const { el, decl } of this.estilos) {
      for (const [prop, plantilla] of decl) {
        el.style.setProperty(prop, plantilla.replace(/\{([\w.]+)\}/g, (_, k) => String(leer(v, k))));
      }
    }
    for (const el of this.textos) {
      const txt = String(leer(v, el.dataset.text));
      if (el.textContent !== txt) el.textContent = txt;
    }
  }
}

class Mesa extends Componente {
  videoRef = crearRef();
  pdfCanvasRef = crearRef();
  formNameRef = crearRef();
  formTypeRef = crearRef();
  formMsgRef = crearRef();
  pcPdfRefs = Array.from({ length: 29 }, () => crearRef());
  cfPdfRefs = Array.from({ length: 18 }, () => crearRef());
  cfManualDone = false;
  revPdfRefs = Array.from({ length: 24 }, () => crearRef());
  revDoc = null;
  revRendered = false;
  async renderRev() {
    if (this.revBusy) return;
    this.revBusy = true;
    try {
      const doc = await this.ensureRevPdf();
      for (let i = 1; i <= Math.min(24, doc.numPages); i++) {
        const canvas = this.revPdfRefs[i - 1].current;
        if (!canvas || canvas.dataset.rev === String(i)) continue;
        const page = await doc.getPage(i);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: 1400 / base.width });
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        canvas.dataset.rev = String(i);
      }
    } catch (e) { console.warn('revista render', e); } finally { this.revBusy = false; }
  }
  async ensureRevPdf() {
    if (this.revDoc) return this.revDoc;
    const pdfjs = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
    this.revDoc = await pdfjs.getDocument('uploads/revista/revista.pdf').promise;
    return this.revDoc;
  }
  lbCanvasRef = crearRef();
  lbPage = 0;
  lbZoom = 1;
  lbSrc = 'pc';
  lbImg = '';
  pcDoc = null;
  async renderCafeManual() {
    if (this.cfManualDone) return;
    this.cfManualDone = true;
    try {
      const doc = await this.ensurePdf();
      for (let i = 1; i <= Math.min(18, doc.numPages); i++) {
        const canvas = this.cfPdfRefs[i - 1].current;
        if (!canvas) continue;
        const page = await doc.getPage(i);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: 2000 / base.width });
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      }
    } catch (e) { console.warn('cafe manual render', e); this.cfManualDone = false; }
  }
  lbTotal() { return this.lbSrc === 'cafe' ? 18 : (this.lbSrc === 'rev' ? 24 : 29); }
  lbDoc() { return this.lbSrc === 'cafe' ? this.pdfDoc : (this.lbSrc === 'rev' ? this.revDoc : this.pcDoc); }
  openLightbox(n, src) {
    this.lbSrc = src || 'pc';
    this.lbPage = n;
    this.lbZoom = 1;
    this.forceUpdate();
    setTimeout(() => this.drawLightbox(), 30);
  }
  stepLightbox(d) {
    if (this.lbSrc === 'img') return;
    const n = Math.max(1, Math.min(this.lbTotal(), this.lbPage + d));
    if (n === this.lbPage) return;
    this.lbPage = n;
    this.forceUpdate();
    this.drawLightbox();
  }
  async drawLightbox() {
    try {
      const canvas = this.lbCanvasRef.current;
      if (canvas && (this.lbSrc === 'img' || (this.lbSrc === 'pc' && this.lbPage === 21))) {
        const img = new Image();
        img.src = this.lbSrc === 'img' ? this.lbImg : 'uploads/captura-estil-fotografic.png';
        await img.decode();
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        canvas.getContext('2d').drawImage(img, 0, 0);
        return;
      }
      const doc = this.lbDoc();
      if (!canvas || !doc || !this.lbPage) return;
      const page = await doc.getPage(this.lbPage);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 2200 / base.width });
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    } catch (e) { console.warn('lightbox render', e); }
  }
  pcManualDone = false;
  async renderManual() {
    if (this.pcManualDone) return;
    this.pcManualDone = true;
    try {
      const pdfjs = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
      const doc = await pdfjs.getDocument('uploads/pclub-manual.pdf').promise;
      this.pcDoc = doc;
      for (let i = 1; i <= Math.min(29, doc.numPages); i++) {
        const canvas = this.pcPdfRefs[i - 1].current;
        if (!canvas) continue;
        const page = await doc.getPage(i);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: 2000 / base.width });
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      }
    } catch (e) { console.warn('manual render', e); this.pcManualDone = false; }
  }
  pdfDoc = null;
  pdfPage = 1;
  pdfTotal = 18;
  books = {};
  maxTurn = { pc: 18, sev: 2, mag: 3, cafe: 13, rev: 13, yo: 3 };
  async ensurePdf() {
    if (this.pdfDoc) return this.pdfDoc;
    const pdfjs = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
    this.pdfDoc = await pdfjs.getDocument('uploads/manual-solell.pdf').promise;
    this.pdfTotal = this.pdfDoc.numPages;
    this.forceUpdate();
    return this.pdfDoc;
  }
  async drawPdf() {
    try {
      const doc = await this.ensurePdf();
      const canvas = this.pdfCanvasRef.current;
      if (!canvas) return;
      const page = await doc.getPage(this.pdfPage);
      const viewport = page.getViewport({ scale: 1100 / page.getViewport({ scale: 1 }).width });
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    } catch (e) { console.warn('pdf render', e); }
  }
  stepPdf(d) {
    this.pdfPage = Math.max(1, Math.min(this.pdfTotal, this.pdfPage + d));
    this.forceUpdate();
    this.drawPdf();
  }
  ids = ['pc', 'sev', 'mag', 'cafe', 'rev', 'yo'];
  scatter = {
    pc:   { x: 60,  y: 110, r: -7 },
    sev:  { x: 330, y: 260, r: 4.5 },
    mag:  { x: 150, y: 470, r: 6 },
    cafe: { x: 680, y: 70, r: 2 },
    rev:  { x: 640, y: 400, r: -4 },
    yo:   { x: 0, y: 0, r: -2 },
    card: { x: 880, y: 640, r: 8 },
  };
  tidyPos = {
    pc:   { x: 80,  y: 130, r: 0 },
    sev:  { x: 420, y: 130, r: 0 },
    mag:  { x: 760, y: 130, r: 0 },
    cafe: { x: 1100, y: 130, r: 0 },
    rev:  { x: 80,  y: 570, r: 0 },
    yo:   { x: 420, y: 570, r: 0 },
    card: { x: 760, y: 590, r: 0 },
  };
  constructor(props) {
    super(props);
    this.mobile = window.innerWidth < 760;
    this.bookRefs = {};
    this.ids.forEach((id) => { this.bookRefs[id] = crearRef(); });
    if (this.mobile) {
      const cx = Math.max(8, (window.innerWidth - 300) / 2);
      let y = 100;
      this.ids.forEach((id, i) => {
        const pos = { x: cx, y, r: i % 2 ? 1.5 : -1.5 };
        this.scatter[id] = pos;
        this.tidyPos[id] = { ...pos, r: 0 };
        y += (id === 'card' ? 88 : this.dim(id).h) + 48;
      });
      this.deskH = y + 20;
    } else {
      this.scatter.yo = { x: (window.innerWidth - 300) / 2, y: Math.max(40, (window.innerHeight - 390) / 2), r: -2 };
    }
    const items = {};
    this.ids.forEach((id, i) => { items[id] = { ...this.scatter[id], z: id === 'yo' ? this.ids.length + 1 : i + 1, turned: 0 }; });
    this.state = { items, topZ: this.ids.length, tidy: false, dragging: null, maximized: null };
    this.drag = null;
  }
  initBooks = () => {
    if (!(window.St && window.St.PageFlip)) { this.bookTimer = setTimeout(this.initBooks, 120); return; }
    this.ids.forEach((id) => {
      const el = this.bookRefs[id] && this.bookRefs[id].current;
      if (!el || this.books[id]) return;
      try {
        const pf = new window.St.PageFlip(el, {
          width: this.dim(id).w, height: this.dim(id).h, size: 'fixed',
          showCover: true, usePortrait: false,
          flippingTime: 700, maxShadowOpacity: 0.45,
          useMouseEvents: false, mobileScrollSupport: false,
          autoSize: false, showPageCorners: false, drawShadow: true,
        });
        pf.loadFromHTML(el.querySelectorAll('.page'));
        this.books[id] = pf;
        const turned = (this.state.items[id] || {}).turned || 0;
        if (turned > 0) pf.turnToPage(Math.min(turned * 2, pf.getPageCount() - 1));
      } catch (e) { console.warn('pageflip init', id, e); }
    });
  };
  componentDidMount() {
    this.renderManual();
    this.renderCafeManual();
    if (this.props.startTidy && !this.state.tidy && !this.mobile) this.toggleTidy();
    this.setState((s) => {
      const items = { ...s.items };
      this.ids.forEach((id, i) => { if (!items[id]) items[id] = { ...this.scatter[id], z: i + 1, turned: 0 }; });
      return { items };
    });
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('keydown', this.onKey);
    const v = this.videoRef.current;
    if (v) { v.muted = true; v.play().catch(() => {}); }
    this.drawPdf();
    this.initBooks();
  }
  componentDidUpdate() {
    const r = this.state.items && this.state.items.rev;
    if (r && r.turned > 0) this.renderRev();
  }
  componentWillUnmount() {
    clearTimeout(this.bookTimer);
    Object.values(this.books).forEach((pf) => { try { pf.destroy(); } catch (e) {} });
    this.books = {};
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('keydown', this.onKey);
  }
  onKey = (e) => {
    if (this.lbPage) {
      if (e.key === 'Escape') { this.lbPage = 0; this.forceUpdate(); return; }
      if (e.key === 'ArrowRight') { this.stepLightbox(1); return; }
      if (e.key === 'ArrowLeft') { this.stepLightbox(-1); return; }
      return;
    }
    if (e.key === 'Escape') this.closeMax();
  };
  fill(items) {
    const out = { ...items };
    this.ids.forEach((id, i) => {
      const base = { ...this.scatter[id], z: i + 1, turned: 0 };
      out[id] = out[id] ? { ...base, ...out[id] } : base;
    });
    return out;
  }
  dim(id) { return (id === 'pc' || id === 'cafe') ? { w: 356, h: 211 } : (id === 'rev' ? { w: 276, h: 390 } : { w: 300, h: 390 }); }
  rect(items, id) {
    const it = items[id];
    if (id === 'card') return { x: it.x, y: it.y, w: 210, h: 88 };
    const d = this.dim(id);
    const open = it.turned > 0;
    return { x: open ? it.x - d.w : it.x, y: it.y, w: open ? d.w * 2 : d.w, h: d.h };
  }
  shoveOthers(items, id) {
    const W = window.innerWidth, H = window.innerHeight, M = 16;
    const a = this.rect(items, id);
    const out = { ...items };
    const hit = (p, q) => Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x) > 0 && Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y) > 0;
    const placedRects = [a];
    const overlaps = (r) => placedRects.some((p) => hit(p, r));
    this.ids.forEach((oid) => {
      if (oid === id || oid === this.state.maximized) return;
      const b = this.rect(out, oid);
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ox <= 0 || oy <= 0) return;
      const it = { ...out[oid] };
      const bcx = b.x + b.w / 2, acx = a.x + a.w / 2;
      const bcy = b.y + b.h / 2, acy = a.y + a.h / 2;
      const dOid = this.dim(oid);
      const openOid = b.w === dOid.w * 2;
      const clampX = (nx) => Math.max(8 + (openOid ? dOid.w : 0), Math.min(nx, W - (openOid ? dOid.w : b.w) - 8));
      const clampY = (ny) => Math.max(8, Math.min(ny, H - b.h - 8));
      const cands = [];
      const dirX = bcx >= acx ? 1 : -1, dirY = bcy >= acy ? 1 : -1;
      const candX = (d) => ({ x: d > 0 ? a.x + a.w + M : a.x - b.w - M, y: b.y });
      const candY = (d) => ({ x: b.x, y: d > 0 ? a.y + a.h + M : a.y - b.h - M });
      if (ox < oy) cands.push(candX(dirX), candX(-dirX), candY(dirY), candY(-dirY));
      else cands.push(candY(dirY), candY(-dirY), candX(dirX), candX(-dirX));
      let placed = false;
      for (const c of cands) {
        const nx = clampX(c.x), ny = clampY(c.y);
        const r = { x: nx, y: ny, w: b.w, h: b.h };
        if (!overlaps(r)) {
          it.x = nx + (openOid ? dOid.w : 0);
          it.y = ny;
          placedRects.push(r);
          placed = true;
          break;
        }
      }
      if (!placed) { it.z = Math.min(it.z, out[id].z - 1); placedRects.push(b); }
      out[oid] = it;
    });
    const maxZ = Math.max(...this.ids.filter((i) => i !== id).map((i) => out[i].z));
    if (out[id].z <= maxZ) out[id] = { ...out[id], z: maxZ + 1 };
    return out;
  }
  makeDown = (id) => (e) => {
    this.tap = (this.state.maximized !== id && !(e.target.closest && e.target.closest('a,button,input,textarea,select,canvas,video'))) ? { id, x: e.clientX, y: e.clientY } : null;
    if (this.mobile) return;
    if (this.state.maximized === id) return;
    const filled = this.fill(this.state.items);
    const it = filled[id];
    this.drag = { id, dx: e.clientX - it.x, dy: e.clientY - it.y };
    const a = this.rect(filled, id);
    const covered = this.ids.some((oid) => {
      if (oid === id) return false;
      const o = filled[oid];
      if (o.z <= it.z) return false;
      const b = this.rect(filled, oid);
      return Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0;
    });
    this.setState((s) => {
      const items = this.fill(s.items);
      if (covered) return { dragging: id, items: this.shoveOthers(items, id) };
      const maxZ = Math.max(...this.ids.map((i) => items[i].z));
      return { dragging: id, items: { ...items, [id]: { ...items[id], z: maxZ + 1 } } };
    });
  };
  onMove = (e) => {
    if (!this.drag) return;
    const { id, dx, dy } = this.drag;
    this.setState((s) => { const items = this.fill(s.items); return { items: { ...items, [id]: { ...items[id], x: e.clientX - dx, y: e.clientY - dy } } }; });
  };
  onUp = (e) => {
    const tap = this.tap;
    this.tap = null;
    if (tap && this.ids.includes(tap.id) && this.state.maximized !== tap.id && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 5) {
      this.drag = null;
      this.setState({ dragging: null, maximized: tap.id });
      return;
    }
    this.drag = null;
    if (this.state.dragging) this.setState({ dragging: null });
  };
  makeTurn = (id, dir) => (e) => {
    e.stopPropagation();
    if (id === 'rev') this.renderRev();
    const cur = this.fill(this.state.items)[id].turned;
    const turned = Math.max(0, Math.min(this.maxTurn[id], cur + dir));
    if (turned === cur) return;
    const pf = this.books[id];
    if (pf) { if (dir > 0) pf.flipNext('bottom'); else pf.flipPrev('bottom'); }
    this.setState((s) => {
      const filled = this.fill(s.items);
      const it = filled[id];
      if (this.mobile) return { items: { ...filled, [id]: { ...it, turned } } };
      let x = it.x;
      if (turned > 0 && s.maximized !== id) x = Math.max(x, 315);
      const items = { ...filled, [id]: { ...it, turned, x } };
      return { items: this.shoveOthers(items, id) };
    });
  };
  closeBook = (id) => {
    const pf = this.books[id];
    if (pf) { try { pf.flip(0, 'bottom'); } catch (err) { try { pf.turnToPage(0); } catch (e2) {} } }
    this.setState((s) => {
      const filled = this.fill(s.items);
      return { items: { ...filled, [id]: { ...filled[id], turned: 0 } } };
    });
  };
  makeMax = (id) => (e) => {
    e.stopPropagation();
    if (this.state.maximized === id) { this.closeBook(id); this.setState({ maximized: null }); return; }
    this.setState({ maximized: id });
  };
  closeMax = () => {
    const id = this.state.maximized;
    if (!id) return;
    this.closeBook(id);
    this.setState({ maximized: null });
  };
  toggleTidy = () => {
    this.setState((s) => {
      const tidy = !s.tidy;
      const src = tidy ? this.tidyPos : this.scatter;
      const filled = this.fill(s.items);
      const items = {};
      this.ids.forEach((id) => { items[id] = { ...filled[id], ...src[id], turned: 0 }; });
      return { tidy, items };
    });
    this.ids.forEach((id) => { const pf = this.books[id]; if (pf) { try { pf.turnToPage(0); } catch (e) {} } });
  };
  renderVals() {
    const out = {
      videoRef: this.videoRef,
      ...Object.fromEntries(this.pcPdfRefs.map((r, i) => ['pcp' + (i + 1), r])),
      ...Object.fromEntries(this.pcPdfRefs.map((r, i) => ['openM' + (i + 1), (e) => { e.stopPropagation(); this.openLightbox(i + 1, 'pc'); }])),
      ...Object.fromEntries(this.cfPdfRefs.map((r, i) => ['cfp' + (i + 1), r])),
      ...Object.fromEntries(this.cfPdfRefs.map((r, i) => ['openC' + (i + 1), (e) => { e.stopPropagation(); this.openLightbox(i + 1, 'cafe'); }])),
      ...Object.fromEntries(this.revPdfRefs.map((r, i) => ['rvp' + (i + 1), r])),
      ...Object.fromEntries(this.revPdfRefs.map((r, i) => ['openR' + (i + 1), (e) => { e.stopPropagation(); this.openLightbox(i + 1, 'rev'); }])),
      lbCanvasRef: this.lbCanvasRef,
      lbDisplay: this.lbPage ? 'block' : 'none',
      openImgNew: (e) => { e.stopPropagation(); this.lbImg = 'uploads/captura-variants.png'; this.openLightbox(1, 'img'); },
      lbTitle: this.lbSrc === 'cafe' ? 'SOLELL CAFÉ · MANUAL DE IDENTIDAD' : (this.lbSrc === 'rev' ? 'REVISTA · PART DE LA LLAR' : 'P.CLUB ✶ MANUAL DE MARCA'),
      lbLabel: this.lbSrc === 'img' ? 'variants de logo' : (this.lbPage || 1) + ' / ' + this.lbTotal(),
      lbWidth: Math.round(this.lbZoom * 100) + '%',
      lbZoomLabel: Math.round(this.lbZoom * 100) + '%',
      lbClose: (e) => { e.stopPropagation(); this.lbPage = 0; this.forceUpdate(); },
      lbPrev: (e) => { e.stopPropagation(); this.stepLightbox(-1); },
      lbNext: (e) => { e.stopPropagation(); this.stepLightbox(1); },
      lbZoomIn: (e) => { e.stopPropagation(); this.lbZoom = Math.min(4, this.lbZoom + 0.25); this.forceUpdate(); },
      lbZoomOut: (e) => { e.stopPropagation(); this.lbZoom = Math.max(0.5, this.lbZoom - 0.25); this.forceUpdate(); },
      pdfCanvasRef: this.pdfCanvasRef,
      pdfPageLabel: this.pdfPage + ' / ' + this.pdfTotal,
      pdfStop: (e) => e.stopPropagation(),
      formStop: (e) => e.stopPropagation(),
      pdfPrev: (e) => { e.stopPropagation(); this.stepPdf(-1); },
      pdfNext: (e) => { e.stopPropagation(); this.stepPdf(1); },
      downloadCv: async (e) => {
        e.stopPropagation();
        try {
          const res = await fetch('uploads/cv-adria-carretero.pdf');
          const blob = await res.blob();
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'CV Adria Carretero.pdf';
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 4000);
        } catch (err) { window.open('uploads/cv-adria-carretero.pdf', '_blank'); }
      },
      toggleTidy: this.toggleTidy,
      tidyLabel: this.state.tidy ? 'Esparcir' : 'Ordenar',
      closeMax: this.closeMax,
      scrimOpacity: this.state.maximized ? 1 : 0,
      scrimPointer: this.state.maximized ? 'auto' : 'none',
    };
    const W = window.innerWidth, H = window.innerHeight;
    out.deskH = this.mobile ? this.deskH + 'px' : '100vh';
    out.deskOverflow = this.mobile ? 'visible' : 'hidden';
    out.deskTouch = this.mobile ? 'pan-y' : 'none';
    out.helpDisplay = (this.mobile || this.props.showHelp === false) ? 'none' : 'block';
    out.tidyDisplay = this.mobile ? 'none' : 'block';
    const filledItems = this.fill(this.state.items);
    this.ids.forEach((id) => {
      const it = filledItems[id];
      const isMax = this.state.maximized === id;
      const open = it.turned > 0;
      const dragging = this.state.dragging === id;
      const dm = this.dim(id);
      let sc = isMax ? Math.min((W * 0.92) / (open ? dm.w * 2 : dm.w), (H * 0.92) / dm.h) : 1;
      let x = isMax ? W / 2 - dm.w / 2 + (open ? (dm.w / 2) * sc : 0) : it.x;
      let y = isMax ? (H - dm.h) / 2 + (this.mobile ? window.scrollY : 0) : it.y;
      if (!isMax && this.mobile && open && id !== 'card') { sc = Math.min(1, (W - 24) / (dm.w * 2 + 20)); x = W / 2 - dm.w / 2 + (dm.w / 2) * sc; }
      if (!isMax && dragging) sc = 1.03;
      out[id] = {
        x, y,
        r: isMax ? 0 : it.r * (this.props.messiness ?? 1),
        z: isMax ? 9999 : it.z,
        s: sc,
        cursor: this.mobile ? 'default' : (dragging ? 'grabbing' : 'grab'),
        book: this.bookRefs[id],
        openOp: it.turned > 0 ? 1 : 0,
        nextOp: isMax && it.turned < this.maxTurn[id] ? 1 : 0,
        nextPtr: isMax && it.turned < this.maxTurn[id] ? 'auto' : 'none',
        prevOp: isMax && it.turned > 0 ? 1 : 0,
        prevPtr: isMax && it.turned > 0 ? 'auto' : 'none',
        move: this.state.dragging === id ? 'none' : 'left 0.65s cubic-bezier(0.34,1.3,0.64,1), top 0.65s cubic-bezier(0.34,1.3,0.64,1), transform 0.65s cubic-bezier(0.34,1.3,0.64,1)',
        down: this.makeDown(id),
        next: this.makeTurn(id, 1),
        prev: this.makeTurn(id, -1),
        max: this.makeMax(id),
      };
    });
    return out;
  }
}

/* Arranque */
document.addEventListener('DOMContentLoaded', () => {
  const mesa = new Mesa({ messiness: 1.2, showHelp: true, startTidy: false });
  mesa.montar(document.getElementById('mesa'));
});
