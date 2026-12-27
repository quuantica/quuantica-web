'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

/**
 * Radio-Quuantica — emisoras de Bogotá, app personal de Isnardo en /emisoras (instalable).
 * Entra con el mismo PIN de la música. La lista y las favoritas viven en el servidor del portal;
 * el audio va directo de la emisora al celular, sin pasar por nuestro servidor.
 */
const API = process.env.NEXT_PUBLIC_RADIO_API || 'https://app.quuantica.com';
const DIRECTORIO = 'https://de1.api.radio-browser.info/json/stations/search';

type Emisora = { id: string; n: string; f: number | null; g: string; u: string; l?: string };
type Mio = { favoritas: string[]; ocultas: string[]; agregadas: Emisora[] };
type Estado = 'parado' | 'conectando' | 'sonando' | 'error';

const VACIO: Mio = { favoritas: [], ocultas: [], agregadas: [] };
const llano = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const fmtF = (f: number) => f.toFixed(1).replace('.', ',');
const pos = (f: number) => ((Math.min(108, Math.max(88, f)) - 88) / 20) * 100;

export default function RadioPlayer() {
  const [token, setToken] = useState('');
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [base, setBase] = useState<Emisora[]>([]);
  const [mio, setMio] = useState<Mio>(VACIO);
  const [actual, setActual] = useState<Emisora | null>(null);
  const [estado, setEstado] = useState<Estado>('parado');
  const [q, setQ] = useState('');
  const [hasta, setHasta] = useState(0);
  const [ahora, setAhora] = useState(0);
  const [editar, setEditar] = useState(false);
  const [buscar, setBuscar] = useState(false);
  const [aviso, setAviso] = useState('');
  const [instalar, setInstalar] = useState<any>(null);
  const [otraApp, setOtraApp] = useState<'' | 'android' | 'iphone'>('');
  const [ayuda, setAyuda] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);
  const quiere = useRef(false);
  const fallas = useRef(0);
  const espera = useRef<any>(null);
  const hls = useRef<any>(null);
  const pedida = useRef('');
  const alCaer = useRef<() => void>(() => {});

  // ── Instalación ──
  useEffect(() => {
    const a = (e: any) => { e.preventDefault(); setInstalar(e); };
    const b = () => { setInstalar(null); decir('Radio-Q quedó instalada. Búsquela entre sus aplicaciones.'); };
    window.addEventListener('beforeinstallprompt', a);
    window.addEventListener('appinstalled', b);
    navigator.serviceWorker?.register('/sw-radio.js', { scope: '/emisoras' }).catch(() => {});
    return () => { window.removeEventListener('beforeinstallprompt', a); window.removeEventListener('appinstalled', b); };
  }, []);
  async function pedirInstalar() {
    if (!instalar) {
      // Una ventana de app puede ser la nuestra (abre con ?app=1) u otra: quuantica.com o la música puestas en el inicio.
      // Desde otra app el celular no deja instalar: hay que pasar al navegador.
      const enApp = window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
      if (!enApp) return setAyuda(true);
      if (new URLSearchParams(location.search).get('app') === '1') return decir('Ya está usando la app Radio-Q.');
      return setOtraApp(/iPhone|iPad|iPod/.test(navigator.userAgent) ? 'iphone' : 'android');
    }
    instalar.prompt();
    try { await instalar.userChoice; } catch {}
    setInstalar(null);
  }

  // ── Entrada con PIN ──
  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    if (pin.length < 4) return setErr('Escriba los 4 números.');
    setErr(''); setOcupado(true);
    try {
      const r = await fetch(API + '/api/musica-pin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.token) setErr(j.error || 'No se pudo entrar.');
      else {
        const l = await fetch(API + '/api/radio', { headers: { Authorization: 'Bearer ' + j.token } });
        const d = await l.json();
        if (!l.ok) throw 0;
        const m: Mio = { ...VACIO, ...d.mio };
        setBase(d.emisoras); setMio(m); setToken(j.token);
        let ult = ''; try { ult = localStorage.getItem('rq_ultima') || ''; } catch {}
        const T = [...d.emisoras, ...m.agregadas];
        setActual(T.find((x: Emisora) => x.id === ult) || T[0] || null);
      }
    } catch { setErr('No hay conexión con el servidor.'); }
    setPin(''); setOcupado(false);
  }

  const todas = useMemo(() => [...base, ...mio.agregadas].filter((x) => !mio.ocultas.includes(x.id))
    .sort((a, b) => Number(mio.favoritas.includes(b.id)) - Number(mio.favoritas.includes(a.id)) || (a.f || 999) - (b.f || 999) || a.n.localeCompare(b.n, 'es')), [base, mio]);
  const lista = useMemo(() => {
    const t = llano(q.trim()).replace(',', '.');
    return todas.filter((x) => !t || llano(`${x.n} ${x.g} ${x.f ? x.f.toFixed(1) : ''}`).includes(t));
  }, [todas, q]);

  async function guardar(m: Mio) {
    const antes = mio; setMio(m);
    try {
      const r = await fetch(API + '/api/radio', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(m) });
      if (!r.ok) throw 0;
    } catch { setMio(antes); decir('No se guardó: revise la conexión.'); }
  }
  function decir(t: string) { setAviso(t); setTimeout(() => setAviso((v) => (v === t ? '' : v)), 3500); }

  // ── Sonido ──
  const parar = useCallback(() => {
    quiere.current = false; clearTimeout(espera.current); hls.current?.destroy(); hls.current = null;
    const a = audio.current; if (a) { a.pause(); a.removeAttribute('src'); a.load(); }   // corta la descarga: en pausa no gasta datos
    setEstado('parado'); setHasta(0);
  }, []);
  const conectar = useCallback((x: Emisora) => {
    const a = audio.current; if (!a) return;
    clearTimeout(espera.current); setEstado('conectando'); pedida.current = x.id;
    hls.current?.destroy(); hls.current = null;
    const sonar = () => a.play().catch((e) => { if (e?.name === 'NotAllowedError') { quiere.current = false; setEstado('parado'); } });
    if (!/\.m3u8/.test(x.u)) { a.src = x.u; sonar(); return; }
    // Radio Nacional y Radiónica transmiten en HLS: Chrome necesita hls.js; el iPhone lo reproduce solo
    import('hls.js').then(({ default: Hls }) => {
      if (!quiere.current || pedida.current !== x.id) return;
      if (!Hls.isSupported()) { a.src = x.u; sonar(); return; }
      const h = new Hls(); hls.current = h;
      h.on(Hls.Events.ERROR, (_e: any, d: any) => { if (d.fatal && hls.current === h) alCaer.current(); });
      h.loadSource(x.u); h.attachMedia(a); sonar();
    }).catch(() => alCaer.current());
  }, []);
  const poner = useCallback((x: Emisora) => {
    quiere.current = true; fallas.current = 0; setActual(x);
    try { localStorage.setItem('rq_ultima', x.id); } catch {}
    conectar(x);
  }, [conectar]);
  function caida() {   // la señal se cortó: tres reintentos y avisa
    if (!quiere.current || !actual) return;
    if (++fallas.current > 3) { quiere.current = false; setEstado('error'); return; }
    setEstado('conectando'); clearTimeout(espera.current);
    espera.current = setTimeout(() => { if (quiere.current) conectar(actual); }, 1500 * fallas.current);
  }
  alCaer.current = caida;
  const mover = useCallback((d: number) => {
    const L = lista.length ? lista : todas; if (!L.length) return;
    const i = L.findIndex((x) => x.id === actual?.id);
    poner(L[(i + d + L.length) % L.length]);
  }, [lista, todas, actual, poner]);

  // Botones de la pantalla bloqueada y de los audífonos
  useEffect(() => {
    const m = navigator.mediaSession; if (!m || !actual || !token) return;
    m.metadata = new MediaMetadata({ title: actual.n, artist: actual.f ? fmtF(actual.f) + ' FM' : 'Emisora por internet', album: 'Radio-Quuantica', artwork: [{ src: '/radio-512.png', sizes: '512x512', type: 'image/png' }] });
    m.playbackState = estado === 'sonando' || estado === 'conectando' ? 'playing' : 'paused';
    const P: [MediaSessionAction, () => void][] = [['play', () => poner(actual)], ['pause', parar], ['stop', parar], ['previoustrack', () => mover(-1)], ['nexttrack', () => mover(1)]];
    P.forEach(([k, f]) => { try { m.setActionHandler(k, f); } catch {} });
  }, [actual, estado, token, poner, parar, mover]);

  // Apagado automático
  useEffect(() => {
    if (!hasta) return;
    const t = setInterval(() => { setAhora(Date.now()); if (Date.now() >= hasta) parar(); }, 1000);
    return () => clearInterval(t);
  }, [hasta, parar]);
  function dormir() {
    const M = [15, 30, 60, 90], q = hasta ? Math.ceil((hasta - Date.now()) / 60e3) : 0, s = M.find((x) => x > q);
    setAhora(Date.now()); setHasta(s ? Date.now() + s * 60e3 : 0);
  }
  const faltan = hasta ? Math.max(1, Math.ceil((hasta - ahora) / 60e3)) : 0;
  const esFav = !!actual && mio.favoritas.includes(actual.id), enLista = !!actual && todas.some((x) => x.id === actual.id);
  const suena = estado === 'sonando' || estado === 'conectando';


  // Siempre visible, al final: no depende de lo que detecte el celular.
  const iconoInstalar = (
    <button type="button" className="rq-app1 rq-bajar" onClick={pedirInstalar}>
      <i aria-hidden="true"><Ico d="M12 4v11M7 10.5l5 5 5-5M5 20h14" /></i>
      <span>Instalar</span>
    </button>
  );

  return (
    <div className="rq">
      <style>{CSS}</style>
      {!token ? (
        <form className="rq-pin" onSubmit={entrar}>
          <Escala f={null} />
          <h1>Radio-Quuantica</h1>
          <label htmlFor="rq-pin">PIN de 4 números</label>
          <input id="rq-pin" type="password" inputMode="numeric" autoComplete="off" autoFocus value={pin} aria-describedby="rq-err"
            onChange={(e) => { setErr(''); setPin(e.target.value.replace(/\D/g, '').slice(0, 4)); }} />
          <p id="rq-err" role="alert" className="rq-err">{err}</p>
          <button className="rq-si" disabled={ocupado}>{ocupado ? 'Entrando…' : 'Entrar'}</button>
          <div className="rq-fin">{iconoInstalar}</div>
        </form>
      ) : (
        <main className="rq-app">
          <section className="rq-dial" aria-label="Emisora actual">
            <Escala f={actual?.f ?? null} />
            <div className="rq-ahora">
              <div className="rq-frec">{actual?.f ? fmtF(actual.f) : 'Web'}<small>{actual?.f ? 'FM' : ''}</small></div>
              <div className="rq-nom">
                <strong>{actual?.n}</strong>
                <span role="status">{estado === 'sonando' ? 'En vivo' : estado === 'conectando' ? 'Conectando…' : estado === 'error' ? 'No responde en este momento. Pruebe otra o intente más tarde.' : actual?.g}</span>
              </div>
            </div>
            <div className="rq-mandos">
              <button onClick={() => mover(-1)} aria-label="Emisora anterior"><Ico d="M7 5v14M19 5 9.5 12 19 19z" /></button>
              <button className="rq-play" onClick={() => (suena ? parar() : actual && poner(actual))} aria-label={suena ? 'Parar' : 'Escuchar'}>
                <Ico d={suena ? 'M7 7h10v10H7z' : 'M8 5.5 18.5 12 8 18.5z'} />
              </button>
              <button onClick={() => mover(1)} aria-label="Emisora siguiente"><Ico d="M17 5v14M5 5l9.5 7L5 19z" /></button>
              <button className="rq-fav" disabled={!enLista} aria-pressed={esFav} aria-label="Favorita: la pone de primera" title="Favorita: la pone de primera"
                onClick={() => actual && guardar({ ...mio, favoritas: esFav ? mio.favoritas.filter((i) => i !== actual.id) : [...mio.favoritas, actual.id] })}>{esFav ? '★' : '☆'}</button>
              <button className={'rq-dormir' + (hasta ? ' on' : '')} onClick={dormir} disabled={!suena} aria-label={hasta ? `Se apaga en ${faltan} minutos` : 'Dormir: apagar solo'} title="Se apaga solo a los 15, 30, 60 o 90 minutos">{hasta ? `${faltan} min` : 'Dormir'}</button>
            </div>
          </section>

          <div className="rq-barra">
            <input type="search" placeholder="Buscar emisora o frecuencia" aria-label="Buscar emisora o frecuencia" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>

          <ul className="rq-apps">
            {lista.map((x) => {
              const es = actual?.id === x.id, on = es && suena;
              return (
                <li key={x.id}>
                  <button className={'rq-app1' + (on ? ' on' : '')} aria-pressed={on} onClick={() => (on ? parar() : poner(x))}>
                    <Logo x={x} />
                    <span>{mio.favoritas.includes(x.id) && <i aria-label="Favorita">★ </i>}{x.n}</span>
                  </button>
                  {editar && <button className="rq-menos" aria-label={`Quitar ${x.n}`} onClick={() => { if (es) parar(); guardar({ favoritas: mio.favoritas.filter((i) => i !== x.id), agregadas: mio.agregadas.filter((y) => y.id !== x.id), ocultas: base.some((y) => y.id === x.id) ? [...mio.ocultas, x.id] : mio.ocultas }); }}>−</button>}
                </li>
              );
            })}
            {!q && <li key="instalar">{iconoInstalar}</li>}
          </ul>
          {!lista.length && <p className="rq-vacio">Ninguna emisora con esa búsqueda.</p>}

          <footer className="rq-pie">
            <button onClick={() => setBuscar(true)}>Agregar emisora</button>
            <button aria-pressed={editar} onClick={() => setEditar(!editar)}>{editar ? 'Listo' : 'Quitar emisoras'}</button>
            {editar && mio.ocultas.length > 0 && <button onClick={() => guardar({ ...mio, ocultas: [] })}>Recuperar las quitadas ({mio.ocultas.length})</button>}
          </footer>
        </main>
      )}

      <audio ref={audio} preload="none" onPlaying={() => { fallas.current = 0; setEstado('sonando'); }} onWaiting={() => quiere.current && setEstado('conectando')} onError={caida} onEnded={caida}
        onPause={() => { if (quiere.current && audio.current && !audio.current.ended && !audio.current.error) parar(); }} />
      {aviso && <div className="rq-aviso" role="status">{aviso}</div>}
      {buscar && <Agregar ya={todas} cerrar={() => setBuscar(false)} agregar={(x) => { guardar({ ...mio, agregadas: [...mio.agregadas, x] }); decir(`${x.n} quedó en su lista.`); }} probar={poner} />}
      {otraApp && (
        <Ventana titulo="Falta un paso" cerrar={() => setOtraApp('')}>
          <p>Está viendo las emisoras dentro de otra app de QUUANTICA, y desde ahí el celular no deja instalar.</p>
          {otraApp === 'android' ? (<>
            <a className="rq-si rq-abrir" href="intent://www.quuantica.com/emisoras#Intent;scheme=https;package=com.android.chrome;end">Abrir en Chrome</a>
            <p>Cuando abra Chrome, baje al final y toque otra vez <b>Instalar</b>.</p>
          </>) : <p>Abra Safari, escriba <b>www.quuantica.com/emisoras</b>, toque Compartir y luego «Agregar a inicio».</p>}
          <button className="rq-copiar" onClick={() => navigator.clipboard.writeText('https://www.quuantica.com/emisoras').then(() => decir('Dirección copiada. Péguela en el navegador.'), () => decir('No se pudo copiar. Escriba www.quuantica.com/emisoras'))}>Copiar la dirección</button>
        </Ventana>
      )}
      {ayuda && (
        <Ventana titulo="Instalar en el celular" cerrar={() => setAyuda(false)}>
          <p><b>Android (Chrome):</b> toque el menú ⋮ de arriba a la derecha y luego «Instalar aplicación» o «Agregar a pantalla de inicio».</p>
          <p><b>iPhone (Safari):</b> toque Compartir y luego «Agregar a inicio».</p>
          <p>Queda con el icono Radio-Q.</p>
        </Ventana>
      )}
    </div>
  );
}

/** El botón de la emisora: su logo, o su nombre si no lo tenemos. */
function Logo({ x }: { x: Emisora }) {
  // eslint-disable-next-line @next/next/no-img-element
  if (x.l) return <img className="rq-logo" src={x.l} alt="" draggable={false} />;
  return <div className="rq-logo rq-sin" aria-hidden="true"><b>{x.f ? fmtF(x.f) : x.n.split(' ').filter((p) => !/^(radio|la|el|emisora)$/i.test(p)).slice(0, 2).join(' ').slice(0, 14) || x.n.slice(0, 10)}</b></div>;
}

function Ico({ d }: { d: string }) {
  return <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={d} /></svg>;
}

/** El dial: de 88 a 108 MHz, con la aguja en la emisora que suena. */
function Escala({ f }: { f: number | null }) {
  return (
    <div className="rq-esc" aria-hidden="true">
      <svg viewBox="0 0 400 34" preserveAspectRatio="none">
        {Array.from({ length: 41 }, (_, i) => <line key={i} x1={i * 10} x2={i * 10} y1={34} y2={i % 4 === 0 ? 10 : i % 2 === 0 ? 20 : 26} />)}
      </svg>
      <div className="rq-nums">{[88, 92, 96, 100, 104, 108].map((n) => <i key={n} style={{ left: pos(n) + '%' }}>{n}</i>)}</div>
      <div className="rq-aguja" style={{ left: (f ? pos(f) : 0) + '%', opacity: f ? 1 : 0 }} />
    </div>
  );
}

function Ventana({ titulo, cerrar, children }: { titulo: string; cerrar: () => void; children: React.ReactNode }) {
  useEffect(() => { const t = (e: KeyboardEvent) => e.key === 'Escape' && cerrar(); window.addEventListener('keydown', t); return () => window.removeEventListener('keydown', t); }, [cerrar]);
  return (
    <div className="rq-velo" onClick={(e) => e.target === e.currentTarget && cerrar()}>
      <div className="rq-vent" role="dialog" aria-modal="true" aria-label={titulo}>
        <h2>{titulo}</h2>{children}
        <button className="rq-si" onClick={cerrar}>Cerrar</button>
      </div>
    </div>
  );
}

/** Busca en el directorio público Radio Browser (solo Colombia, solo señales seguras y activas). */
function Agregar({ ya, cerrar, agregar, probar }: { ya: Emisora[]; cerrar: () => void; agregar: (x: Emisora) => void; probar: (x: Emisora) => void }) {
  const [t, setT] = useState('');
  const [R, setR] = useState<Emisora[] | null>(null);
  const [msg, setMsg] = useState('');
  async function ir(e: React.FormEvent) {
    e.preventDefault(); if (t.trim().length < 2) return setMsg('Escriba al menos 2 letras.');
    setMsg('Buscando…'); setR(null);
    try {
      const j = await (await fetch(`${DIRECTORIO}?countrycode=CO&hidebroken=true&limit=60&order=clickcount&reverse=true&name=${encodeURIComponent(t.trim())}`)).json();
      const vis = new Set<string>();
      const L: Emisora[] = j.map((x: any) => {
        const n = String(x.name || '').replace(/\s+/g, ' ').trim().slice(0, 80), m = n.match(/\b(8[89]|9\d|10[0-7])[.,](\d)\b/);
        return { id: 'rb-' + x.stationuuid, n, f: m ? Number(m[1] + '.' + m[2]) : null, g: String(x.state || 'Colombia').slice(0, 60), u: String(x.url_resolved || x.url || '') };
      }).filter((x: Emisora) => x.n && /^https:/.test(x.u) && !vis.has(x.u) && vis.add(x.u)).slice(0, 25);
      setR(L); setMsg(L.length ? '' : 'No aparece con ese nombre.');
    } catch { setMsg('El directorio no responde. Intente más tarde.'); }
  }
  return (
    <Ventana titulo="Agregar emisora" cerrar={cerrar}>
      <form className="rq-barra" onSubmit={ir}>
        <input type="search" autoFocus placeholder="Nombre de la emisora" aria-label="Nombre de la emisora" value={t} onChange={(e) => setT(e.target.value)} />
        <button>Buscar</button>
      </form>
      <p role="status" className="rq-vacio">{msg}</p>
      <ul className="rq-lista rq-res">
        {R?.map((x) => {
          const esta = ya.some((y) => y.id === x.id || y.u === x.u);
          return (
            <li key={x.id}>
              <button className="rq-fila" onClick={() => probar(x)} aria-label={`Escuchar ${x.n}`}><b>{x.f ? fmtF(x.f) : 'Web'}</b><span><strong>{x.n}</strong><small>{x.g}</small></span></button>
              <button className="rq-quitar" disabled={esta} onClick={() => agregar(x)}>{esta ? 'Agregada' : 'Agregar'}</button>
            </li>
          );
        })}
      </ul>
    </Ventana>
  );
}

const CSS = `
.rq{--fondo:#10262B;--panel:#183339;--linea:#2B4A51;--tinta:#EAF1EE;--suave:#A3BBBA;--marfil:#F1E6C8;--sepia:#4A3B1C;--aguja:#D8381E;
 position:fixed;inset:0;z-index:50;overflow-y:auto;background:var(--fondo);color:var(--tinta);color-scheme:dark;font-family:var(--rq-texto),system-ui,sans-serif;font-size:16px;line-height:1.4;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)}
.rq button,.rq input{font:inherit;color:inherit}
.rq button{cursor:pointer;touch-action:manipulation}
.rq :focus-visible{outline:3px solid #7FD6E0;outline-offset:2px}
.rq h1,.rq h2{font-family:var(--rq-dial),sans-serif;font-weight:600;letter-spacing:.01em;margin:0}
.rq-esc{position:relative;height:52px;margin:0 14px;color:var(--sepia)}
.rq-esc svg{position:absolute;left:0;right:0;top:0;width:100%;height:28px;overflow:visible}
.rq-esc line{stroke:currentColor;stroke-width:1.2;vector-effect:non-scaling-stroke}
.rq-nums i{position:absolute;top:31px;transform:translateX(-50%);font:500 15px/1 var(--rq-dial),sans-serif;font-variant-numeric:tabular-nums}
.rq-aguja{position:absolute;top:-6px;height:58px;width:3px;margin-left:-1.5px;border-radius:2px;background:var(--aguja);transition:left .7s cubic-bezier(.3,1.25,.5,1),opacity .3s}
.rq-pin{width:min(340px,calc(100% - 32px));margin:min(14vh,120px) auto 40px;display:flex;flex-direction:column}
.rq-pin .rq-esc{color:var(--marfil);margin:0 8px 18px}
.rq-pin h1{font-size:34px;margin-bottom:22px}
.rq-pin label{color:var(--suave);margin-bottom:6px}
.rq-pin input{font:600 34px/1 var(--rq-dial),sans-serif;letter-spacing:.5em;text-indent:.5em;text-align:center;padding:14px;border-radius:10px;border:1px solid var(--linea);background:var(--panel)}
.rq-err{color:#FFB4A4;min-height:24px;margin:8px 0}
.rq-si{background:var(--marfil);color:var(--sepia)!important;font-weight:600!important;border:0;border-radius:10px;padding:13px 18px;width:100%}
.rq-si:disabled{opacity:.6}
.rq-bajar i{display:grid;place-items:center;width:100%;aspect-ratio:1;border-radius:22%;background:#1DB954;color:#06210F}
.rq-bajar i svg{width:46%;height:46%}
.rq-fin{display:flex;justify-content:center;margin-top:34px}
.rq-fin .rq-app1{width:76px}
.rq-app{max-width:720px;margin:0 auto;padding:0 16px 32px}
.rq-dial{position:sticky;top:0;z-index:2;background:var(--marfil);color:var(--sepia);margin:0 -16px;padding:18px 16px 14px;border-radius:0 0 18px 18px;box-shadow:0 10px 24px -12px #000}
.rq-ahora{display:flex;align-items:center;gap:16px;margin-top:8px;min-height:64px}
.rq-frec{font:600 58px/1 var(--rq-dial),sans-serif;font-variant-numeric:tabular-nums;white-space:nowrap}
.rq-frec small{font-size:20px;margin-left:4px}
.rq-nom{min-width:0}
.rq-nom strong{display:block;font-size:20px;line-height:1.2;font-weight:600}
.rq-nom span{font-size:15px}
.rq-mandos{display:flex;align-items:center;gap:8px;margin-top:10px}
.rq-mandos button{display:grid;place-items:center;height:48px;min-width:48px;border-radius:24px;border:1px solid #B9A774;background:none}
.rq-mandos .rq-play{height:56px;width:76px;border-radius:28px;background:var(--sepia);color:var(--marfil);border:0}
.rq-mandos .rq-dormir{margin-left:auto;padding:0 14px;font-size:15px}
.rq-mandos .rq-dormir.on{background:#E2D2A2}
.rq-mandos .rq-dormir:disabled{opacity:.5;cursor:default}
.rq-barra{display:flex;gap:8px;margin:18px 0 8px}
.rq-barra input{flex:1;min-width:0;padding:11px 14px;border-radius:10px;border:1px solid var(--linea);background:var(--panel)}
.rq-barra input::placeholder{color:var(--suave);opacity:1}
.rq-barra button,.rq-pie button{border:1px solid var(--linea);background:none;border-radius:10px;padding:11px 14px;white-space:nowrap}
.rq-barra button[aria-pressed=true],.rq-pie button[aria-pressed=true]{background:var(--marfil);color:var(--sepia);border-color:var(--marfil)}
.rq-apps{list-style:none;margin:20px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(76px,1fr));gap:20px 14px}
.rq-apps li{position:relative;display:flex;justify-content:center;align-items:flex-start}
.rq-app1{width:100%;max-width:92px;background:none;border:0;padding:0;-webkit-user-select:none;user-select:none}
.rq-logo{display:block;width:100%;aspect-ratio:1;border-radius:23%;object-fit:cover;box-shadow:0 5px 12px -5px #000;transition:transform .15s}
.rq-app1:active .rq-logo{transform:scale(.92)}
.rq-app1.on .rq-logo{outline:3px solid #FF7A5E;outline-offset:3px}
.rq-app1 span{display:block;margin-top:8px;font-size:13px;line-height:1.2;text-align:center;overflow-wrap:break-word}
.rq-app1.on span{color:#FF9C86;font-weight:600}
.rq-app1 i{font-style:normal;color:var(--marfil)}
.rq-sin{display:grid;place-items:center;background:var(--marfil);color:var(--sepia);padding:6px}
.rq-sin b{font:600 19px/1.05 var(--rq-dial),sans-serif;text-align:center;overflow-wrap:anywhere}
.rq-menos{position:absolute;top:-10px;left:-4px;width:34px;height:34px;border-radius:50%;border:0;background:#EAF1EE;color:#10262B!important;font-size:22px!important;line-height:1}
.rq-mandos .rq-fav{font-size:24px}
.rq-mandos .rq-fav:disabled{opacity:.5}
.rq-lista{list-style:none;margin:0;padding:0}
.rq-lista li{display:flex;align-items:center;border-bottom:1px solid var(--linea)}
.rq-fila{flex:1;min-width:0;display:flex;align-items:center;gap:14px;text-align:left;background:none;border:0;padding:11px 0}
.rq-fila b{flex:0 0 66px;font:500 28px/1 var(--rq-dial),sans-serif;font-variant-numeric:tabular-nums;color:var(--marfil)}
.rq-fila strong{display:block;font-weight:600;overflow-wrap:anywhere}
.rq-fila small{color:var(--suave);font-size:14px}
.rq-quitar{border:1px solid var(--linea);background:none;border-radius:10px;padding:9px 12px}
.rq-quitar:disabled{opacity:.6;cursor:default}
.rq-vacio{color:var(--suave);margin:14px 0}
.rq-pie{display:flex;flex-wrap:wrap;gap:8px;margin-top:20px}
.rq-aviso{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:var(--marfil);color:var(--sepia);padding:11px 18px;border-radius:10px;z-index:6;max-width:calc(100% - 32px)}
.rq-velo{position:fixed;inset:0;z-index:5;background:rgba(4,14,17,.75);display:flex;align-items:flex-start;justify-content:center;overflow-y:auto;padding:24px 16px}
.rq-vent{background:var(--fondo);border:1px solid var(--linea);border-radius:16px;padding:20px;width:min(520px,100%)}
.rq-vent h2{font-size:26px;margin-bottom:10px}
.rq-vent p{margin:10px 0}
.rq-vent .rq-si{margin-top:16px}
.rq-abrir{display:block;text-align:center;text-decoration:none;background:#1DB954;color:#06210F!important}
.rq-copiar{width:100%;background:none;border:1px solid var(--linea);border-radius:10px;padding:12px 16px}
.rq-res{max-height:50vh;overflow-y:auto}
@media (min-width:600px){.rq-apps{grid-template-columns:repeat(6,1fr)}}
@media (prefers-reduced-motion:reduce){.rq-logo,.rq-aguja{transition:none}}
`;
