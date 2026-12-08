# Orbit

Gioco arcade nel sistema solare. Vite + TypeScript, installabile come PWA (telefono e PC, funziona offline).

```bash
npm install
npm run dev       # sviluppo
npm run build     # build di produzione in dist/
npm run preview   # prova la build (service worker attivo)
```

La PWA richiede HTTPS (o localhost). Su Android: menu del browser → "Installa app". Su iOS Safari: Condividi → "Aggiungi a Home".

Build autonoma per revisione: `npm run build:single` → `dist-single/index.html` (un solo file, senza service worker).

`src/versus/` contiene il bot e il disegno del pannello avversario della Versus Mode.

`src/main.ts` è il codice originale, ancora con `@ts-nocheck`: va diviso in moduli e tipizzato gradualmente.
