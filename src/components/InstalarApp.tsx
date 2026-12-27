'use client';

import { useEffect, useState } from 'react';

/**
 * «Instalar» de las apps personales (/musica y /emisoras).
 * Una ventana de app puede ser la propia (abre con ?app=1) u otra: quuantica.com puesta en el inicio.
 * Desde otra app el equipo no deja instalar: hay que pasar al navegador.
 */
type Paso = '' | 'pasos' | 'otra' | 'propia' | 'lista';
const equipo = () => (/iPhone|iPad|iPod/.test(navigator.userAgent) ? 'iphone' : /Android/.test(navigator.userAgent) ? 'android' : 'pc');

// En Android, si quuantica.com ya está puesta como app, no deja instalar nada más de www.quuantica.com:
//  se instala desde una dirección aparte (servidor, frontend/rq/).
const APARTE: Record<string, string> = { '/emisoras': 'campo.quuantica.com/rq/radio.html', '/musica': 'campo.quuantica.com/rq/musica.html' };
const enChrome = (d: string) => `intent://${d}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent('https://' + d)};end`;

export function useInstalar() {
  const [permiso, setPermiso] = useState<any>(null);
  const [paso, setPaso] = useState<Paso>('');
  useEffect(() => {
    const a = (e: any) => { e.preventDefault(); setPermiso(e); };
    const b = () => { setPermiso(null); setPaso('lista'); };
    window.addEventListener('beforeinstallprompt', a);
    window.addEventListener('appinstalled', b);
    return () => { window.removeEventListener('beforeinstallprompt', a); window.removeEventListener('appinstalled', b); };
  }, []);
  async function pedir() {
    if (permiso) {
      permiso.prompt();
      try { await permiso.userChoice; } catch {}
      return setPermiso(null);
    }
    const enApp = window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
    if (enApp && new URLSearchParams(location.search).get('app') === '1') return setPaso('propia');
    const aparte = APARTE[location.pathname.replace(/\/$/, '')];
    if (equipo() === 'android' && aparte) { location.href = enApp ? enChrome(aparte) : 'https://' + aparte; if (!enApp) return; }
    setPaso(enApp ? 'otra' : 'pasos');
  }
  return { pedir, paso, cerrar: () => setPaso('') };
}

const boton: React.CSSProperties = { display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 12, padding: '13px 16px', borderRadius: 12, border: '1px solid #4a5559', background: 'none', color: '#fff', font: 'inherit', fontWeight: 600, textAlign: 'center', textDecoration: 'none', cursor: 'pointer' };

export function VentanaInstalar({ paso, cerrar, ruta, nombre }: { paso: Paso; cerrar: () => void; ruta: string; nombre: string }) {
  const [copiado, setCopiado] = useState('');
  useEffect(() => { setCopiado(''); }, [paso]);
  if (!paso) return null;
  const e = equipo(), dir = e === 'android' ? APARTE[ruta] : 'www.quuantica.com' + ruta;
  const copiar = () => navigator.clipboard.writeText('https://' + dir).then(() => setCopiado('Dirección copiada'), () => setCopiado('Escriba ' + dir));
  const pasos = e === 'iphone' ? <p>En Safari, toque <b>Compartir</b> y luego <b>«Agregar a inicio»</b>.</p>
    : e === 'android' ? <p>En Chrome, toque el menú <b>⋮</b> de arriba a la derecha y luego <b>«Instalar aplicación»</b> o <b>«Agregar a pantalla de inicio»</b>.</p>
    : <p>En Chrome o Edge, toque el icono de instalar que sale a la derecha de la barra de direcciones. Si no sale, abra el menú (<b>⋮</b> o <b>…</b>) y busque <b>«Instalar»</b>.</p>;
  return (
    <div onClick={(x) => x.target === x.currentTarget && cerrar()} style={{ position: 'fixed', inset: 0, zIndex: 10004, background: 'rgba(0,0,0,.75)', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div role="dialog" aria-modal="true" aria-label={'Instalar ' + nombre} style={{ background: '#1a2023', color: '#fff', borderRadius: 16, padding: 20, width: 'min(400px,100%)', boxSizing: 'border-box', fontSize: 16, lineHeight: 1.5 }}>
        <div style={{ fontSize: 21, fontWeight: 700, marginBottom: 8 }}>{paso === 'lista' ? 'Quedó instalada' : paso === 'propia' ? 'Ya está instalada' : paso === 'otra' ? 'Falta un paso' : 'Instalar ' + nombre}</div>
        {paso === 'lista' && <p>Busque el icono <b>{nombre}</b> {e === 'pc' ? 'en el escritorio o en el menú Inicio' : 'entre sus aplicaciones'}.</p>}
        {paso === 'propia' && <p>En este momento está usando la app <b>{nombre}</b>.</p>}
        {paso === 'pasos' && pasos}
        {paso === 'otra' && (<>
          <p>Para instalar {nombre} hay que pasar al navegador.</p>
          {e === 'android' ? (<>
            <a href={enChrome(dir)} style={{ ...boton, background: '#1DB954', color: '#06210F', border: 0 }}>Abrir en Chrome</a>
            <p style={{ marginTop: 12 }}>Cuando abra Chrome, toque <b>Instalar</b>.</p>
          </>) : <p style={{ marginTop: 10 }}>Abra {e === 'iphone' ? 'Safari' : 'Chrome o Edge'}, escriba <b>{dir}</b> y toque otra vez <b>Instalar</b>.</p>}
          <button type="button" onClick={copiar} style={boton}>{copiado || 'Copiar la dirección'}</button>
        </>)}
        <button type="button" onClick={cerrar} style={{ ...boton, background: '#EFE6CE', color: '#2b2417', border: 0 }}>Cerrar</button>
      </div>
    </div>
  );
}
