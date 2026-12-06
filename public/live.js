// «Билесиңби?» — жандуу байланыш.
// Адегенде SSE (EventSource). Эгер прокси же тармак агымды кармап калса (4 секунддун ичинде эч нерсе келбесе),
// ошол эле дарекке секунд сайын суроо жөнөтүүгө (?once=1) өтөт. Сырткы көрүнүшү EventSource сыяктуу:
// .onmessage({data}), .onerror(), .readyState, .close()
(function (global) {
  'use strict';
  const CLOSED = 2;
  class LiveSource {
    constructor(url) {
      this.url = url; this.readyState = 0; this.onmessage = null; this.onerror = null;
      this._got = false; this._stopped = false; this._last = '';
      this._es = new EventSource(url);
      this._es.onmessage = e => { this._got = true; this.readyState = 1; this._emit(e.data); };
      this._es.onerror = () => {
        if (this._stopped) return;
        this.readyState = this._es.readyState;
        if (this._es.readyState === CLOSED && this._got) { this._stopped = true; this.onerror && this.onerror(); }
        else if (this._es.readyState === CLOSED) this._poll(); // агым такыр ачылган жок — суроого өтөбүз
      };
      this._fallback = setTimeout(() => { if (!this._got && !this._stopped) this._poll(); }, 4000);
    }
    _emit(data) { if (data === this._last) return; this._last = data; this.onmessage && this.onmessage({ data }); }
    async _poll() {
      if (this._polling || this._stopped) return;
      this._polling = true; clearTimeout(this._fallback);
      try { this._es.close(); } catch {}
      const sep = this.url.includes('?') ? '&' : '?';
      let fails = 0;
      while (!this._stopped) {
        try {
          const r = await fetch(this.url + sep + 'once=1', { cache: 'no-store' });
          if (r.status === 404 || r.status === 403 || r.status === 400) { this._close(); return; }
          if (r.ok) { fails = 0; this.readyState = 1; this._emit(await r.text()); }
        } catch { if (++fails > 20) { this._close(); return; } }
        await new Promise(res => setTimeout(res, document.hidden ? 3000 : 1000));
      }
    }
    _close() { if (this._stopped) return; this._stopped = true; this.readyState = CLOSED; this.onerror && this.onerror(); }
    close() { this._stopped = true; this.readyState = CLOSED; clearTimeout(this._fallback); try { this._es.close(); } catch {} }
  }
  LiveSource.CLOSED = CLOSED;
  global.LiveSource = LiveSource;
})(window);
